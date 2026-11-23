/**
 * LLM 客户端（OpenAI 兼容协议）
 *
 * 配置优先级：后台设置 > 服务器 .env —— 与 utils/aiModeration 保持同一判据：
 *   api_key/base_url/model 留空即回落 env 的 AI_API_KEY / AI_BASE_URL / AI_MODEL。
 *
 * 能力：
 *   - streamChat()  流式对话，逐块产出文本或工具调用（供 SSE 接口转发）
 *   - chatOnce()    非流式，拿一次性完整回复
 *
 * 安全：baseUrl 强制 https（密钥与正文都不走明文，也杜绝指向内网的 SSRF 链）；
 * 所有请求带超时，客户端断开即中止上游请求（防悬挂连接吃内存）。
 */

'use strict';

const config = require('../config');
const { getAllSettings } = require('./settings');
const { isPrivateUrl } = require('./netGuard');

const FALLBACK_BASE = 'https://api.openai.com/v1';
const FALLBACK_MODEL = 'gpt-4o-mini';
/** 单次请求上限：写作类长文生成留足时间，但不能无限挂 */
const TIMEOUT_MS = 90000;

/** 地址可用性：生产只允许 https（密钥与正文都不走明文，也杜绝指向内网的 SSRF 链）；
 *  非生产额外放行**本机** http —— 本地对接本地模型网关（如自建的 OpenAI 兼容网关）调试用。
 *
 * ⚠ 这里的白名单是**逐字面匹配**，不是「私有网段一律放行」：
 *   `192.168.x.x` / `10.x.x.x` / `172.16-31.x.x` 即使在开发环境也不放行。
 *   理由：base URL 来自后台设置表，一旦允许内网地址，被改表就等于拿到一个
 *   「由服务器发起、可打内网」的请求通道（SSRF）—— 而这条链路的响应会被写进
 *   文章预览，攻击者能直接读到内网服务的内容。
 *
 * 本机回环的三种写法都要认：`127.0.0.1` / `localhost` / `[::1]`。
 * 漏掉 IPv6 回环的话，本地网关监听在 `::1` 时（很多容器/新系统的默认）会连不上，
 * 而错误信息只会是「AI 不可用」，排查方向完全不指向这里。
 */
function isUsableBase(url) {
  const u = String(url || '').trim();
  if (!u) return false;

  // ① 开发环境的**本机回环**白名单：http/https 都放行，方便对接本地模型网关。
  //    必须排在 ② 之前 —— 127.0.0.1 本身是私有地址，顺序反了就永远进不来。
  const isDev = process.env.NODE_ENV !== 'production';
  if (isDev && /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?(\/|$)/i.test(u)) {
    return true;
  }

  // ② 私有/保留 IP 字面量：**不论协议**一律拒绝。
  //    这是 SSRF 的正面防线 —— 只校验「必须是 https」是不够的，
  //    `https://192.168.1.10/v1` 协议完全合法，但它指向内网。
  //    域名形式（internal.corp.local）不解析，靠网络层隔离兜（见 utils/netGuard.js 的说明）。
  if (isPrivateUrl(u)) return false;

  // ③ 其余 https 放行
  if (/^https:\/\//i.test(u)) return true;

  return false;
}

/** 解析当前生效的模型配置 */
async function getAiConfig() {
  const s = await getAllSettings();
  const apiKey = String(s.ai_api_key || config.ai?.apiKey || '').trim();
  const baseUrl = String(s.ai_base_url || config.ai?.baseUrl || FALLBACK_BASE)
    .trim()
    .replace(/\/+$/, '');
  const model = String(s.ai_model || config.ai?.model || FALLBACK_MODEL).trim();
  // 生成参数：后台留空用默认；越界的值在保存时已被钳制，这里再兜一层
  const tRaw = parseFloat(String(s.ai_temperature ?? '').trim());
  const temperature = Number.isFinite(tRaw) && tRaw >= 0 && tRaw <= 2 ? tRaw : 0.7;
  const mRaw = parseInt(String(s.ai_max_tokens ?? '').trim(), 10);
  const maxTokens = Number.isFinite(mRaw) && mRaw >= 256 && mRaw <= 8192 ? mRaw : 4096;
  // 自定义写作助手人设（仅管理端使用；公开接口不下发、导出剔除）
  const systemPrompt = String(s.ai_system_prompt || '').trim().slice(0, 3000);
  // 上下文控制：默认按现代长上下文模型给足（100 万 token 级模型下占比很小）
  const cRaw = parseInt(String(s.ai_ctx_chars ?? '').trim(), 10);
  const ctxChars = Number.isFinite(cRaw) && cRaw >= 1000 && cRaw <= 100000 ? cRaw : 20000;
  const tRaw2 = parseInt(String(s.ai_ctx_turns ?? '').trim(), 10);
  const ctxTurns = Number.isFinite(tRaw2) && tRaw2 >= 6 && tRaw2 <= 200 ? tRaw2 : 48;
  const ctxCompress = s.ai_ctx_compress !== false;
  return {
    apiKey,
    baseUrl,
    model,
    temperature,
    maxTokens,
    systemPrompt,
    ctxChars,
    ctxTurns,
    ctxCompress,
    // 必须同时有 key 且地址可用，才算配置就绪
    ready: !!apiKey && isUsableBase(baseUrl),
  };
}

/** 把上游 SSE 解析成一条条 JSON（跳过空行/注释/坏行） */
async function* parseSse(body) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let idx;
      while ((idx = buf.indexOf('\n')) !== -1) {
        const line = buf.slice(0, idx).trim();
        buf = buf.slice(idx + 1);
        if (!line || line.startsWith(':')) continue;
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (payload === '[DONE]') return;
        try {
          yield JSON.parse(payload);
        } catch (e) {
          /* 坏行忽略：上游偶发会插入 keep-alive 文本 */
        }
      }
    }
  } finally {
    // 提前 return（[DONE]）时也要释放上游连接
    try {
      await reader.cancel();
    } catch (e) {
      /* 已关闭 */
    }
  }
}

