import crypto from 'node:crypto';
import type { FastifyPluginAsync } from 'fastify';
import { and, asc, desc, eq, gt, like, or } from 'drizzle-orm';
import { escapeLike } from '@xalor/shared';
import { getDb, schema } from '../db/client.js';
import { env } from '../env.js';
import { chatOnce, recordAiUsage, resolveAiConfig, streamChat } from '../services/aiService.js';
import { normalizeIpKey } from '../services/reputation.js';
import { fail, ok, retryAfter } from '../services/response.js';
import { getAllSettings } from '../services/settings.js';

const inflightIps = new Set<string>();

function validVisitorToken(token: string): boolean {
  return /^[A-Za-z0-9_-]{16,80}$/.test(token);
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
      history?: Array<{ role: string; content: string }>;
    };
  }>(
    '/ask',
    { config: { rateLimit: { max: 20, timeWindow: '1 hour' } } },
    async (req, reply) => {
      const body = req.body || {};
      const slug = String(body.slug || '').trim().slice(0, 220);
      const question = String(body.question || '').trim().slice(0, 500);

      const ipKey = normalizeIpKey(req.ip);
      // JSON 模式：匹配 web/src/api/index.ts `aiApi.ask(question, sessionToken)` 与 AskAiDialog.vue
      if (!slug) {
        if (!question) return fail(reply, '请输入问题', 400, 'BAD_INPUT');
        if (inflightIps.has(ipKey)) {
          retryAfter(reply, 5);
          return fail(reply, '上一个问题还没答完，请稍等', 429);
        }
        inflightIps.add(ipKey);
        const started = Date.now();
        let usage = { prompt: 0, completion: 0, total: 0 };
        let okFlag = true;
        let model = '';
        let errorCode = '';
        try {
          const settings = await getAllSettings();
          const cfg = resolveAiConfig(settings);
          model = cfg.model;
          if (!cfg.ready) {
            okFlag = false;
            errorCode = 'AI_UNCONFIGURED';
            return fail(reply, 'AI 助手暂未配置', 503, 'AI_UNCONFIGURED');
          }

          const db = getDb();
          const incomingToken = String(body.session_token || '').trim();
          const sessionToken = validVisitorToken(incomingToken)
            ? incomingToken
            : crypto.randomBytes(16).toString('base64url');

          // 检索相关公开文章（标题/摘要关键词匹配，不足则回退最新文章）
          const kw = `%${escapeLike(question.slice(0, 40))}%`;
          let matched = await db
            .select({
              title: schema.articles.title,
              slug: schema.articles.slug,
              summary: schema.articles.summary,
              content: schema.articles.content,
            })
            .from(schema.articles)
            .where(and(eq(schema.articles.status, 'published'), or(like(schema.articles.title, kw), like(schema.articles.summary, kw))))
            .orderBy(desc(schema.articles.published_at))
            .limit(4);
          if (!matched.length) {
            matched = await db
              .select({
                title: schema.articles.title,
                slug: schema.articles.slug,
                summary: schema.articles.summary,
                content: schema.articles.content,
              })
              .from(schema.articles)
              .where(eq(schema.articles.status, 'published'))
              .orderBy(desc(schema.articles.published_at))
              .limit(4);
          }

          let priorMsgs: Array<{ role: string; content: string }> = [];
          if (validVisitorToken(incomingToken)) {
            const [sess] = await db
              .select({ id: schema.aiSessions.id })
              .from(schema.aiSessions)
              .where(
                and(
                  eq(schema.aiSessions.kind, 'visitor'),
                  eq(schema.aiSessions.token_hash, visitorHash(incomingToken)),
                  gt(schema.aiSessions.expires_at, new Date()),
                ),
              )
              .limit(1);
            if (sess) {
              const rows = await db
                .select({ role: schema.aiMessages.role, content: schema.aiMessages.content })
                .from(schema.aiMessages)
                .where(eq(schema.aiMessages.session_id, sess.id))
                .orderBy(asc(schema.aiMessages.seq));
              priorMsgs = rows.slice(-8).map((m) => ({ role: m.role, content: String(m.content || '').slice(0, 1000) }));
            }
          }

          const context = matched
            .map((a) => `《${a.title}》(/article/${a.slug})\n${String(a.summary || a.content || '').slice(0, 1200)}`)
            .join('\n\n---\n\n');
          const messages = [
            {
              role: 'system',
              content: `你是 Xalor 博客的公开阅读助手。仅依据以下本站公开文章回答问题，简洁准确、使用中文。如果资料中没有相关内容，请坦诚说明。\n\n${context || '暂无公开文章。'}`,
            },
            ...priorMsgs,
            { role: 'user', content: question },
          ];
          const res = await chatOnce(cfg, messages, 30_000);
          usage = res.usage;
          await saveVisitorTurn(sessionToken, question, res.text).catch(() => {});
          return ok(reply, {
            answer: res.text,
            session_token: sessionToken,
            sources: matched.map((a) => ({ title: a.title, slug: a.slug })),
          });
        } catch {
          okFlag = false;
          errorCode = 'AI_FAILED';
          return fail(reply, '回答失败，请稍后再试', 502, 'AI_FAILED');
        } finally {
          inflightIps.delete(ipKey);
          void recordAiUsage({
            kind: 'visitor',
            model,
            usage,
            durationMs: Date.now() - started,
            ok: okFlag,
            errorCode,
          });
        }
      }

      // 文章内 SSE 流式问答模式（传 slug 时启用）
      if (inflightIps.has(ipKey)) {
        retryAfter(reply, 5);
        return fail(reply, '上一个问题还没答完，请稍等', 429);
      }
      inflightIps.add(ipKey);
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
        if (!question) {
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
        const history = Array.isArray(body.history)
          ? body.history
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
        inflightIps.delete(ipKey);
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
