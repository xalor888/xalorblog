/**
 * 阅读助手流式协议的前端状态机（纯函数，可离线测）
 *
 * 从 `AskAi.vue` 抽出来，是为了让 A1 的「流式 / 工具时间线 / 引用 / 追问建议 /
 * 取消重试」有可失败的回归门禁：组件只负责画，事件怎么合并由这里决定。
 *
 * 协议（服务端 `utils/aiAgent.js` 产出，SSE `data:` 一行一个 JSON）：
 *   {type:'text', text}
 *   {type:'tool', phase:'start'|'end', id, name, label, ok, ms, count}
 *   {type:'citations', items:[{kind:'article'|'current'|'web', slug, url, title, snippet}]}
 *   {type:'suggestions', items:[string]}
 *   {type:'limit', message}
 *   {type:'error', code, message, retryable}
 *   {type:'done'}
 */

export const MAX_CITATIONS = 6;
export const MAX_SUGGESTIONS = 3;
export const MAX_HISTORY = 6;

/** 新建一条助手消息的初始状态（组件与测试共用同一形状） */
export function createReplyState(question = '') {
  return {
    role: 'assistant',
    content: '',
    streaming: true,
    tools: [], // [{id, name, label, state:'running'|'ok'|'error', ms, count}]
    citations: [],
    suggestions: [],
    question: String(question || ''),
    error: null,
    cancelled: false,
    done: false,
    limit: '',
    copied: false,
  };
}

function frameIndex(buffer) {
  const lf = buffer.indexOf('\n\n');
  const crlf = buffer.indexOf('\r\n\r\n');
  if (lf === -1) return crlf === -1 ? null : { at: crlf, len: 4 };
  if (crlf === -1) return { at: lf, len: 2 };
  return crlf < lf ? { at: crlf, len: 4 } : { at: lf, len: 2 };
}

/**
 * 从 SSE 缓冲区里切出所有完整帧，返回事件数组与剩余未完成的缓冲。
 * 坏 JSON 直接丢弃（上游偶发 keep-alive/半截行），不能让一条坏帧中断整段回答。
 */
export function parseSseFrames(buffer) {
  const events = [];
  let rest = String(buffer || '');
  for (;;) {
    const idx = frameIndex(rest);
    if (!idx) break;
    const frame = rest.slice(0, idx.at);
    rest = rest.slice(idx.at + idx.len);
    const dataLine = frame.split('\n').find((line) => line.trimStart().startsWith('data:'));
    if (!dataLine) continue;
    const payload = dataLine.trimStart().slice(5).trim();
    if (!payload || payload === '[DONE]') continue;
    try {
      const parsed = JSON.parse(payload);
      if (parsed && typeof parsed === 'object') events.push(parsed);
    } catch (e) {
      /* 半截/坏帧：忽略 */
    }
  }
  return { events, rest };
}

function citationKey(c) {
  return String((c && (c.slug || c.url)) || '');
}

function normalizeCitation(c) {
  if (!c || typeof c !== 'object') return null;
  const key = citationKey(c);
  if (!key || !c.title) return null;
  return {
    kind: String(c.kind || (c.slug ? 'article' : 'web')).slice(0, 16),
    slug: c.slug ? String(c.slug).slice(0, 220) : '',
    url: c.url ? String(c.url).slice(0, 500) : '',
    title: String(c.title).slice(0, 120),
    snippet: String(c.snippet || '').slice(0, 160),
  };
}

/** 引用去重（同 slug / 同 url 只留一条）并封顶 */
export function mergeCitations(existing, incoming) {
  const list = Array.isArray(existing) ? existing.slice() : [];
  const keys = new Set(list.map(citationKey).filter(Boolean));
  for (const raw of Array.isArray(incoming) ? incoming : []) {
    const c = normalizeCitation(raw);
    if (!c) continue;
    const key = citationKey(c);
    if (keys.has(key) || list.length >= MAX_CITATIONS) continue;
    keys.add(key);
    list.push(c);
  }
  return list;
}

