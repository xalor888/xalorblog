/**
 * LLM 客户端（OpenAI 兼容协议 · 统一 Provider 抽象）
 *
 * 配置优先级：后台设置 > 服务器 .env > DEFAULT_AI_PROVIDER：
 *   api_key / base_url / model / reasoning_effort / temperature / max_tokens
 *   留空即回落 env（AI_API_KEY / AI_BASE_URL / AI_MODEL / AI_REASONING_EFFORT / ...）。
 *
 * 存量兼容策略：
 *   已保存的 ai_model / AI_MODEL（包括 gpt-4o-mini 等旧模型）按原值继续使用，
 *   不会在升级后强行替换导致站点不可用；isLegacyModel() 供后台展示温和迁移提示。
 *
 * 能力：
 *   - resolveAiConfig() / getAiConfig()  统一解析 provider 描述
 *   - buildChatPayload()                 统一构造 OpenAI 兼容请求体（按需附加 reasoning_effort）
 *   - streamChat()                       流式对话，逐块产出文本或工具调用（供 SSE 接口转发）
 *   - chatOnce()                         非流式，拿一次性完整回复（写作压缩 / 评论二判 / 配置测试）
 *
 * 安全：baseUrl 强制 https 且拦截私有/保留 IP（isUsableBase），所有出站请求
 * 显式 redirect: 'error'、带超时与客户端断开中止。
 */

'use strict';

const config = require('../config');
const { getAllSettings } = require('./settings');
const { isPrivateUrl } = require('./netGuard');

/** 默认模型 Provider 描述（现代具备推理能力的 OpenAI 兼容模型） */
const DEFAULT_AI_PROVIDER = Object.freeze({
  baseUrl: 'https://api.openai.com/v1',
  model: 'gpt-5-mini',
  temperature: 0.7,
  maxTokens: 4096,
  reasoningEffort: '',
});

const FALLBACK_BASE = DEFAULT_AI_PROVIDER.baseUrl;
const FALLBACK_MODEL = DEFAULT_AI_PROVIDER.model;
const MAX_TOKENS_MIN = 256;
const MAX_TOKENS_MAX = 32768;
/** 允许的推理强度：空串表示省略该字段（兼容所有不支持 reasoning_effort 的服务商） */
const REASONING_EFFORTS = Object.freeze(['', 'low', 'medium', 'high']);
/** 已知旧版/已过时模型名（用于后台温和迁移提示，不阻断存量运行） */
const LEGACY_MODELS = Object.freeze([
  'gpt-4o-mini',
  'gpt-3.5-turbo',
  'gpt-4-turbo',
  'gpt-4',
  'moonshot-v1-8k',
  'moonshot-v1-32k',
]);

/** 单次请求上限：写作类长文生成与推理模型留足时间，但不能无限挂 */
const TIMEOUT_MS = 90000;

/** 判定模型名是否属于过时旧型号（仅用于界面提示，不影响实际调用） */
function isLegacyModel(model) {
  const m = String(model || '').trim().toLowerCase();
  if (!m) return false;
  return LEGACY_MODELS.some((old) => m === old || m.startsWith(`${old}-`));
}

/** 归一化推理强度参数 */
function normalizeReasoningEffort(raw) {
  const v = String(raw ?? '').trim().toLowerCase();
  return REASONING_EFFORTS.includes(v) ? v : '';
}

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
  if (isPrivateUrl(u)) return false;

  // ③ 其余 https 放行
  if (/^https:\/\//i.test(u)) return true;

  return false;
}

/**
 * 纯函数：把 settings 对象 + 服务器 env 合成统一模型 Provider 配置。
 * 供 getAiConfig / aiModeration / 公开就绪态接口共用，杜绝各模块各自拼配置。
 */
function resolveAiConfig(settings = {}) {
  const s = settings && typeof settings === 'object' ? settings : {};
  const apiKey = String(s.ai_api_key || config.ai?.apiKey || '').trim();
  const baseUrl = String(s.ai_base_url || config.ai?.baseUrl || FALLBACK_BASE)
    .trim()
    .replace(/\/+$/, '');
  const model = String(s.ai_model || config.ai?.model || FALLBACK_MODEL).trim();

  // 生成参数：后台设置 > 服务器 env > DEFAULT_AI_PROVIDER；越界值回落默认
  const tStr = String(s.ai_temperature ?? '').trim() || String(config.ai?.temperature ?? '').trim();
  const tRaw = parseFloat(tStr);
  const temperature = Number.isFinite(tRaw) && tRaw >= 0 && tRaw <= 2
    ? tRaw
    : DEFAULT_AI_PROVIDER.temperature;

  const mStr = String(s.ai_max_tokens ?? '').trim() || String(config.ai?.maxTokens ?? '').trim();
  const mRaw = parseInt(mStr, 10);
  const maxTokens = Number.isFinite(mRaw) && mRaw >= MAX_TOKENS_MIN && mRaw <= MAX_TOKENS_MAX
    ? mRaw
    : DEFAULT_AI_PROVIDER.maxTokens;

  const reasoningEffort = normalizeReasoningEffort(
    String(s.ai_reasoning_effort ?? '').trim() || config.ai?.reasoningEffort || DEFAULT_AI_PROVIDER.reasoningEffort,
  );

  // 自定义写作助手人设（仅管理端使用；公开接口不下发、导出剔除）
  const systemPrompt = String(s.ai_system_prompt || '').trim().slice(0, 3000);
  // 上下文控制：默认按现代长上下文模型给足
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
    reasoningEffort,
    systemPrompt,
    ctxChars,
    ctxTurns,
    ctxCompress,
    // 必须同时有 key 且地址可用，才算配置就绪
    ready: !!apiKey && isUsableBase(baseUrl),
  };
}

