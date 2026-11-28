/**
 * AI 用量记录（A5 的数据底座）
 *
 * 只记录**计量字段**：调用数、token、耗时、工具次数、成功/失败码。
 * 绝不记录 prompt / 正文 / 密钥 —— 这张表会被后台用量页直接展示，
 * 任何正文进入这里都等于把私密内容复制了一份。
 */

'use strict';

const { localDateStr } = require('./datetime');

/** 不同兼容实现的 usage 字段名不完全一致，统一成三项 */
function normalizeUsage(raw) {
  const u = raw && typeof raw === 'object' ? raw : {};
  const num = (v) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Math.round(Number(v)) : 0);
  const prompt = num(u.prompt_tokens ?? u.input_tokens);
  const completion = num(u.completion_tokens ?? u.output_tokens);
  const total = num(u.total_tokens) || prompt + completion;
  return { prompt, completion, total };
}

/**
 * 成本估算：单价按「每百万 token」计，未配置价格时返回 null。
 * 不内置某家厂商的价格 —— 价格会变，写死只会给出错误数字。
 */
function estimateCost(usage, pricing) {
  const u = normalizeUsage(usage);
  const p = pricing && typeof pricing === 'object' ? pricing : {};
  const inPrice = Number(p.inputPerM);
  const outPrice = Number(p.outputPerM);
  if (!Number.isFinite(inPrice) || !Number.isFinite(outPrice)) return null;
  const cost = (u.prompt / 1e6) * inPrice + (u.completion / 1e6) * outPrice;
  return Math.round(cost * 1e6) / 1e6;
}

/** 错误码白名单化：上游 message 可能带 URL/密钥片段，不能原样落库 */
function safeErrorCode(err) {
  const code = String(err?.code || err?.name || 'AI_FAILED');
  if (/^[A-Z0-9_]{1,40}$/.test(code)) return code;
  if (err?.name === 'AbortError') return 'ABORTED';
  return 'AI_FAILED';
}

/**
 * 写入一条用量。任何失败都吞掉 —— 观测不能反过来打断对话。
 * @param {Function} db knex 实例（测试可注入替身）
 */
async function recordAiUsage(db, row = {}) {
  try {
    if (typeof db !== 'function') return false;
    const u = normalizeUsage(row.usage);
    // 按工具计数：A5 要求「按工具统计」。只存「工具名 → 次数」，
    // 不存参数/结果 —— 否则正文与用户指令会被复制进观测表。
    const tools = normalizeToolCounts(row.tools);
    await db('ai_usage').insert({
      kind: row.kind === 'visitor' ? 'visitor' : 'admin',
      session_id: Number.isInteger(row.sessionId) && row.sessionId > 0 ? row.sessionId : null,
      model: String(row.model || '').slice(0, 80),
      prompt_tokens: u.prompt,
      completion_tokens: u.completion,
      total_tokens: u.total,
      tool_calls: Object.keys(tools).length
        ? Object.values(tools).reduce((a, b) => a + b, 0)
        : Number.isFinite(Number(row.toolCalls)) ? Math.max(0, Math.round(Number(row.toolCalls))) : 0,
      tools: Object.keys(tools).length ? JSON.stringify(tools) : '',
      duration_ms: Number.isFinite(Number(row.durationMs)) ? Math.max(0, Math.round(Number(row.durationMs))) : 0,
      ok: row.ok !== false,
      error_code: row.ok === false ? safeErrorCode(row.error) : '',
    });
    return true;
  } catch (e) {
    return false;
  }
}

/**
 * 工具调用计数：接受 `{name: n}` 或 `[{name}]`，只保留合法工具名。
 * 名字限 48 字符、只允许字母数字下划线 —— 与 aiWriter 的工具名同形，
 * 避免把任意字符串写进统计表。
 */
function normalizeToolCounts(raw) {
  const out = {};
  if (Array.isArray(raw)) {
    for (const item of raw.slice(0, 200)) {
      const name = String(item?.name ?? item ?? '').slice(0, 48);
      if (/^[a-z0-9_]+$/i.test(name)) out[name] = (out[name] || 0) + 1;
    }
    return out;
  }
  if (raw && typeof raw === 'object') {
    for (const [k, v] of Object.entries(raw).slice(0, 60)) {
      const name = String(k).slice(0, 48);
      const n = Number(v);
      if (!/^[a-z0-9_]+$/i.test(name) || !Number.isFinite(n) || n <= 0) continue;
      out[name] = Math.min(Math.round(n), 100000);
    }
  }
  return out;
}

