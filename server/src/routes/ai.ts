import crypto from 'node:crypto';
import type { FastifyPluginAsync } from 'fastify';
import { and, asc, desc, eq, gt } from 'drizzle-orm';
import { getDb, schema } from '../db/client.js';
import { env } from '../env.js';
import { recordAiUsage, resolveAiConfig, streamChat } from '../services/aiService.js';
import { fail, ok, retryAfter } from '../services/response.js';
import { getAllSettings } from '../services/settings.js';

const inflightIps = new Set<string>();

function validVisitorToken(token: string): boolean {
  return /^[A-Za-z0-9_-]{16,80}$/.test(token);
}

function visitorHash(token: string): string {
  return crypto.createHmac('sha256', env.jwt.secret).update(`visitor:${token}`).digest('hex');
}

export const aiPublicRoutes: FastifyPluginAsync = async (app) => {
  app.get('/status', async (_req, reply) => {
    try {
      const settings = await getAllSettings();
      return ok(reply, { ready: resolveAiConfig(settings).ready });
    } catch {
      return ok(reply, { ready: false });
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
    async (req, reply) => {
      const token = String(req.body?.token || '');
      if (!validVisitorToken(token)) return fail(reply, '访客令牌不合法');
      const question = String(req.body?.question || '').trim().slice(0, 500);
      const answer = String(req.body?.answer || '').trim().slice(0, 8000);
      if (!question || !answer) return fail(reply, '问答内容不完整');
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
      return ok(reply, { id: row.id, message_count: merged.length }, '已保存');
    },
  );

  app.post<{ Body: { slug?: string; question?: string; history?: Array<{ role: string; content: string }> } }>(
    '/ask',
    { config: { rateLimit: { max: 20, timeWindow: '1 hour' } } },
    async (req, reply) => {
      if (inflightIps.has(req.ip)) {
        retryAfter(reply, 5);
        return fail(reply, '上一个问题还没答完，请稍等', 429);
      }
      inflightIps.add(req.ip);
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
      let usage = { prompt: 0, completion: 0, total: 0 };
      let okFlag = true;
      let model = '';
      try {
        const slug = String(req.body?.slug || '').trim().slice(0, 220);
        const question = String(req.body?.question || '').trim().slice(0, 500);
        if (!slug || !question) {
          send({ type: 'error', code: 'BAD_INPUT', message: '请填写问题' });
          return;
        }
        const [article] = await getDb()
          .select({ title: schema.articles.title, content: schema.articles.content })
          .from(schema.articles)
          .where(and(eq(schema.articles.slug, slug), eq(schema.articles.status, 'published')))
          .limit(1);
        if (!article) {
          send({ type: 'error', code: 'ARTICLE_NOT_FOUND', message: '文章不存在' });
          return;
        }
        const settings = await getAllSettings();
        const cfg = resolveAiConfig(settings);
        model = cfg.model;
        if (!cfg.ready) {
          send({ type: 'error', code: 'AI_UNCONFIGURED', message: '阅读助手暂未配置' });
          return;
        }
        const history = Array.isArray(req.body?.history)
          ? req.body.history
              .filter((m) => (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
              .slice(-8)
              .map((m) => ({ role: m.role, content: m.content.slice(0, 1000) }))
          : [];
        const messages = [
          {
            role: 'system',
            content: `你是博客文章阅读助手。只依据以下文章回答读者问题，简洁准确、使用中文。\n\n《${article.title}》\n${String(article.content || '').slice(0, 6000)}`,
          },
          ...history,
          { role: 'user', content: question },
        ];
        await streamChat(cfg, messages, {
          signal: ac.signal,
          onChunk: (text) => send({ type: 'text', delta: text }),
          onUsage: (u) => {
            usage = u;
            send({ type: 'usage', usage: u });
          },
        });
        send({ type: 'done' });
      } catch {
        okFlag = false;
        send({ type: 'error', code: 'AI_FAILED', message: '回答失败，请稍后再试' });
      } finally {
        inflightIps.delete(req.ip);
        if (!raw.writableEnded) raw.end();
        void recordAiUsage({
          kind: 'visitor',
          model,
          usage,
          durationMs: Date.now() - started,
          ok: okFlag,
          errorCode: okFlag ? '' : 'AI_FAILED',
        });
      }
    },
  );
};
