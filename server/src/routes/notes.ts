import type { FastifyPluginAsync } from 'fastify';
import { and, count, desc, eq, sql } from 'drizzle-orm';
import { getDb, schema } from '../db/client.js';
import { encryptPayload } from '../services/crypto.js';
import { noteSummary, parseImages } from '../services/notes.js';
import { noteArticleRead } from '../services/pass.js';
import { report } from '../services/reputation.js';
import { fail, notFound, ok, retryAfter } from '../services/response.js';
import { logger } from '../logger.js';

const likeGuard = new Map<string, number>();
function canLike(ip: string, noteId: number): boolean {
  const key = `${ip}:${noteId}`;
  const now = Date.now();
  if ((likeGuard.get(key) || 0) > now) return false;
  likeGuard.set(key, now + 10_000);
  if (likeGuard.size > 5000) {
    for (const [k, exp] of likeGuard) if (exp < now) likeGuard.delete(k);
  }
  return true;
}

function parseId(raw: string): number {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 && n <= 4_294_967_295 ? n : 0;
}

export const noteRoutes: FastifyPluginAsync = async (app) => {
  app.get<{ Querystring: { page?: string; pageSize?: string } }>('/', async (req, reply) => {
    try {
      const db = getDb();
      const page = Math.min(10000, Math.max(1, Number(req.query.page) || 1));
      const pageSize = Math.min(20, Math.max(1, Number(req.query.pageSize) || 10));
      const [{ cnt }] = await db.select({ cnt: count() }).from(schema.notes).where(eq(schema.notes.status, 'published'));
      const total = Number(cnt || 0);

      const rows = await db
        .select({
          id: schema.notes.id,
          images: schema.notes.images,
          excerpt: schema.notes.excerpt,
          mood: schema.notes.mood,
          location: schema.notes.location,
          likes: schema.notes.likes,
          is_pinned: schema.notes.is_pinned,
          status: schema.notes.status,
          published_at: schema.notes.published_at,
          created_at: schema.notes.created_at,
          updated_at: schema.notes.updated_at,
          content: sql<string>`LEFT(${schema.notes.content}, 2000)`,
        })
        .from(schema.notes)
        .where(eq(schema.notes.status, 'published'))
        .orderBy(desc(schema.notes.is_pinned), desc(schema.notes.published_at), desc(schema.notes.id))
        .limit(pageSize)
        .offset((page - 1) * pageSize);

      const list = rows.map((r) => noteSummary(r, false));
      return ok(reply, {
        items: list,
        total,
        list,
        pagination: { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)), has_more: page * pageSize < total },
      });
    } catch (err) {
      logger.error({ err }, 'GET /notes failed');
      return fail(reply, '获取手记失败', 500);
    }
  });

  app.get<{ Params: { id: string } }>('/:id', async (req, reply) => {
    try {
      const id = parseId(req.params.id);
      if (!id) return fail(reply, '参数不合法');
      const [row] = await getDb()
        .select()
        .from(schema.notes)
        .where(and(eq(schema.notes.id, id), eq(schema.notes.status, 'published')))
        .limit(1);
      if (!row) return notFound(reply, '手记不存在');

      const pass = String(req.headers['x-pass'] || '');
      const contentKey = `note:${id}`;
      if (pass) {
        const scrape = noteArticleRead(req.ip, req.headers['x-fp'], contentKey);
        if (!scrape.ok) {
          report(req.ip, 'rate', `SCRAPE /notes/${id}`);
          retryAfter(reply, 60);
          return fail(reply, '阅读过于频繁，请稍后再试', 429);
        }
      }
      const encrypted = pass ? encryptPayload(row.content, pass, contentKey) : '';
      return ok(reply, {
        ...noteSummary(row, false),
        images: parseImages(row.images),
        content: encrypted,
        content_enc: Boolean(encrypted),
        content_key: contentKey,
      });
    } catch (err) {
      logger.error({ err }, 'GET /notes/:id failed');
      return fail(reply, '获取手记失败', 500);
    }
  });

  app.post<{ Params: { id: string } }>('/:id/like', async (req, reply) => {
    const id = parseId(req.params.id);
    if (!id) return fail(reply, '参数不合法');
    if (!canLike(req.ip, id)) {
      report(req.ip, 'rate', `LIKE-FLOOD /notes/${id}`);
      retryAfter(reply, 10);
      return fail(reply, '点赞太频繁了，请稍后再试', 429);
    }
    const db = getDb();
    const [row] = await db
      .select({ id: schema.notes.id })
      .from(schema.notes)
      .where(and(eq(schema.notes.id, id), eq(schema.notes.status, 'published')))
      .limit(1);
    if (!row) return notFound(reply, '手记不存在');
    await db
      .update(schema.notes)
      .set({ likes: sql`${schema.notes.likes} + 1` })
      .where(eq(schema.notes.id, id));
    const [updated] = await db.select({ likes: schema.notes.likes }).from(schema.notes).where(eq(schema.notes.id, id)).limit(1);
    return ok(reply, { likes: Number(updated?.likes || 0) });
  });
};
