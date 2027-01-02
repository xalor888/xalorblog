import type { FastifyPluginAsync } from 'fastify';
import { and, count, desc, eq, inArray, like, or, sql } from 'drizzle-orm';
import { articleCreateSchema, articleUpdateSchema, escapeLike, safeCover, slugify } from '@xalor/shared';
import { getDb, schema } from '../../db/client.js';
import { parseNullableDateTime, localDateTimeStr } from '../../services/datetime.js';
import { fail, notFound, ok } from '../../services/response.js';
import { cleanLine, cleanMarkdown, cleanText } from '../../services/sanitize.js';
import { invalidateHomeSummaryCache } from '../home.js';
import { invalidateStatsCaches } from '../stats.js';

function parseId(raw: string): number {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 && n <= 4_294_967_295 ? n : 0;
}

async function uniqueSlug(base: string, excludeId?: number): Promise<string> {
  const db = getDb();
  let candidate = slugify(base, 'post');
  for (let i = 0; i < 40; i++) {
    const rows = await db
      .select({ id: schema.articles.id })
      .from(schema.articles)
      .where(
        excludeId
          ? and(eq(schema.articles.slug, candidate), sql`${schema.articles.id} != ${excludeId}`)
          : eq(schema.articles.slug, candidate),
      )
      .limit(1);
    if (!rows.length) return candidate;
    candidate = `${slugify(base, 'post')}-${i + 2}`;
  }
  return `${slugify(base, 'post')}-${Date.now().toString(36)}`;
}

async function syncTags(articleId: number, rawTags: Array<string | number>): Promise<void> {
  const db = getDb();
  await db.delete(schema.articleTags).where(eq(schema.articleTags.article_id, articleId));
  const ids = new Set<number>();
  const names = new Set<string>();
  for (const item of rawTags.slice(0, 20)) {
    if (typeof item === 'number' && Number.isInteger(item) && item > 0) {
      ids.add(item);
    } else if (typeof item === 'string') {
      const trimmed = item.trim();
      if (/^\d+$/.test(trimmed)) {
        const n = Number(trimmed);
        if (n > 0) ids.add(n);
      } else {
        const cleaned = cleanLine(trimmed, 50);
        if (cleaned) names.add(cleaned);
      }
    }
  }
  for (const tagId of ids) {
    const [exists] = await db.select({ id: schema.tags.id }).from(schema.tags).where(eq(schema.tags.id, tagId)).limit(1);
    if (exists) {
      await db.insert(schema.articleTags).ignore().values({ article_id: articleId, tag_id: exists.id });
    }
  }
  for (const name of names) {
    const [existing] = await db.select({ id: schema.tags.id }).from(schema.tags).where(eq(schema.tags.name, name)).limit(1);
    let tagId = existing?.id;
    if (!tagId) {
      const [ins] = await db.insert(schema.tags).values({ name, slug: slugify(name, 'tag') });
      tagId = Number(ins.insertId);
    }
    await db.insert(schema.articleTags).ignore().values({ article_id: articleId, tag_id: tagId });
  }
}

