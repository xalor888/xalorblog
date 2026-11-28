/**
 * 公开 AI 接口：博客页面阅读助手（读者问答）
 *
 * 定位：读者在文章页就这篇文章提问，AI 以**这一篇**为主、可读取/检索站内其他文章，
 * 联网搜索按后台开关提供；四个只读工具与工具循环在 `utils/aiAgent.js` 里，
 * 本文件只负责三件路由层的事：
 *   1. 限流 —— 每次问答都烧 token，按 IP 限次 + 限制同一 IP 并发；
 *   2. SSE 转发 —— 把 Agent 的 text/tool/citations/suggestions/done/error 事件刷给前端；
 *   3. 断开即中止 —— 客户端关面板/点取消时 abort 上游，不让请求悬挂白烧 token。
 *
 * 安全边界由 Agent 负责（只读工具白名单、参数校验、超时、轮数上限、注入防线）。
 */

'use strict';

const express = require('express');
const rateLimit = require('express-rate-limit');
const asyncGuard = require('../utils/asyncGuard');
const db = require('../db');
const config = require('../config');
const { runReaderAgent } = require('../utils/aiAgent');
const { ok, retryAfter } = require('../utils/response');
const {
  validVisitorToken,
  visitorKey,
  capMessages,
  visitorHistory,
  visitorExpiry,
  VISITOR_MAX_MESSAGES,
} = require('../utils/aiSessions');
const { recordAiUsage, normalizeUsage } = require('../utils/aiUsage');
const { createInflightGate } = require('../utils/aiGuards');

const router = express.Router();

/** 每 IP 每小时 20 次问答：正常读者读一篇文章不会问这么多，脚本刷不动 */
const askLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { code: 1, message: '提问次数已达上限，请稍后再试', data: null },
});

/** 同一 IP 同时只允许一个问答在进行：并发刷会同时烧多份 token */
const MAX_INFLIGHT_PER_IP = 1;
const inflight = createInflightGate(MAX_INFLIGHT_PER_IP);

/** 访客会话读写：比问答宽松（每次打开面板读一次、每轮写一次），仍按 IP 限速 */
const sessionLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 120,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { code: 1, message: '操作过于频繁，请稍后再试', data: null },
});

/** 访客令牌 → 当前有效会话（滑动过期，2 小时） */
async function findVisitorSession(token) {
  const key = visitorKey(token, config.jwt?.secret);
  if (!key) return null;
  return db('ai_sessions')
    .where({ kind: 'visitor', token_hash: key })
    .andWhere('expires_at', '>', db.fn.now())
    .orderBy('last_active_at', 'desc')
    .first();
}

/**
 * 读访客会话（面板打开时回填历史）。
 * 令牌是客户端随机生成的，只用于归并同一浏览器；库里存的是 HMAC，不存原令牌。
 */
router.get('/visitor/session', sessionLimiter, asyncGuard(async (req, res) => {
  const token = String(req.query.token || '');
  if (!validVisitorToken(token)) return ok(res, { session: null, messages: [] });
  const row = await findVisitorSession(token);
  if (!row) return ok(res, { session: null, messages: [] });
  const rows = await db('ai_messages').where({ session_id: row.id }).orderBy('seq', 'asc')
    .select('role', 'content');
  return ok(res, {
    session: { id: row.id, expires_at: row.expires_at },
    messages: visitorHistory(rows, 10),
  });
}));

/**
 * 保存一轮访客问答（只存问/答，不存工具结果与引用）。
 * 正文限长 + 条数封顶，过期即不再续写（旧会话自然被清理任务回收）。
 */
router.post('/visitor/messages', sessionLimiter, asyncGuard(async (req, res) => {
  const token = String(req.body?.token || '');
  if (!validVisitorToken(token)) return res.status(400).json({ code: 1, message: '访客令牌不合法', data: null });
  const question = String(req.body?.question || '').trim().slice(0, 500);
  const answer = String(req.body?.answer || '').trim().slice(0, 8000);
  if (!question || !answer) return res.status(400).json({ code: 1, message: '问答内容不完整', data: null });
  const key = visitorKey(token, config.jwt?.secret);
  let row = await findVisitorSession(token);
  if (!row) {
    const [id] = await db('ai_sessions').insert({
      kind: 'visitor',
      token_hash: key,
      title: '访客会话',
      message_count: 0,
      expires_at: visitorExpiry(),
      last_active_at: db.fn.now(),
    });
    row = { id };
  }
  const existing = await db('ai_messages').where({ session_id: row.id }).orderBy('seq', 'asc')
    .select('role', 'content');
  const merged = capMessages([
    ...existing,
    { role: 'user', content: question },
    { role: 'assistant', content: answer },
  ], VISITOR_MAX_MESSAGES);
  await db.transaction(async (trx) => {
    await trx('ai_messages').where({ session_id: row.id }).del();
    await trx('ai_messages').insert(merged.map((m, i) => ({
      session_id: row.id,
      seq: i + 1,
      role: m.role,
      content: m.content || '',
    })));
    await trx('ai_sessions').where({ id: row.id }).update({
      message_count: merged.length,
      expires_at: visitorExpiry(),
      last_active_at: trx.fn.now(),
      updated_at: trx.fn.now(),
    });
  });
  return ok(res, { id: row.id, message_count: merged.length }, '已保存');
}));

