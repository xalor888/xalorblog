import type { FastifyPluginAsync } from 'fastify';
import { and, count, desc, eq, inArray, sql } from 'drizzle-orm';
import { reviewStatusSchema, safeCover, safeUrl } from '@xalor/shared';
import { getDb, schema } from '../../db/client.js';
import { moderateContent } from '../../services/aiService.js';
import { fail, notFound, ok } from '../../services/response.js';
import { cleanLine, cleanText } from '../../services/sanitize.js';
import { getAllSettings } from '../../services/settings.js';
import { invalidateHomeSummaryCache } from '../home.js';

function parseId(raw: string): number {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 && n <= 4_294_967_295 ? n : 0;
}

export const adminCommunityRoutes: FastifyPluginAsync = async (app) => {
  // ---------- 评论（统一 approve-all 语义：跳过带 ai_reason 的可疑条目） ----------
  app.get<{ Querystring: { page?: string; pageSize?: string; status?: string } }>(
    '/comments/admin/list',
    async (req, reply) => {
      const db = getDb();
      const page = Math.max(1, Number(req.query.page) || 1);
      const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize) || 20));
      const status = req.query.status;
      const whereClause =
        status === 'pending' || status === 'approved' || status === 'rejected'
          ? eq(schema.comments.status, status)
          : undefined;
      const [{ cnt }] = await db.select({ cnt: count() }).from(schema.comments).where(whereClause);
      const total = Number(cnt || 0);
      const rows = await db
        .select({
          id: schema.comments.id,
          article_id: schema.comments.article_id,
          article_title: schema.articles.title,
          article_slug: schema.articles.slug,
          nickname: schema.comments.nickname,
          email: schema.comments.email,
          website: schema.comments.website,
          content: schema.comments.content,
          ip: schema.comments.ip,
          status: schema.comments.status,
          ai_reason: schema.comments.ai_reason,
          likes: schema.comments.likes,
          created_at: schema.comments.created_at,
        })
        .from(schema.comments)
        .leftJoin(schema.articles, eq(schema.comments.article_id, schema.articles.id))
        .where(whereClause)
        .orderBy(desc(schema.comments.created_at))
        .limit(pageSize)
        .offset((page - 1) * pageSize);
      return ok(reply, {
        items: rows,
        total,
        list: rows,
        pagination: { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) },
      });
    },
  );

  app.put<{ Params: { id: string } }>('/comments/:id/status', async (req, reply) => {
    const id = parseId(req.params.id);
    if (!id) return fail(reply, '参数不合法');
    const parsed = reviewStatusSchema.safeParse(req.body);
    if (!parsed.success) return fail(reply, '状态非法');
    await getDb().update(schema.comments).set({ status: parsed.data.status }).where(eq(schema.comments.id, id));
    return ok(reply, null, '已更新');
  });

  app.post('/comments/approve-all', async (_req, reply) => {
    // 统一语义：只放行没有 ai_reason 标记的待审评论，避免一键放行垃圾
    const [res] = await getDb()
      .update(schema.comments)
      .set({ status: 'approved' })
      .where(and(eq(schema.comments.status, 'pending'), sql`(${schema.comments.ai_reason} IS NULL OR ${schema.comments.ai_reason} = '')`));
    const affected = Number((res as { affectedRows?: number })?.affectedRows || 0);
    return ok(reply, { affected, updated: affected });
  });

  app.post<{ Params: { id: string } }>('/comments/:id/re-ai', async (req, reply) => {
    const id = parseId(req.params.id);
    if (!id) return fail(reply, '参数不合法');
    const db = getDb();
    const [row] = await db.select().from(schema.comments).where(eq(schema.comments.id, id)).limit(1);
    if (!row) return notFound(reply, '评论不存在');
    const settings = await getAllSettings();
    const verdict = await moderateContent(row.content, row.nickname, row.website || '', settings, { failClosed: true });
    await db
      .update(schema.comments)
      .set({ status: verdict.action, ai_reason: verdict.action === 'approved' ? '' : verdict.reason.slice(0, 120) })
      .where(eq(schema.comments.id, id));
    return ok(reply, verdict);
  });

  app.delete<{ Params: { id: string } }>('/comments/:id', async (req, reply) => {
    const id = parseId(req.params.id);
    if (!id) return fail(reply, '参数不合法');
    await getDb().delete(schema.comments).where(eq(schema.comments.id, id));
    return ok(reply, null, '已删除');
  });

  app.post<{ Body: { ids?: number[] } }>('/comments/batch-delete', async (req, reply) => {
    const ids = (Array.isArray(req.body?.ids) ? req.body.ids : [])
      .map(Number)
      .filter((n) => Number.isInteger(n) && n > 0)
      .slice(0, 200);
    if (!ids.length) return fail(reply, '未选择评论');
    const [res] = await getDb().delete(schema.comments).where(inArray(schema.comments.id, ids));
    const affected = Number((res as { affectedRows?: number })?.affectedRows ?? ids.length);
    return ok(reply, { deleted: affected, affected });
  });

  app.post<{ Body: { ids?: number[]; status?: string } }>('/comments/batch-status', async (req, reply) => {
    const ids = (Array.isArray(req.body?.ids) ? req.body.ids : [])
      .map(Number)
      .filter((n) => Number.isInteger(n) && n > 0)
      .slice(0, 200);
    const parsed = reviewStatusSchema.safeParse({ status: req.body?.status });
    if (!ids.length || !parsed.success) return fail(reply, '参数错误');
    const [res] = await getDb().update(schema.comments).set({ status: parsed.data.status }).where(inArray(schema.comments.id, ids));
    const affected = Number((res as { affectedRows?: number })?.affectedRows ?? ids.length);
    return ok(reply, { updated: affected, affected });
  });

  // ---------- 留言 ----------
  app.get<{ Querystring: { page?: string; pageSize?: string; status?: string } }>(
    '/messages/admin/list',
    async (req, reply) => {
      const db = getDb();
      const page = Math.max(1, Number(req.query.page) || 1);
      const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize) || 20));
      const status = req.query.status;
      const whereClause =
        status === 'pending' || status === 'approved' || status === 'rejected'
          ? eq(schema.messages.status, status)
          : undefined;
      const [{ cnt }] = await db.select({ cnt: count() }).from(schema.messages).where(whereClause);
      const total = Number(cnt || 0);
      const rows = await db
        .select()
        .from(schema.messages)
        .where(whereClause)
        .orderBy(desc(schema.messages.created_at))
        .limit(pageSize)
        .offset((page - 1) * pageSize);
      return ok(reply, {
        items: rows,
        total,
        list: rows,
        pagination: { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) },
      });
    },
  );

  app.put<{ Params: { id: string } }>('/messages/:id/status', async (req, reply) => {
    const id = parseId(req.params.id);
    if (!id) return fail(reply, '参数不合法');
    const parsed = reviewStatusSchema.safeParse(req.body);
    if (!parsed.success) return fail(reply, '状态非法');
    await getDb().update(schema.messages).set({ status: parsed.data.status }).where(eq(schema.messages.id, id));
    return ok(reply, null, '已更新');
  });

  app.put<{ Params: { id: string }; Body: { reply?: string } }>('/messages/:id/reply', async (req, reply) => {
    const id = parseId(req.params.id);
    if (!id) return fail(reply, '参数不合法');
    const text = cleanText(req.body?.reply || '', 2000);
    await getDb()
      .update(schema.messages)
      .set({ reply: text, replied_at: text ? new Date() : null })
      .where(eq(schema.messages.id, id));
    return ok(reply, null, '已回复');
  });

  app.post('/messages/approve-all', async (_req, reply) => {
    const [res] = await getDb()
      .update(schema.messages)
      .set({ status: 'approved' })
      .where(and(eq(schema.messages.status, 'pending'), sql`(${schema.messages.ai_reason} IS NULL OR ${schema.messages.ai_reason} = '')`));
    const affected = Number((res as { affectedRows?: number })?.affectedRows || 0);
    return ok(reply, { affected, updated: affected });
  });

  app.delete<{ Params: { id: string } }>('/messages/:id', async (req, reply) => {
    const id = parseId(req.params.id);
    if (!id) return fail(reply, '参数不合法');
    await getDb().delete(schema.messages).where(eq(schema.messages.id, id));
    return ok(reply, null, '已删除');
  });

  // ---------- 友链 ----------
  app.get<{ Querystring: { page?: string; pageSize?: string; status?: string } }>(
    '/links/admin/list',
    async (req, reply) => {
      const db = getDb();
      const s = req.query.status;
      const whereClause = s === 'pending' || s === 'approved' || s === 'rejected' ? eq(schema.links.status, s) : undefined;
      const page = Math.max(1, Number(req.query.page) || 1);
      const pageSize = Math.min(200, Math.max(1, Number(req.query.pageSize) || 100));
      const [{ cnt }] = await db.select({ cnt: count() }).from(schema.links).where(whereClause);
      const total = Number(cnt || 0);
      const rows = await db
        .select()
        .from(schema.links)
        .where(whereClause)
        .orderBy(desc(schema.links.sort), desc(schema.links.id))
        .limit(pageSize)
        .offset((page - 1) * pageSize);
      return ok(reply, {
        items: rows,
        total,
        list: rows,
        pagination: { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) },
      });
    },
  );

  app.put<{ Params: { id: string } }>('/links/:id/status', async (req, reply) => {
    const id = parseId(req.params.id);
    if (!id) return fail(reply, '参数不合法');
    const parsed = reviewStatusSchema.safeParse(req.body);
    if (!parsed.success) return fail(reply, '状态非法');
    await getDb().update(schema.links).set({ status: parsed.data.status }).where(eq(schema.links.id, id));
    invalidateHomeSummaryCache();
    return ok(reply, null, '已更新');
  });

  app.put<{ Params: { id: string }; Body: Record<string, unknown> }>('/links/:id', async (req, reply) => {
    const id = parseId(req.params.id);
    if (!id) return fail(reply, '参数不合法');
    const b = req.body || {};
    const patch: Record<string, unknown> = {};
    if (b.name !== undefined) patch.name = cleanLine(b.name, 80);
    if (b.url !== undefined) {
      const clean = safeUrl(b.url, 300);
      if (!clean) return fail(reply, '友链网址不合法', 400);
      patch.url = clean;
    }
    if (b.avatar !== undefined) patch.avatar = safeCover(b.avatar);
    if (b.description !== undefined) patch.description = cleanText(b.description, 200);
    if (b.sort !== undefined) patch.sort = Number(b.sort) || 0;
    if (Object.keys(patch).length) {
      await getDb().update(schema.links).set(patch).where(eq(schema.links.id, id));
      invalidateHomeSummaryCache();
    }
    return ok(reply, null, '已保存');
  });

  app.post('/links/approve-all', async (_req, reply) => {
    const [res] = await getDb().update(schema.links).set({ status: 'approved' }).where(eq(schema.links.status, 'pending'));
    invalidateHomeSummaryCache();
    const affected = Number((res as { affectedRows?: number })?.affectedRows || 0);
    return ok(reply, { affected, updated: affected });
  });

  app.delete<{ Params: { id: string } }>('/links/:id', async (req, reply) => {
    const id = parseId(req.params.id);
    if (!id) return fail(reply, '参数不合法');
    await getDb().delete(schema.links).where(eq(schema.links.id, id));
    invalidateHomeSummaryCache();
    return ok(reply, null, '已删除');
  });
};