export const adminArticleRoutes: FastifyPluginAsync = async (app) => {
  app.get<{
    Querystring: {
      page?: string;
      pageSize?: string;
      keyword?: string;
      status?: string;
      category?: string;
      category_id?: string;
    };
  }>(
    '/articles/admin/list',
    async (req, reply) => {
      const db = getDb();
      const page = Math.max(1, Number(req.query.page) || 1);
      const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize) || 15));
      const conditions = [];
      if (req.query.status === 'draft' || req.query.status === 'published') {
        conditions.push(eq(schema.articles.status, req.query.status));
      }
      const catParam = String(req.query.category_id ?? req.query.category ?? '').trim();
      if (catParam === '0' || catParam === 'uncategorized') {
        conditions.push(sql`${schema.articles.category_id} IS NULL`);
      } else if (catParam && /^\d+$/.test(catParam) && Number(catParam) > 0) {
        conditions.push(eq(schema.articles.category_id, Number(catParam)));
      } else if (catParam) {
        conditions.push(eq(schema.categories.slug, catParam));
      }
      if (req.query.keyword?.trim()) {
        const kw = `%${escapeLike(req.query.keyword.trim().slice(0, 50))}%`;
        conditions.push(or(like(schema.articles.title, kw), like(schema.articles.slug, kw)));
      }
      const whereClause = conditions.length ? and(...conditions) : undefined;
      const [{ cnt }] = await db
        .select({ cnt: count() })
        .from(schema.articles)
        .leftJoin(schema.categories, eq(schema.articles.category_id, schema.categories.id))
        .where(whereClause);
      const total = Number(cnt || 0);
      const rows = await db
        .select({
          id: schema.articles.id,
          title: schema.articles.title,
          slug: schema.articles.slug,
          summary: schema.articles.summary,
          cover: schema.articles.cover,
          category_id: schema.articles.category_id,
          category_name: schema.categories.name,
          status: schema.articles.status,
          is_top: schema.articles.is_top,
          views: schema.articles.views,
          likes: schema.articles.likes,
          published_at: schema.articles.published_at,
          updated_at: schema.articles.updated_at,
        })
        .from(schema.articles)
        .leftJoin(schema.categories, eq(schema.articles.category_id, schema.categories.id))
        .where(whereClause)
        .orderBy(desc(schema.articles.is_top), desc(schema.articles.updated_at), desc(schema.articles.id))
        .limit(pageSize)
        .offset((page - 1) * pageSize);

      const list = rows.map((r) => ({ ...r, is_top: Boolean(r.is_top) }));
      return ok(reply, {
        items: list,
        total,
        list,
        pagination: { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) },
      });
    },
  );

  app.get<{ Params: { id: string } }>('/articles/admin/:id', async (req, reply) => {
    const id = parseId(req.params.id);
    if (!id) return fail(reply, '参数不合法');
    const db = getDb();
    const [row] = await db.select().from(schema.articles).where(eq(schema.articles.id, id)).limit(1);
    if (!row) return notFound(reply, '文章不存在');
    const tagsRows = await db
      .select({ id: schema.tags.id, name: schema.tags.name, slug: schema.tags.slug })
      .from(schema.articleTags)
      .innerJoin(schema.tags, eq(schema.articleTags.tag_id, schema.tags.id))
      .where(eq(schema.articleTags.article_id, id));
    return ok(reply, {
      ...row,
      is_top: Boolean(row.is_top),
      allow_comment: Boolean(row.allow_comment),
      allow_copy: Boolean(row.allow_copy),
      tags: tagsRows,
    });
  });

  app.post('/articles', async (req, reply) => {
    const parsed = articleCreateSchema.safeParse(req.body);
    if (!parsed.success) return fail(reply, parsed.error.issues[0]?.message || '参数错误');
    const d = parsed.data;
    const title = cleanLine(d.title, 200);
    const content = cleanMarkdown(d.content);
    const summary = cleanText(d.summary || '', 500);
    const slug = await uniqueSlug(d.slug || title);
    const cover = d.cover ? safeCover(d.cover) : '';
    const pub = d.published_at !== undefined ? parseNullableDateTime(d.published_at) : { valid: true, value: null };
    if (!pub.valid) return fail(reply, '发布时间格式非法');
    const publishedAt = pub.value ? new Date(pub.value.replace(' ', 'T')) : d.status === 'published' ? new Date() : null;

    const db = getDb();
    const [ins] = await db.insert(schema.articles).values({
      title,
      slug,
      summary,
      content,
      cover,
      category_id: d.category_id ?? null,
      status: d.status,
      is_top: Boolean(d.is_top),
      allow_comment: d.allow_comment !== false,
      allow_copy: d.allow_copy !== false,
      published_at: publishedAt,
    });
    const id = Number(ins.insertId);
    if (d.tags) await syncTags(id, d.tags);
    invalidateHomeSummaryCache();
    invalidateStatsCaches();
    return ok(reply, { id, slug, published_at: publishedAt ? localDateTimeStr(publishedAt) : null }, '创建成功', 201);
  });

  app.post<{ Params: { id: string } }>('/articles/:id/duplicate', async (req, reply) => {
    const id = parseId(req.params.id);
    if (!id) return fail(reply, '参数不合法');
    const db = getDb();
    const [row] = await db.select().from(schema.articles).where(eq(schema.articles.id, id)).limit(1);
    if (!row) return notFound(reply, '文章不存在');
    const tagRows = await db
      .select({ tag_id: schema.articleTags.tag_id })
      .from(schema.articleTags)
      .where(eq(schema.articleTags.article_id, id));
    const slug = await uniqueSlug(`${row.slug}-copy`);
    const [ins] = await db.insert(schema.articles).values({
      title: cleanLine(`${row.title} (副本)`, 200),
      slug,
      summary: row.summary || '',
      content: row.content,
      cover: row.cover || '',
      category_id: row.category_id,
      status: 'draft',
      is_top: false,
      allow_comment: row.allow_comment ?? true,
      allow_copy: row.allow_copy ?? true,
      published_at: null,
      views: 0,
      likes: 0,
    });
    const newId = Number(ins.insertId);
    for (const t of tagRows) {
      await db.insert(schema.articleTags).ignore().values({ article_id: newId, tag_id: t.tag_id });
    }
    invalidateHomeSummaryCache();
    invalidateStatsCaches();
    return ok(reply, { id: newId, slug }, '已复制为草稿', 201);
  });

  app.put<{ Params: { id: string } }>('/articles/:id', async (req, reply) => {
    const id = parseId(req.params.id);
    if (!id) return fail(reply, '参数不合法');
    const db = getDb();
    const [current] = await db.select().from(schema.articles).where(eq(schema.articles.id, id)).limit(1);
    if (!current) return notFound(reply, '文章不存在');

    const body = (req.body || {}) as Record<string, unknown>;
    const parsed = articleUpdateSchema.safeParse(body);
    if (!parsed.success) return fail(reply, parsed.error.issues[0]?.message || '参数错误');
    const d = parsed.data;
    const patch: Record<string, unknown> = {};

    if (d.title !== undefined) patch.title = cleanLine(d.title, 200);
    if (d.content !== undefined) patch.content = cleanMarkdown(d.content);
    if (d.summary !== undefined) patch.summary = cleanText(d.summary, 500);
    if (d.cover !== undefined) patch.cover = d.cover ? safeCover(d.cover) : '';
    if (Object.prototype.hasOwnProperty.call(body, 'category_id')) patch.category_id = d.category_id ?? null;
    if (d.status !== undefined) patch.status = d.status;
    if (d.is_top !== undefined) patch.is_top = Boolean(d.is_top);
    if (d.allow_comment !== undefined) patch.allow_comment = Boolean(d.allow_comment);
    if (d.allow_copy !== undefined) patch.allow_copy = Boolean(d.allow_copy);

    if (Object.prototype.hasOwnProperty.call(body, 'slug')) {
      const nextSlugBase = d.slug ? d.slug : String(patch.title || current.title);
      patch.slug = await uniqueSlug(nextSlugBase, id);
    }
    if (Object.prototype.hasOwnProperty.call(body, 'published_at')) {
      const p = parseNullableDateTime(body.published_at);
      if (!p.valid) return fail(reply, '发布时间格式非法');
      patch.published_at = p.value ? new Date(p.value.replace(' ', 'T')) : null;
    } else if (d.status === 'published' && !current.published_at) {
      patch.published_at = new Date();
    }

    if (Object.keys(patch).length) {
      await db.update(schema.articles).set(patch).where(eq(schema.articles.id, id));
    }
    if (d.tags !== undefined) await syncTags(id, d.tags);
    invalidateHomeSummaryCache();
    invalidateStatsCaches();
    return ok(reply, { id, slug: patch.slug ?? current.slug }, '已保存');
  });

  app.delete<{ Params: { id: string } }>('/articles/:id', async (req, reply) => {
    const id = parseId(req.params.id);
    if (!id) return fail(reply, '参数不合法');
    await getDb().delete(schema.articles).where(eq(schema.articles.id, id));
    invalidateHomeSummaryCache();
    invalidateStatsCaches();
    return ok(reply, null, '已删除');
  });

  app.post<{ Body: { ids?: number[] } }>('/articles/batch-delete', async (req, reply) => {
    const ids = (Array.isArray(req.body?.ids) ? req.body.ids : [])
      .map(Number)
      .filter((n) => Number.isInteger(n) && n > 0)
      .slice(0, 200);
    if (!ids.length) return fail(reply, '未选择文章');
    await getDb().delete(schema.articles).where(inArray(schema.articles.id, ids));
    invalidateHomeSummaryCache();
    invalidateStatsCaches();
    return ok(reply, { deleted: ids.length, affected: ids.length });
  });

  app.post<{ Body: { ids?: number[]; action?: string; category_id?: number | null } }>(
    '/articles/batch-update',
    async (req, reply) => {
      const ids = (Array.isArray(req.body?.ids) ? req.body.ids : [])
        .map(Number)
        .filter((n) => Number.isInteger(n) && n > 0)
        .slice(0, 200);
      const action = String(req.body?.action || '').trim().toLowerCase();
      if (!ids.length) return fail(reply, '未选择文章');
      const db = getDb();
      let patch: Record<string, unknown> | null = null;
      if (action === 'publish' || action === 'published') {
        patch = { status: 'published', published_at: sql`COALESCE(${schema.articles.published_at}, NOW())` };
      } else if (action === 'draft' || action === 'unpublish') {
        patch = { status: 'draft' };
      } else if (action === 'top' || action === 'pin') {
        patch = { is_top: true };
      } else if (action === 'untop' || action === 'unpin') {
        patch = { is_top: false };
      } else if (action === 'allow_comment') {
        patch = { allow_comment: true };
      } else if (action === 'disallow_comment') {
        patch = { allow_comment: false };
      } else if (action === 'category' || action === 'set-category') {
        const rawCat = req.body?.category_id;
        if (rawCat === null || rawCat === 0) {
          patch = { category_id: null };
        } else {
          const cid = Number(rawCat);
          if (!Number.isInteger(cid) || cid <= 0) return fail(reply, '分类 ID 不合法');
          patch = { category_id: cid };
        }
      }
      if (!patch) return fail(reply, '不支持的批量操作');
      const [res] = await db.update(schema.articles).set(patch).where(inArray(schema.articles.id, ids));
      const affected = Number((res as { affectedRows?: number })?.affectedRows ?? ids.length);
      invalidateHomeSummaryCache();
      invalidateStatsCaches();
      return ok(reply, { updated: affected, affected });
    },
  );

  app.post<{ Body: { items?: Array<Record<string, unknown>>; articles?: Array<Record<string, unknown>> } }>(
    '/articles/admin/import',
    async (req, reply) => {
      const list = Array.isArray(req.body?.items)
        ? req.body.items
        : Array.isArray(req.body?.articles)
          ? req.body.articles
          : [];
      const db = getDb();
      let imported = 0;
      for (const raw of list.slice(0, 100)) {
        const title = cleanLine(raw.title, 200);
        // 强制清洗导入正文，封堵存储型 XSS 入口
        const content = cleanMarkdown(raw.content);
        if (!title || !content) continue;
        const slug = await uniqueSlug(String(raw.slug || title));
        await db.insert(schema.articles).values({
          title,
          slug,
          summary: cleanText(raw.summary || '', 500),
          content,
          cover: safeCover(String(raw.cover || '')),
          status: raw.status === 'published' ? 'published' : 'draft',
          published_at: raw.status === 'published' ? new Date() : null,
        });
        imported++;
      }
      invalidateHomeSummaryCache();
      invalidateStatsCaches();
      return ok(reply, { imported });
    },
  );

  // 服务端草稿（按 user_id + article_id 隔离）
  app.get<{ Params: { articleId: string } }>('/drafts/:articleId', async (req, reply) => {
    const articleId = Math.min(4_294_967_295, Math.max(0, Math.floor(Number(req.params.articleId) || 0)));
    const [row] = await getDb()
      .select()
      .from(schema.articleDrafts)
      .where(and(eq(schema.articleDrafts.user_id, req.authUser!.id), eq(schema.articleDrafts.article_id, articleId)))
      .limit(1);
    return ok(reply, row || null);
  });

  app.put<{ Params: { articleId: string }; Body: Record<string, unknown> }>('/drafts/:articleId', async (req, reply) => {
    const articleId = Math.min(4_294_967_295, Math.max(0, Math.floor(Number(req.params.articleId) || 0)));
    const b = req.body || {};
    const db = getDb();
    const safeTags = Array.isArray(b.tags)
      ? b.tags.map((t) => cleanLine(String(t ?? ''), 50)).filter(Boolean).slice(0, 20)
      : [];
    const values = {
      user_id: req.authUser!.id,
      article_id: articleId,
      title: cleanLine(b.title || '', 200),
      content: String(b.content || '').slice(0, 100_000),
      slug: cleanLine(b.slug || '', 220),
      cover: safeCover(String(b.cover || '')),
      summary: cleanText(b.summary || '', 500),
      category_id: b.category_id && Number(b.category_id) > 0 ? Number(b.category_id) : null,
      tags: JSON.stringify(safeTags),
      published_at: String(b.published_at || '').slice(0, 32),
      rev: 1,
    };
    await db
      .insert(schema.articleDrafts)
      .values(values)
      .onDuplicateKeyUpdate({ set: { ...values, rev: sql`${schema.articleDrafts.rev} + 1` } });
    const [saved] = await db
      .select({ rev: schema.articleDrafts.rev })
      .from(schema.articleDrafts)
      .where(and(eq(schema.articleDrafts.user_id, req.authUser!.id), eq(schema.articleDrafts.article_id, articleId)))
      .limit(1);
    return ok(reply, { rev: Number(saved?.rev || 1) });
  });

  app.delete<{ Params: { articleId: string } }>('/drafts/:articleId', async (req, reply) => {
    const articleId = Math.min(4_294_967_295, Math.max(0, Math.floor(Number(req.params.articleId) || 0)));
    await getDb()
      .delete(schema.articleDrafts)
      .where(and(eq(schema.articleDrafts.user_id, req.authUser!.id), eq(schema.articleDrafts.article_id, articleId)));
    return ok(reply, null);
  });
};
