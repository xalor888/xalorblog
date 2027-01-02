import crypto from 'node:crypto';
import type { FastifyPluginAsync } from 'fastify';
import { and, asc, count, desc, eq, gt, gte, like, or } from 'drizzle-orm';
import { escapeLike } from '@xalor/shared';
import { getDb, schema } from '../db/client.js';
import { env } from '../env.js';
import { checkPublicQueryGuard, runReaderAgent } from '../services/aiAgent.js';
import { chatOnce, recordAiUsage, resolveAiConfig } from '../services/aiService.js';
import { normalizeIpKey } from '../services/reputation.js';
import { fail, ok, retryAfter } from '../services/response.js';
import { getAllSettings } from '../services/settings.js';
import { resolveWebSearchReady } from '../services/webSearch.js';

const inflightIps = new Set<string>();
const ipCooldown = new Map<string, number>();
const ipDayHits = new Map<string, number[]>();
const fpHourHits = new Map<string, number[]>();

const COOLDOWN_MS = 2_500;
const IP_DAY_CAP = 50;
const FP_HOUR_CAP = 25;

function validVisitorToken(token: string): boolean {
  return /^[A-Za-z0-9_-]{16,80}$/.test(token);
}

function isAllowedOrigin(origin: string | undefined, host: string | undefined): boolean {
  if (!origin) return true;
  try {
    const o = new URL(origin);
    if (host && o.host.toLowerCase() === host.toLowerCase()) return true;
    if (/(?:^|\.)xalor\.cn$/i.test(o.hostname)) return true;
    if (!env.isProd && (o.hostname === '127.0.0.1' || o.hostname === 'localhost')) return true;
    return false;
  } catch {
    return false;
  }
}

function bumpWindow(map: Map<string, number[]>, key: string, windowMs: number, cap: number): boolean {
  const now = Date.now();
  const list = (map.get(key) || []).filter((t) => now - t < windowMs);
  if (list.length >= cap) {
    map.set(key, list);
    return false;
  }
  list.push(now);
  map.set(key, list);
  if (map.size > 2000) {
    const first = map.keys().next().value;
    if (first) map.delete(first);
  }
  return true;
}

function visitorHash(token: string): string {
  return crypto.createHmac('sha256', env.jwt.secret).update(`visitor:${token}`).digest('hex');
}

async function saveVisitorTurn(token: string, question: string, answer: string) {
  const db = getDb();
  const key = visitorHash(token);
  const exp = new Date(Date.now() + 2 * 3600_000);
  let [row] = await db
    .select()
    .from(schema.aiSessions)
    .where(and(eq(schema.aiSessions.kind, 'visitor'), eq(schema.aiSessions.token_hash, key), gt(schema.aiSessions.expires_at, new Date())))
    .limit(1);
  if (!row) {
    const [ins] = await db.insert(schema.aiSessions).values({
      kind: 'visitor',
      token_hash: key,
      title: '访客会话',
      message_count: 0,
      expires_at: exp,
    });
    [row] = await db.select().from(schema.aiSessions).where(eq(schema.aiSessions.id, Number(ins.insertId))).limit(1);
  }
  const existing = await db
    .select({ role: schema.aiMessages.role, content: schema.aiMessages.content })
    .from(schema.aiMessages)
    .where(eq(schema.aiMessages.session_id, row.id))
    .orderBy(asc(schema.aiMessages.seq));
  const merged = [
    ...existing.map((m) => ({ role: m.role, content: m.content || '' })),
    { role: 'user' as const, content: question },
    { role: 'assistant' as const, content: answer },
  ].slice(-20);

  await db.delete(schema.aiMessages).where(eq(schema.aiMessages.session_id, row.id));
  await db.insert(schema.aiMessages).values(
    merged.map((m, i) => ({ session_id: row.id, seq: i + 1, role: m.role, content: m.content })),
  );
  await db
    .update(schema.aiSessions)
    .set({ message_count: merged.length, expires_at: exp, last_active_at: new Date() })
    .where(eq(schema.aiSessions.id, row.id));
  return { id: row.id, message_count: merged.length };
}