/** 解析当前生效的模型配置 */
async function getAiConfig() {
  const s = await getAllSettings();
  return resolveAiConfig(s);
}

/**
 * 统一构造 OpenAI 兼容 /chat/completions 请求体。
 * reasoningEffort 仅在配置了 low/medium/high 且未被调用方显式关闭时附加，
 * 避免向不支持该字段的 OpenAI 兼容网关发未知字段导致 400。
 */
function buildChatPayload(ai, {
  messages,
  tools = null,
  maxTokens = null,
  temperature = null,
  reasoningEffort = undefined,
  stream = false,
} = {}) {
  const body = {
    model: ai.model,
    messages,
    stream: !!stream,
    temperature: typeof temperature === 'number' && Number.isFinite(temperature)
      ? temperature
      : (ai.temperature ?? DEFAULT_AI_PROVIDER.temperature),
    max_tokens: maxTokens || ai.maxTokens || DEFAULT_AI_PROVIDER.maxTokens,
  };
  const effort = reasoningEffort !== undefined
    ? normalizeReasoningEffort(reasoningEffort)
    : normalizeReasoningEffort(ai.reasoningEffort);
  if (effort) {
    body.reasoning_effort = effort;
  }
  if (Array.isArray(tools) && tools.length) {
    body.tools = tools;
    body.tool_choice = 'auto';
  }
  return body;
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
 * @param {number} [opts.temperature]
 * @param {string} [opts.reasoningEffort]
 * @param {AbortSignal} [opts.signal] 客户端断开时传入以中止上游
 * @yields {{type:'text',text:string} | {type:'tool',id:string,name:string,args:object} | {type:'usage',usage:object}}
 */
async function* streamChat({
  messages,
  tools = null,
  maxTokens = null,
  temperature = null,
  reasoningEffort = undefined,
  signal = null,
}) {
  const ai = await getAiConfig();
  if (!ai.ready) {
    const err = new Error('AI 未配置：请在后台「站点设置 → 内容审核 → AI 模型」填写接口地址与 API Key');
    err.code = 'AI_NOT_CONFIGURED';
    throw err;
  }

  const body = buildChatPayload(ai, {
    messages,
    tools,
    maxTokens,
    temperature,
    reasoningEffort,
    stream: true,
  });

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
      // 禁止运行时 302 跳到内网。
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
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) argsError = true;
        else args = parsed;
      } catch (e) {
        argsError = true;
      }
      const id = cur.id || `tc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
      yield { type: 'tool', id, name: cur.name, args, raw: cur.args || '{}', argsError };
    }
    if (usage) yield { type: 'usage', usage };
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onAbort);
  }
}

/** 按字节上限读取 JSON 响应体（防异常上游返回超大 body 耗尽内存） */
async function readJsonCapped(res, maxBodyBytes) {
  if (!maxBodyBytes || maxBodyBytes <= 0) {
    return res.json();
  }
  const reader = res.body?.getReader();
  if (!reader) {
    const err = new Error('模型接口响应体不可读');
    err.code = 'AI_BAD_RESPONSE';
    throw err;
  }
  let size = 0;
  const chunks = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.length;
    if (size > maxBodyBytes) {
      await reader.cancel().catch(() => {});
      const err = new Error('模型接口响应体超限');
      err.code = 'AI_RESPONSE_TOO_LARGE';
      throw err;
    }
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch (e) {
    const err = new Error('模型接口返回非 JSON');
    err.code = 'AI_BAD_RESPONSE';
    throw err;
  }
}

/** 非流式对话：拿一次性完整回复（用于短任务：历史压缩 / 评论二判 / 配置测试） */
async function chatOnce({
  messages,
  maxTokens = 512,
  temperature = null,
  reasoningEffort = undefined,
  timeoutMs = TIMEOUT_MS,
  maxBodyBytes = 0,
  ai: explicitAi = null,
}) {
  const ai = explicitAi || (await getAiConfig());
  if (!ai.ready) {
    const err = new Error('AI 未配置');
    err.code = 'AI_NOT_CONFIGURED';
    throw err;
  }
  const body = buildChatPayload(ai, {
    messages,
    maxTokens,
    temperature,
    reasoningEffort,
    stream: false,
  });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs || TIMEOUT_MS);
  try {
    const res = await fetch(`${ai.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ai.apiKey}`,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
      redirect: 'error',
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      const err = new Error(`模型接口返回 ${res.status}${detail ? `：${detail.slice(0, 160)}` : ''}`);
      err.code = 'AI_UPSTREAM';
      err.status = res.status;
      throw err;
    }
    const data = await readJsonCapped(res, maxBodyBytes);
    return String(data?.choices?.[0]?.message?.content || '');
  } finally {
    clearTimeout(timer);
  }
}

module.exports = {
  DEFAULT_AI_PROVIDER,
  MAX_TOKENS_MIN,
  MAX_TOKENS_MAX,
  REASONING_EFFORTS,
  LEGACY_MODELS,
  isLegacyModel,
  normalizeReasoningEffort,
  resolveAiConfig,
  getAiConfig,
  buildChatPayload,
  streamChat,
  chatOnce,
  isUsableBase
};
