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
const { runReaderAgent } = require('../utils/aiAgent');
const { ok, retryAfter } = require('../utils/response');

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
const inflight = new Map(); // ip -> count
const MAX_INFLIGHT_PER_IP = 1;

/** 读者就当前文章提问（SSE 流式） */
router.post('/ask', askLimiter, async (req, res) => {
  const ip = req.ip || 'unknown';
  const running = inflight.get(ip) || 0;
  if (running >= MAX_INFLIGHT_PER_IP) {
    retryAfter(res, 5);
    return res.status(429).json({ code: 1, message: '上一个问题还没答完，稍等一下', data: null });
  }
  inflight.set(ip, running + 1);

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
    const n = (inflight.get(ip) || 1) - 1;
    if (n <= 0) inflight.delete(ip);
    else inflight.set(ip, n);
  };

  const ac = new AbortController();
  req.on('close', () => {
    closed = true;
    ac.abort();
  });

  try {
    const slug = String(req.body?.slug || '').slice(0, 220);
    const question = String(req.body?.question || '').slice(0, 500);
    if (!slug) {
      send({ type: 'error', code: 'INVALID_ARTICLE', message: '缺少文章', retryable: false });
      return res.end();
    }

    const article = await db('articles')
      .where('slug', slug)
      .where('status', 'published')
      .first('title', 'slug', 'summary', 'content');
    if (!article) {
      send({ type: 'error', code: 'ARTICLE_NOT_FOUND', message: '文章不存在', retryable: false });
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
      onEvent: send,
    });
  } catch (e) {
    send({ type: 'error', code: 'AI_FAILED', message: '回答失败，请稍后再试', retryable: true });
  } finally {
    release();
    res.end();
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