export const aiPublicRoutes: FastifyPluginAsync = async (app) => {
  app.get('/status', async (_req, reply) => {
    try {
      const settings = await getAllSettings();
      const cfg = resolveAiConfig(settings);
      return ok(reply, {
        ready: cfg.ready,
        webSearch: resolveWebSearchReady(settings),
        moderation: settings.ai_moderation !== false,
        scopeGuard: settings.ai_scope_guard !== false,
      });
    } catch {
      return ok(reply, { ready: false, webSearch: false, moderation: true, scopeGuard: true });
    }
  });

  app.get<{ Querystring: { token?: string } }>('/visitor/session', async (req, reply) => {
    const token = String(req.query.token || '');
    if (!validVisitorToken(token)) return ok(reply, { session: null, messages: [] });
    const db = getDb();
    const key = visitorHash(token);
    const [row] = await db
      .select()
      .from(schema.aiSessions)
      .where(and(eq(schema.aiSessions.kind, 'visitor'), eq(schema.aiSessions.token_hash, key), gt(schema.aiSessions.expires_at, new Date())))
      .orderBy(desc(schema.aiSessions.last_active_at))
      .limit(1);
    if (!row) return ok(reply, { session: null, messages: [] });
    const msgs = await db
      .select({ role: schema.aiMessages.role, content: schema.aiMessages.content })
      .from(schema.aiMessages)
      .where(eq(schema.aiMessages.session_id, row.id))
      .orderBy(asc(schema.aiMessages.seq));
    return ok(reply, { session: { id: row.id, expires_at: row.expires_at }, messages: msgs.slice(-20) });
  });

  app.post<{ Body: { token?: string; question?: string; answer?: string } }>(
    '/visitor/messages',
    { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const token = String(req.body?.token || '');
      if (!validVisitorToken(token)) return fail(reply, '访客令牌不合法');
      const question = String(req.body?.question || '').trim().slice(0, 500);
      const answer = String(req.body?.answer || '').trim().slice(0, 8000);
      if (!question || !answer) return fail(reply, '问答内容不完整');
      const saved = await saveVisitorTurn(token, question, answer);
      return ok(reply, saved, '已保存');
    },
  );

  app.post<{
    Body: {
      slug?: string;
      question?: string;
      session_token?: string;
      stream?: boolean;
      history?: Array<{ role: string; content: string }>;
    };
  }>(
    '/ask',
    { config: { rateLimit: { max: 20, timeWindow: '1 hour' } } },
    async (req, reply) => {
      // 防跨站盗刷 / 第三方反代
      const origin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
      if (!isAllowedOrigin(origin, req.headers.host)) {
        return fail(reply, '禁止跨站调用 AI 助手接口', 403, 'ORIGIN_FORBIDDEN');
      }

      const body = req.body || {};
      const slug = String(body.slug || '').trim().slice(0, 220);
      const question = String(body.question || '').trim();
      const accept = String(req.headers.accept || '');
      const wantStream = Boolean(body.stream || slug || accept.includes('text/event-stream'));

      const ipKey = normalizeIpKey(req.ip);
      const fpKey = String(req.headers['x-fp'] || '').slice(0, 64);

      if (inflightIps.has(ipKey)) {
        retryAfter(reply, 5);
        return fail(reply, '上一个问题还没答完，请稍等', 429);
      }
      const lastHit = ipCooldown.get(ipKey) || 0;
      if (Date.now() - lastHit < COOLDOWN_MS) {
        retryAfter(reply, 3);
        return fail(reply, '提问太快啦，请稍等 3 秒再试', 429);
      }
      if (!bumpWindow(ipDayHits, ipKey, 86_400_000, IP_DAY_CAP)) {
        retryAfter(reply, 3600);
        return fail(reply, '今日提问次数已达上限，明天再来吧', 429, 'DAILY_IP_CAP');
      }
      if (fpKey && !bumpWindow(fpHourHits, fpKey, 3_600_000, FP_HOUR_CAP)) {
        retryAfter(reply, 600);
        return fail(reply, '本小时提问过于频繁，请稍后再试', 429, 'HOURLY_FP_CAP');
      }

      if (!question) {
        return fail(reply, '请输入想问的问题', 400, 'EMPTY_QUESTION');
      }

      const settings = await getAllSettings();
      const preGuard = checkPublicQueryGuard(question, {
        scopeGuard: settings.ai_scope_guard !== false,
        hasArticleSlug: Boolean(slug),
      });
      if (!preGuard.ok) {
        return fail(reply, preGuard.message, preGuard.code === 'OUT_OF_SCOPE' || preGuard.code === 'PROMPT_INJECTION' ? 403 : 400, preGuard.code);
      }

      // 全站每日访客配额上限，保护站长 API 密钥不被薅干
      const dailyLimit = Math.max(10, Math.min(5000, Number(settings.ai_visitor_daily_limit) || 100));
      try {
        const dayStart = new Date();
        dayStart.setHours(0, 0, 0, 0);
        const [cntRow] = await getDb()
          .select({ cnt: count() })
          .from(schema.aiUsage)
          .where(and(eq(schema.aiUsage.kind, 'visitor'), gte(schema.aiUsage.created_at, dayStart)));
        if (Number(cntRow?.cnt || 0) >= dailyLimit) {
          retryAfter(reply, 3600);
          return fail(reply, '今日 AI 阅读助手配额已用完，明天零点自动恢复。', 429, 'GLOBAL_DAILY_CAP');
        }
      } catch { /* DB 查询失败时允许继续交由单 IP 限流兜底 */ }

      ipCooldown.set(ipKey, Date.now());
      inflightIps.add(ipKey);

      const incomingToken = String(body.session_token || '').trim();
      const sessionToken = validVisitorToken(incomingToken)
        ? incomingToken
        : crypto.randomBytes(16).toString('base64url');

      if (!wantStream) {
        const started = Date.now();
        let usage = { prompt: 0, completion: 0, total: 0 };
        let okFlag = true;
        let model = '';
        let errorCode = '';
        try {
          const cfg = resolveAiConfig(settings);
          model = cfg.model;
          if (!cfg.ready) {
            okFlag = false;
            errorCode = 'AI_UNCONFIGURED';
            return fail(reply, 'AI 助手暂未配置', 503, 'AI_UNCONFIGURED');
          }
          const db = getDb();
          const kw = `%${escapeLike(preGuard.clean.slice(0, 40))}%`;
          let matched = await db
            .select({ title: schema.articles.title, slug: schema.articles.slug, summary: schema.articles.summary, content: schema.articles.content })
            .from(schema.articles)
            .where(and(eq(schema.articles.status, 'published'), or(like(schema.articles.title, kw), like(schema.articles.summary, kw))))
            .orderBy(desc(schema.articles.published_at))
            .limit(4);
          if (!matched.length) {
            matched = await db
              .select({ title: schema.articles.title, slug: schema.articles.slug, summary: schema.articles.summary, content: schema.articles.content })
              .from(schema.articles)
              .where(eq(schema.articles.status, 'published'))
              .orderBy(desc(schema.articles.published_at))
              .limit(4);
          }
          const context = matched
            .map((a) => `《${a.title}》(/article/${a.slug})\n${String(a.summary || a.content || '').slice(0, 1200)}`)
            .join('\n\n---\n\n');
          const res = await chatOnce(cfg, [
            { role: 'system', content: `你是 Xalor 博客的公开阅读助手。仅依据以下本站公开文章回答问题，简洁准确、使用中文。\n\n${context || '暂无公开文章。'}` },
            { role: 'user', content: preGuard.clean },
          ], 30_000);
          usage = res.usage;
          await saveVisitorTurn(sessionToken, preGuard.clean, res.text).catch(() => {});
          return ok(reply, {
            answer: res.text,
            session_token: sessionToken,
            sources: matched.map((a) => ({ title: a.title, slug: a.slug, url: `/article/${a.slug}` })),
          });
        } catch {
          okFlag = false;
          errorCode = 'AI_FAILED';
          return fail(reply, '回答失败，请稍后再试', 502, 'AI_FAILED');
        } finally {
          inflightIps.delete(ipKey);
          void recordAiUsage({ kind: 'visitor', model, usage, durationMs: Date.now() - started, ok: okFlag, errorCode });
        }
      }

      // SSE Agent 流式模式
      reply.hijack();
      const raw = reply.raw;
      raw.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      const send = (obj: unknown) => {
        if (!raw.writableEnded) raw.write(`data: ${JSON.stringify(obj)}\n\n`);
      };
      const ac = new AbortController();
      raw.on('close', () => ac.abort());

      const started = Date.now();
      let result: Awaited<ReturnType<typeof runReaderAgent>> | null = null;
      try {
        send({ type: 'session', token: sessionToken });
        const db = getDb();
        let article: { title: string; slug: string; content: string } | null = null;
        if (slug) {
          const [row] = await db
            .select({ title: schema.articles.title, slug: schema.articles.slug, content: schema.articles.content })
            .from(schema.articles)
            .where(and(eq(schema.articles.slug, slug), eq(schema.articles.status, 'published')))
            .limit(1);
          if (row) article = { title: row.title, slug: row.slug, content: String(row.content || '') };
        }
        result = await runReaderAgent({
          question: preGuard.clean,
          history: body.history,
          article,
          settings,
          signal: ac.signal,
          onEvent: send,
        });
        if (result.ok && result.text.trim()) {
          await saveVisitorTurn(sessionToken, preGuard.clean, result.text).catch(() => {});
        }
      } catch {
        send({ type: 'error', code: 'AI_FAILED', message: '回答失败，请稍后再试', retryable: true });
      } finally {
        inflightIps.delete(ipKey);
        if (!raw.writableEnded) raw.end();
        void recordAiUsage({
          kind: 'visitor',
          model: result?.model || '',
          usage: result?.usage || { prompt: 0, completion: 0, total: 0 },
          tools: result?.toolsMap,
          durationMs: Date.now() - started,
          ok: Boolean(result?.ok),
          errorCode: result?.ok ? '' : result?.aborted ? 'ABORTED' : 'AI_FAILED',
        });
      }
    },
  );
};