/** 解析库里存的 tools 列（TEXT/JSON 都可能），失败按空处理 */
function parseToolCounts(raw) {
  if (!raw) return {};
  if (typeof raw === 'object') return normalizeToolCounts(raw);
  try {
    return normalizeToolCounts(JSON.parse(String(raw)));
  } catch (e) {
    return {};
  }
}

/** 分位数（线性插值），空数组返回 0 */
function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  return Math.round(sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo));
}

/**
 * 用量汇总：调用数 / 成功数 / 错误率 / token / p50 / p95 / 按工具。
 * 输入是 `ai_usage` 的原始行（字段名与表一致）。
 */
function summarizeUsage(rows) {
  const list = Array.isArray(rows) ? rows : [];
  const durations = [];
  const byTool = {};
  const byModel = {};
  let ok = 0;
  let prompt = 0;
  let completion = 0;
  let total = 0;
  for (const r of list) {
    if (!r) continue;
    if (r.ok !== false && r.ok !== 0) ok += 1;
    prompt += Number(r.prompt_tokens) || 0;
    completion += Number(r.completion_tokens) || 0;
    total += Number(r.total_tokens) || 0;
    const d = Number(r.duration_ms);
    if (Number.isFinite(d) && d >= 0) durations.push(Math.round(d));
    for (const [name, n] of Object.entries(parseToolCounts(r.tools))) {
      byTool[name] = (byTool[name] || 0) + n;
    }
    const model = String(r.model || '').slice(0, 80) || '(未记录)';
    byModel[model] = (byModel[model] || 0) + 1;
  }
  durations.sort((a, b) => a - b);
  const calls = list.length;
  return {
    calls,
    okCalls: ok,
    errorCalls: calls - ok,
    errorRate: calls ? Math.round(((calls - ok) / calls) * 10000) / 10000 : 0,
    promptTokens: prompt,
    completionTokens: completion,
    totalTokens: total,
    avgMs: durations.length ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length) : 0,
    p50: percentile(durations, 0.5),
    p95: percentile(durations, 0.95),
    toolCalls: Object.values(byTool).reduce((a, b) => a + b, 0),
    byTool: Object.entries(byTool)
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 30),
    byModel: Object.entries(byModel)
      .map(([model, count]) => ({ model, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10),
  };
}

/**
 * 按天聚合（站点时区）。补齐没有调用的日期，前端画图不用自己补洞。
 * @param {Array} rows ai_usage 行（需含 created_at）
 * @param {number} days 天数（含今天）
 */
function usageByDay(rows, days, now = new Date()) {
  const n = Math.min(Math.max(Number(days) || 14, 1), 90);
  const list = Array.isArray(rows) ? rows : [];
  const buckets = new Map();
  for (const r of list) {
    if (!r || !r.created_at) continue;
    const d = r.created_at instanceof Date ? r.created_at : new Date(r.created_at);
    if (Number.isNaN(d.getTime())) continue;
    let key;
    try {
      key = localDateStr(d);
    } catch (e) {
      continue;
    }
    const b = buckets.get(key) || { date: key, calls: 0, errors: 0, tokens: 0 };
    b.calls += 1;
    if (r.ok === false || r.ok === 0) b.errors += 1;
    b.tokens += Number(r.total_tokens) || 0;
    buckets.set(key, b);
  }
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(now.getTime() - i * 86400000);
    let key;
    try {
      key = localDateStr(d);
    } catch (e) {
      key = '';
    }
    out.push(buckets.get(key) || { date: key, calls: 0, errors: 0, tokens: 0 });
  }
  return out;
}

/**
 * 价格配置 → 估算参数。价格按「每百万 token」填写，留空即未配置。
 * 不内置厂商价格：价格会变，写死只会给出错误数字。
 */
function usagePricing(settings) {
  const s = settings && typeof settings === 'object' ? settings : {};
  const num = (v) => {
    const raw = String(v ?? '').trim();
    // 空串不能走 Number('') —— 它等于 0，会把「没填」误判成「单价 0」
    if (!raw) return null;
    const n = Number(raw);
    return Number.isFinite(n) && n >= 0 ? n : null;
  };
  const inputPerM = num(s.ai_price_input_per_m);
  const outputPerM = num(s.ai_price_output_per_m);
  const configured = inputPerM !== null && outputPerM !== null;
  return {
    configured,
    inputPerM,
    outputPerM,
    currency: String(s.ai_price_currency || 'USD').slice(0, 8),
  };
}

module.exports = {
  normalizeUsage,
  estimateCost,
  safeErrorCode,
  recordAiUsage,
  normalizeToolCounts,
  parseToolCounts,
  summarizeUsage,
  usageByDay,
  usagePricing,
};