/**
 * 流式对话
 * @param {object} opts
 * @param {Array}  opts.messages  OpenAI 格式消息数组
 * @param {Array}  [opts.tools]   工具定义（function calling）
 * @param {number} [opts.maxTokens]
 * @param {AbortSignal} [opts.signal] 客户端断开时传入以中止上游
 * @yields {{type:'text',text:string} | {type:'tool',id:string,name:string,args:object} | {type:'usage',usage:object}}
 */
async function* streamChat({ messages, tools = null, maxTokens = null, signal = null }) {
  const ai = await getAiConfig();
  if (!ai.ready) {
    const err = new Error('AI 未配置：请在后台「站点设置 → 内容审核 → AI 模型」填写接口地址与 API Key');
    err.code = 'AI_NOT_CONFIGURED';
    throw err;
  }

  const body = {
    model: ai.model,
    messages,
    stream: true,
    // 调用方显式传的 maxTokens 优先（如读者问答的 800），否则用后台配置
    temperature: ai.temperature ?? 0.7,
    max_tokens: maxTokens || ai.maxTokens || 2048,
  };
  if (Array.isArray(tools) && tools.length) {
    body.tools = tools;
    body.tool_choice = 'auto';
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const onAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) onAbort();
    else signal.addEventListener('abort', onAbort, { once: true });
  }

  try {
    const res = await fetch(`${ai.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ai.apiKey}`,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
      // 不跟随重定向：base URL 在保存时已过 SSRF 闸门（isPrivateUrl），
      // 但 fetch 默认会**跟随 302** —— 一个公网地址可以 302 到 169.254.169.254，
      // 把「保存时合法的地址」变成运行时的内网请求。正经的 /chat/completions 不会重定向。
      redirect: 'error',
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      const err = new Error(`模型接口返回 ${res.status}${detail ? `：${detail.slice(0, 160)}` : ''}`);
      err.code = 'AI_UPSTREAM';
      err.status = res.status;
      throw err;
    }
    if (!res.body) {
      const err = new Error('模型接口没有返回流式响应');
      err.code = 'AI_NO_STREAM';
      throw err;
    }

    // 工具调用是分片下发的，按 index 累积后再统一产出
    const toolAcc = new Map();
    let usage = null;

    for await (const chunk of parseSse(res.body)) {
      if (chunk && chunk.usage) usage = chunk.usage;
      const delta = chunk?.choices?.[0]?.delta;
      if (!delta) continue;

      if (typeof delta.content === 'string' && delta.content) {
        yield { type: 'text', text: delta.content };
      }
      if (Array.isArray(delta.tool_calls)) {
        for (const tc of delta.tool_calls) {
          const i = Number.isInteger(tc.index) ? tc.index : 0;
          const cur = toolAcc.get(i) || { id: '', name: '', args: '' };
          if (tc.id) cur.id = tc.id;
          if (tc.function?.name) cur.name = tc.function.name;
          if (tc.function?.arguments) cur.args += tc.function.arguments;
          toolAcc.set(i, cur);
        }
      }
    }

    for (const cur of toolAcc.values()) {
      if (!cur.name) continue;
      let args = {};
      let argsError = false;
      try {
        const parsed = JSON.parse(cur.args || '{}');
        // 工具参数必须是普通对象：模型偶尔给出 "[]" / "null" / 字符串，
        // 静默当成 {} 会让「畸形参数」看起来像「没传参数」，下游无从分辨。
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) argsError = true;
        else args = parsed;
      } catch (e) {
        argsError = true;
      }
      // id 兜底：个别兼容实现不给 id，客户端回传工具结果时需要稳定标识
      const id = cur.id || `tc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
      // raw = 原始参数 JSON 串：调用方（SSE 转发）要用它重建 assistant.tool_calls
      // argsError = 原始参数不是合法 JSON 对象（公开 Agent 会据此拒绝执行，不猜参数）
      yield { type: 'tool', id, name: cur.name, args, raw: cur.args || '{}', argsError };
    }
    if (usage) yield { type: 'usage', usage };
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onAbort);
  }
}

/** 非流式对话：拿一次性完整回复（用于短任务，如生成标题候选） */
async function chatOnce({ messages, maxTokens = 512 }) {
  const ai = await getAiConfig();
  if (!ai.ready) {
    const err = new Error('AI 未配置');
    err.code = 'AI_NOT_CONFIGURED';
    throw err;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${ai.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ai.apiKey}`,
      },
      body: JSON.stringify({
        model: ai.model,
        messages,
        stream: false,
        temperature: ai.temperature ?? 0.7,
        max_tokens: maxTokens,
      }),
      signal: controller.signal,
      // 同上：禁止重定向（见第一个 fetch 处的说明）
      redirect: 'error',
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      const err = new Error(`模型接口返回 ${res.status}${detail ? `：${detail.slice(0, 160)}` : ''}`);
      err.code = 'AI_UPSTREAM';
      throw err;
    }
    const data = await res.json();
    return String(data?.choices?.[0]?.message?.content || '');
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { getAiConfig, streamChat, chatOnce, isUsableBase };