/** 读者就当前文章提问（SSE 流式） */
router.post('/ask', askLimiter, async (req, res) => {
  const ip = req.ip || 'unknown';
  if (!inflight.tryAcquire(ip)) {
    retryAfter(res, 5);
    return res.status(429).json({ code: 1, message: '上一个问题还没答完，稍等一下', data: null });
  }

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (typeof res.flushHeaders === 'function') res.flushHeaders();

  let closed = false;
  const send = (obj) => {
    if (closed) return;
    try {
      res.write(`data: ${JSON.stringify(obj)}\n\n`);
    } catch (e) {
      /* 连接已断 */
    }
  };
  const release = () => {
    inflight.release(ip);
  };

  const ac = new AbortController();
  req.on('close', () => {
    closed = true;
    ac.abort();
  });

  const startedAt = Date.now();
  const usageTotal = { prompt: 0, completion: 0, total: 0 };
  const toolCounts = {};
  let askOk = true;
  const onEvent = (obj) => {
    if (obj && obj.type === 'usage') {
      const u = normalizeUsage(obj.usage);
      usageTotal.prompt += u.prompt;
      usageTotal.completion += u.completion;
      usageTotal.total += u.total;
    } else if (obj && obj.type === 'tool' && obj.phase === 'start' && obj.name) {
      const name = String(obj.name).slice(0, 48);
      if (/^[a-z0-9_]+$/i.test(name)) toolCounts[name] = (toolCounts[name] || 0) + 1;
    } else if (obj && obj.type === 'error' && obj.code !== 'ABORTED') {
      askOk = false;
    }
    send(obj);
  };

  try {
    const slug = String(req.body?.slug || '').slice(0, 220);
    const question = String(req.body?.question || '').slice(0, 500);
    if (!slug) {
      onEvent({ type: 'error', code: 'INVALID_ARTICLE', message: '缺少文章', retryable: false });
      return res.end();
    }

    const article = await db('articles')
      .where('slug', slug)
      .where('status', 'published')
      .first('title', 'slug', 'summary', 'content');
    if (!article) {
      onEvent({ type: 'error', code: 'ARTICLE_NOT_FOUND', message: '文章不存在', retryable: false });
      return res.end();
    }

    const { getAllSettings } = require('../utils/settings');
    const settings = await getAllSettings();

    await runReaderAgent({
      article,
      question,
      history: req.body?.history,
      settings,
      signal: ac.signal,
      onEvent,
    });
  } catch (e) {
    askOk = false;
    onEvent({ type: 'error', code: 'AI_FAILED', message: '回答失败，请稍后再试', retryable: true });
  } finally {
    // 用量落库（只存计量字段）；任何失败都吞掉，不影响已结束的问答
    release();
    res.end();
    recordAiUsage(db, {
      kind: 'visitor',
      usage: {
        prompt_tokens: usageTotal.prompt,
        completion_tokens: usageTotal.completion,
        total_tokens: usageTotal.total,
      },
      tools: toolCounts,
      durationMs: Date.now() - startedAt,
      ok: askOk,
      error: askOk ? null : { code: 'AI_FAILED' },
    });
  }
});

/** 前台据此决定是否显示「问 AI」入口（未配模型时不显示，避免点了报错） */
router.get('/status', asyncGuard(async (req, res) => {
  const { getAiConfig } = require('../utils/aiClient');
  const ai = await getAiConfig().catch(() => ({ ready: false }));
  // 走统一 helper 而不是手写 res.json：全站响应形状必须由 response.js 单点决定，
  // 否则将来在里面加字段（比如 requestId / 统一时间戳）时，这一处会被漏掉。
  return ok(res, { ready: ai.ready === true });
}));

module.exports = router;
