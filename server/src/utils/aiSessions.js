/**
 * AI 会话的纯函数部分（无 DB / 无网络，可离线测试）
 *
 * 两种会话共用一张表：
 *   - admin：后台写作助手，持久保存，可继续/重命名/删除；
 *   - visitor：公开阅读助手，按访客令牌哈希归并，2 小时滑动过期，最多 20 条。
 *
 * 这里只放「不碰数据库也能判断」的规则：令牌格式、会话标题、消息清洗、
 * 访客历史合并、确定性纪要。路由层负责落库。
 */

'use strict';

const crypto = require('crypto');

/** 访客令牌：客户端随机生成，只用于归并同一浏览器的会话 */
const VISITOR_TOKEN_RE = /^[A-Za-z0-9_-]{16,64}$/;
/** 访客会话滑动过期时间 */
const VISITOR_TTL_MS = 2 * 60 * 60 * 1000;
/** 访客会话最多保留的消息条数（问 + 答各算一条） */
const VISITOR_MAX_MESSAGES = 20;
/** 访客历史回填给模型的上限 */
const VISITOR_HISTORY_TURNS = 6;
/** 后台会话超过这个条数时压缩 */
const ADMIN_COMPRESS_AT = 60;
/** 压缩后保留的最近消息条数 */
const ADMIN_KEEP_AFTER_COMPRESS = 24;
/** 单条消息正文上限 */
const MAX_MESSAGE_CHARS = 20000;
/** 会话标题上限 */
const MAX_TITLE_CHARS = 80;

function validVisitorToken(token) {
  return typeof token === 'string' && VISITOR_TOKEN_RE.test(token);
}

/**
 * 访客令牌 → 库里存的键。
 *
 * 不存原令牌：数据库里出现「可用于继续别人会话的凭证」本身就是风险。
 * 用服务端 secret 做 HMAC，拿到库也无法反推令牌。
 */
function visitorKey(token, secret) {
  const t = String(token || '');
  if (!validVisitorToken(t)) return '';
  return crypto.createHmac('sha256', String(secret || 'xalor-ai-visitor')).update(t).digest('hex');
}

function clip(text, max) {
  return String(text == null ? '' : text).slice(0, max);
}

/** 从第一条用户消息生成会话标题 */
function sessionTitleFrom(messages, fallback = '新会话') {
  const list = Array.isArray(messages) ? messages : [];
  const first = list.find((m) => m && m.role === 'user' && String(m.content || '').trim());
  if (!first) return clip(fallback, MAX_TITLE_CHARS) || '新会话';
  const oneLine = String(first.content).replace(/\s+/g, ' ').trim();
  return clip(oneLine, 40) || clip(fallback, MAX_TITLE_CHARS) || '新会话';
}

/**
 * 校验并清洗客户端回传的消息。
 * 只接受 user / assistant / tool 三种角色；assistant 可带 tool_calls，
 * tool 必须带 tool_call_id。任何非法条目整条丢弃（不猜）。
 */
function normalizeSessionMessages(input) {
  const list = Array.isArray(input) ? input : [];
  const out = [];
  for (const raw of list.slice(0, 80)) {
    if (!raw || typeof raw !== 'object') continue;
    const role = String(raw.role || '');
    if (!['user', 'assistant', 'tool'].includes(role)) continue;
    const content = clip(typeof raw.content === 'string' ? raw.content : '', MAX_MESSAGE_CHARS);
    if (role === 'tool') {
      const id = clip(raw.tool_call_id, 80);
      if (!id) continue;
      out.push({ role, content, tool_call_id: id, meta: null });
      continue;
    }
    if (role === 'user' && !content.trim()) continue;
    const calls = Array.isArray(raw.tool_calls)
      ? raw.tool_calls.slice(0, 8).map((tc) => ({
          id: clip(tc?.id, 80),
          type: 'function',
          function: {
            name: clip(tc?.function?.name, 48),
            arguments: clip(tc?.function?.arguments, 24000) || '{}',
          },
        })).filter((tc) => tc.id && tc.function.name)
      : [];
    if (role === 'assistant' && !content && !calls.length) continue;
    let meta = null;
    if (raw.meta && typeof raw.meta === 'object') {
      try {
        meta = JSON.stringify(raw.meta).slice(0, 8000);
      } catch (e) {
        meta = null;
      }
    }
    out.push(calls.length
      ? { role, content, tool_calls: calls, meta }
      : { role, content, meta });
  }
  return out;
}

/** 只保留最近 max 条，同时清掉没有配对 assistant 的孤儿 tool 消息 */
function capMessages(rows, max) {
  const list = Array.isArray(rows) ? rows.slice() : [];
  const kept = list.slice(-Math.max(1, Number(max) || 1));
  const ids = new Set();
  for (const r of kept) {
    const calls = r && r.tool_calls;
    if (Array.isArray(calls)) for (const c of calls) if (c && c.id) ids.add(c.id);
  }
  return kept.filter((r) => !r || r.role !== 'tool' || ids.has(r.tool_call_id));
}

/**
 * 访客历史：库里存的是「问/答」，回填给模型时只取最近 N 轮，
 * 并转成模型能吃的 user/assistant 两条角色（tool 结果不回放）。
 */
function visitorHistory(stored, maxTurns = VISITOR_HISTORY_TURNS) {
  const rows = Array.isArray(stored) ? stored : [];
  return rows
    .filter((r) => r && (r.role === 'user' || r.role === 'assistant'))
    .filter((r) => String(r.content || '').trim())
    .slice(-Math.max(1, Number(maxTurns) || 1) * 2)
    .map((r) => ({ role: r.role, content: clip(r.content, 1200) }));
}

/**
 * 不调用模型时的兜底纪要：把最早的几条用户诉求拼起来。
 * 用于压缩失败（未配置模型 / 上游超时）时仍然能保住「站长要过什么」。
 */
function deterministicSummary(rows, maxChars = 600) {
  const list = Array.isArray(rows) ? rows : [];
  const lines = list
    .filter((r) => r && r.role === 'user' && String(r.content || '').trim())
    .map((r) => `站长：${String(r.content).replace(/\s+/g, ' ').trim().slice(0, 120)}`);
  return clip(lines.join('\n'), maxChars);
}

function visitorExpiry(now = Date.now()) {
  return new Date(now + VISITOR_TTL_MS);
}

module.exports = {
  VISITOR_TOKEN_RE,
  VISITOR_TTL_MS,
  VISITOR_MAX_MESSAGES,
  VISITOR_HISTORY_TURNS,
  ADMIN_COMPRESS_AT,
  ADMIN_KEEP_AFTER_COMPRESS,
  MAX_MESSAGE_CHARS,
  MAX_TITLE_CHARS,
  validVisitorToken,
  visitorKey,
  sessionTitleFrom,
  normalizeSessionMessages,
  capMessages,
  visitorHistory,
  deterministicSummary,
  visitorExpiry,
};