/** 工具调用去重：同一 id 的 start/end 合并成一条时间线；没有 id 时按序号兜底 */
function mergeTool(tools, ev) {
  const id = String(ev.id || `${ev.name || 'tool'}:${tools.length}`);
  let tool = tools.find((t) => t.id === id);
  if (!tool) {
    tool = { id, name: String(ev.name || ''), label: '', state: 'running', ms: 0, count: 0 };
    tools.push(tool);
  }
  if (ev.label) tool.label = String(ev.label).slice(0, 80);
  if (ev.name) tool.name = String(ev.name).slice(0, 40);
  if (ev.phase === 'end') {
    tool.state = ev.ok === true ? 'ok' : 'error';
    tool.ms = Number.isFinite(ev.ms) ? Math.max(0, Math.round(ev.ms)) : 0;
    tool.count = Number.isFinite(ev.count) ? Math.max(0, Math.round(ev.count)) : 0;
  } else {
    tool.state = 'running';
  }
  return tool;
}

/**
 * 把一条服务端事件合并进助手消息（原地修改，保持 Vue 响应式代理一路）。
 * @returns {string} 事件类型（未知类型返回 'unknown'）
 */
export function applyAgentEvent(reply, ev) {
  if (!reply || !ev || typeof ev !== 'object') return 'unknown';
  if (!Array.isArray(reply.tools)) reply.tools = [];
  if (!Array.isArray(reply.citations)) reply.citations = [];
  if (!Array.isArray(reply.suggestions)) reply.suggestions = [];

  if (ev.type === 'text') {
    if (typeof ev.text === 'string') reply.content += ev.text;
    return 'text';
  }
  if (ev.type === 'tool') {
    mergeTool(reply.tools, ev);
    return 'tool';
  }
  if (ev.type === 'citations') {
    reply.citations = mergeCitations(reply.citations, ev.items);
    return 'citations';
  }
  if (ev.type === 'suggestions') {
    const items = Array.isArray(ev.items) ? ev.items : [];
    reply.suggestions = items
      .filter((s) => typeof s === 'string' && s.trim())
      .map((s) => s.trim().slice(0, 80))
      .slice(0, MAX_SUGGESTIONS);
    return 'suggestions';
  }
  if (ev.type === 'error') {
    reply.error = {
      code: String(ev.code || 'AI_FAILED').slice(0, 40),
      message: String(ev.message || '回答失败，请稍后再试').slice(0, 200),
      retryable: ev.retryable !== false,
    };
    reply.streaming = false;
    return 'error';
  }
  if (ev.type === 'limit') {
    reply.limit = String(ev.message || '已达到工具调用上限').slice(0, 120);
    return 'limit';
  }
  if (ev.type === 'done') {
    reply.done = true;
    reply.streaming = false;
    return 'done';
  }
  return 'unknown';
}

/** 发给服务端的历史：只取已完成的问答，去掉当前正在流式的这一条 */
export function buildAskHistory(messages) {
  const list = Array.isArray(messages) ? messages : [];
  const history = list
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant'))
    .filter((m) => m.role === 'user' || (!m.streaming && !m.error && !m.cancelled && m.content))
    .map((m) => ({ role: m.role, content: String(m.content || '').slice(0, 1200) }))
    .filter((m) => m.content.trim());
  // 末尾那条用户消息就是**本次**提问：它由请求体的 question 单独发送，
  // 留在 history 里会让服务端收到两遍同一个问题（模型容易重复回答/答偏）。
  while (history.length && history[history.length - 1].role === 'user') history.pop();
  return history.slice(-MAX_HISTORY);
}

/** 取消/失败后是否显示「重试」：不可重试的错误（缺文章、问题太长）不给按钮 */
export function canRetry(reply) {
  if (!reply || reply.streaming) return false;
  if (reply.cancelled) return true;
  return !!(reply.error && reply.error.retryable);
}

/** 引用卡片链接：站内文章走 hash 路由，网页引用走原链接 */
export function citationHref(c) {
  if (!c) return '';
  if (c.kind === 'web' && c.url) return c.url;
  if (c.slug) return `#/article/${encodeURIComponent(c.slug)}`;
  return '';
}
