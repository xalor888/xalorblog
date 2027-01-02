import type { FastifyPluginAsync } from 'fastify';
import { count, desc, eq, inArray, sql } from 'drizzle-orm';
import { noteCreateSchema, noteUpdateSchema } from '@xalor/shared';
import { getDb, schema } from '../../db/client.js';
import { parseNullableDateTime } from '../../services/datetime.js';
import { buildExcerpt, parseImages, serializeImages } from '../../services/notes.js';
import { fail, notFound, ok } from '../../services/response.js';
import { cleanLine, cleanMarkdown, cleanText } from '../../services/sanitize.js';
import { invalidateHomeSummaryCache } from '../home.js';

export const adminNoteRoutes: FastifyPluginAsync = async (app) => {
  app.get<{ Querystring: { page?: string; pageSize?: string; status?: string } }>(
    '/notes/admin/list',
    async (req, reply) => {
      const db = getDb();
      const page = Math.max(1, Number(req.query.page) || 1);
      const pageSize = Math.min(50, Math.max(1, Number(req.query.pageSize) || 15));
      const whereClause =
        req.query.status === 'draft' || req.query.status === 'published'
          ? eq(schema.notes.status, req.query.status)
          : undefined;
      const [{ cnt }] = await db.select({ cnt: count() }).from(schema.notes).where(whereClause);
      const total = Number(cnt || 0);
      const rows = await db
        .select()
        .from(schema.notes)
        .where(whereClause)
        .orderBy(desc(schema.notes.is_pinned), desc(schema.notes.published_at), desc(schema.notes.id))
        .limit(pageSize)
        .offset((page - 1) * pageSize);
      const list = rows.map((r) => ({ ...r, images: parseImages(r.images), is_pinned: Boolean(r.is_pinned) }));
      return ok(reply, {
        items: list,
        total,
        list,
        pagination: { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) },
      });
    },
  );

  app.get<{ Params: { id: string } }>('/notes/admin/:id', async (req, reply) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return fail(reply, '参数不合法');
    const [row] = await getDb().select().from(schema.notes).where(eq(schema.notes.id, id)).limit(1);
    if (!row) return notFound(reply, '手记不存在');
    return ok(reply, { ...row, images: parseImages(row.images), is_pinned: Boolean(row.is_pinned) });
  });

  app.post('/notes', async (req, reply) => {
    const parsed = noteCreateSchema.safeParse(req.body);
    if (!parsed.success) return fail(reply, parsed.error.issues[0]?.message || '参数错误');
    const d = parsed.data;
    const content = cleanMarkdown(d.content, 50_000);
    const pub = d.published_at !== undefined ? parseNullableDateTime(d.published_at) : { valid: true, value: null };
    if (!pub.valid) return fail(reply, '发布时间格式非法');
    const publishedAt = pub.value ? new Date(pub.value.replace(' ', 'T')) : d.status === 'published' ? new Date() : null;
    const [ins] = await getDb().insert(schema.notes).values({
      content,
      images: serializeImages(d.images),
      excerpt: cleanText(d.excerpt || '', 500) || buildExcerpt(content),
      mood: cleanLine(d.mood || '', 40),
      location: cleanLine(d.location || '', 80),
      is_pinned: Boolean(d.is_pinned),
      status: d.status,
      published_at: publishedAt,
    });
    invalidateHomeSummaryCache();
    return ok(reply, { id: Number(ins.insertId) }, '已发布', 201);
  });

  app.put<{ Params: { id: string } }>('/notes/:id', async (req, reply) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return fail(reply, '参数不合法');
    const db = getDb();
    const [existing] = await db.select().from(schema.notes).where(eq(schema.notes.id, id)).limit(1);
    if (!existing) return notFound(reply, '手记不存在');
    const parsed = noteUpdateSchema.safeParse(req.body);
    if (!parsed.success) return fail(reply, parsed.error.issues[0]?.message || '参数错误');
    const d = parsed.data;
    const patch: Record<string, unknown> = {};
    if (d.content !== undefined) {
      patch.content = cleanMarkdown(d.content, 50_000);
      if (d.excerpt === undefined) patch.excerpt = buildExcerpt(patch.content);
    }
    if (d.images !== undefined) patch.images = serializeImages(d.images);
    if (d.excerpt !== undefined) patch.excerpt = cleanText(d.excerpt, 500);
    if (d.mood !== undefined) patch.mood = cleanLine(d.mood, 40);
    if (d.location !== undefined) patch.location = cleanLine(d.location, 80);
    if (d.is_pinned !== undefined) patch.is_pinned = Boolean(d.is_pinned);
    if (d.status !== undefined) patch.status = d.status;
    if (d.published_at !== undefined) {
      const p = parseNullableDateTime(d.published_at);
      if (!p.valid) return fail(reply, '发布时间格式非法');
      patch.published_at = p.value ? new Date(p.value.replace(' ', 'T')) : null;
    } else if (d.status === 'published' && !existing.published_at) {
      patch.published_at = new Date();
    }
    if (Object.keys(patch).length) await db.update(schema.notes).set(patch).where(eq(schema.notes.id, id));
    invalidateHomeSummaryCache();
    return ok(reply, { id }, '已保存');
  });

  app.delete<{ Params: { id: string } }>('/notes/:id', async (req, reply) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return fail(reply, '参数不合法');
    await getDb().delete(schema.notes).where(eq(schema.notes.id, id));
    invalidateHomeSummaryCache();
    return ok(reply, null, '已删除');
  });

  app.post<{ Body: { ids?: number[] } }>('/notes/batch-delete', async (req, reply) => {
    const ids = (Array.isArray(req.body?.ids) ? req.body.ids : [])
      .map(Number)
      .filter((n) => Number.isInteger(n) && n > 0)
      .slice(0, 200);
    if (!ids.length) return fail(reply, '未选择手记');
    await getDb().delete(schema.notes).where(inArray(schema.notes.id, ids));
    invalidateHomeSummaryCache();
    return ok(reply, { deleted: ids.length, affected: ids.length });
  });

  app.post<{ Body: { ids?: number[]; action?: string } }>('/notes/batch-update', async (req, reply) => {
    const ids = (Array.isArray(req.body?.ids) ? req.body.ids : [])
      .map(Number)
      .filter((n) => Number.isInteger(n) && n > 0)
      .slice(0, 200);
    const action = String(req.body?.action || '').trim().toLowerCase();
    if (!ids.length) return fail(reply, '未选择手记');
    let patch: Record<string, unknown> | null = null;
    if (action === 'publish' || action === 'published') {
      patch = { status: 'published', published_at: sql`COALESCE(${schema.notes.published_at}, NOW())` };
    } else if (action === 'draft' || action === 'unpublish') {
      patch = { status: 'draft' };
    } else if (action === 'pin' || action === 'top') {
      patch = { is_pinned: true };
    } else if (action === 'unpin' || action === 'untop') {
      patch = { is_pinned: false };
    }
    if (!patch) return fail(reply, '不支持的批量操作');
    const [res] = await getDb().update(schema.notes).set(patch).where(inArray(schema.notes.id, ids));
    const affected = Number((res as { affectedRows?: number })?.affectedRows ?? ids.length);
    invalidateHomeSummaryCache();
    return ok(reply, { updated: affected, affected });
  });
};
