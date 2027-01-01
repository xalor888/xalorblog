import type { FastifyPluginAsync } from 'fastify';
import { and, count, desc, eq, inArray, like, or, sql } from 'drizzle-orm';
import { articleCreateSchema, articleUpdateSchema, escapeLike, safeCover, slugify } from '@xalor/shared';
import { getDb, schema } from '../../db/client.js';
import { parseNullableDateTime, localDateTimeStr } from '../../services/datetime.js';
import { fail, notFound, ok } from '../../services/response.js';
import { cleanLine, cleanMarkdown, cleanText } from '../../services/sanitize.js';
import { invalidateHomeSummaryCache } from '../home.js';
import { invalidateStatsCaches } from '../stats.js';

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

async function syncTags(articleId: number, tagNames: string[]): Promise<void> {
  const db = getDb();
  await db.delete(schema.articleTags).where(eq(schema.articleTags.article_id, articleId));
  const clean = [...new Set(tagNames.map((t) => cleanLine(t, 50)).filter(Boolean))].slice(0, 20);
  for (const name of clean) {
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
  app.get<{ Querystring: { page?: string; pageSize?: string; keyword?: string; status?: string; category?: string } }>(
    '/articles/admin/list',
    async (req, reply) => {
      const db = getDb();
      const page = Math.max(1, Number(req.query.page) || 1);
      const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize) || 15));
      const conditions = [];
      if (req.query.status === 'draft' || req.query.status === 'published') {
        conditions.push(eq(schema.articles.status, req.query.status));
      }
      if (req.query.category === '0') {
        conditions.push(sql`${schema.articles.category_id} IS NULL`);
      } else if (req.query.category && Number(req.query.category) > 0) {
        conditions.push(eq(schema.articles.category_id, Number(req.query.category)));
      }
      if (req.query.keyword?.trim()) {
        const kw = `%${escapeLike(req.query.keyword.trim().slice(0, 50))}%`;
        conditions.push(or(like(schema.articles.title, kw), like(schema.articles.slug, kw)));
      }
      const whereClause = conditions.length ? and(...conditions) : undefined;
      const [{ cnt }] = await db.select({ cnt: count() }).from(schema.articles).where(whereClause);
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

      return ok(reply, {
        list: rows.map((r) => ({ ...r, is_top: Boolean(r.is_top) })),
        pagination: { page, pageSize, total: Number(cnt || 0), totalPages: Math.max(1, Math.ceil(Number(cnt || 0) / pageSize)) },
      });
    },
  );

  app.get<{ Params: { id: string } }>('/articles/admin/:id', async (req, reply) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return fail(reply, '参数不合法');
    const db = getDb();
    const [row] = await db.select().from(schema.articles).where(eq(schema.articles.id, id)).limit(1);
    if (!row) return notFound(reply, '文章不存在');
    const tagsRows = await db
      .select({ name: schema.tags.name })
      .from(schema.articleTags)
      .innerJoin(schema.tags, eq(schema.articleTags.tag_id, schema.tags.id))
      .where(eq(schema.articleTags.article_id, id));
    return ok(reply, {
      ...row,
      is_top: Boolean(row.is_top),
      allow_comment: Boolean(row.allow_comment),
      allow_copy: Boolean(row.allow_copy),
      tags: tagsRows.map((t) => t.name),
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

  app.put<{ Params: { id: string } }>('/articles/:id', async (req, reply) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return fail(reply, '参数不合法');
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
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return fail(reply, '参数不合法');
    await getDb().delete(schema.articles).where(eq(schema.articles.id, id));
    invalidateHomeSummaryCache();
    invalidateStatsCaches();
    return ok(reply, null, '已删除');
  });

  app.post<{ Body: { ids?: number[] } }>('/articles/batch-delete', async (req, reply) => {
    const ids = (Array.isArray(req.body?.ids) ? req.body.ids : []).map(Number).filter((n) => Number.isInteger(n) && n > 0);
    if (!ids.length) return fail(reply, '未选择文章');
    await getDb().delete(schema.articles).where(inArray(schema.articles.id, ids));
    invalidateHomeSummaryCache();
    invalidateStatsCaches();
    return ok(reply, { deleted: ids.length });
  });

  app.post<{ Body: { articles?: Array<Record<string, unknown>> } }>('/articles/admin/import', async (req, reply) => {
    const list = Array.isArray(req.body?.articles) ? req.body.articles : [];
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
  });

  // 服务端草稿（按 user_id + article_id 隔离）
  app.get<{ Params: { articleId: string } }>('/drafts/:articleId', async (req, reply) => {
    const articleId = Math.max(0, Number(req.params.articleId) || 0);
    const [row] = await getDb()
      .select()
      .from(schema.articleDrafts)
      .where(and(eq(schema.articleDrafts.user_id, req.authUser!.id), eq(schema.articleDrafts.article_id, articleId)))
      .limit(1);
    return ok(reply, row || null);
  });

  app.put<{ Params: { articleId: string }; Body: Record<string, unknown> }>('/drafts/:articleId', async (req, reply) => {
    const articleId = Math.max(0, Number(req.params.articleId) || 0);
    const b = req.body || {};
    const db = getDb();
    const values = {
      user_id: req.authUser!.id,
      article_id: articleId,
      title: cleanLine(b.title || '', 200),
      content: String(b.content || '').slice(0, 100_000),
      slug: cleanLine(b.slug || '', 220),
      cover: safeCover(String(b.cover || '')),
      summary: cleanText(b.summary || '', 500),
      category_id: b.category_id ? Number(b.category_id) : null,
      tags: JSON.stringify(Array.isArray(b.tags) ? b.tags.slice(0, 20) : []),
      published_at: String(b.published_at || '').slice(0, 32),
      rev: Number(b.rev || 0) + 1,
    };
    await db
      .insert(schema.articleDrafts)
      .values(values)
      .onDuplicateKeyUpdate({ set: { ...values, rev: sql`${schema.articleDrafts.rev} + 1` } });
    return ok(reply, { rev: values.rev });
  });

  app.delete<{ Params: { articleId: string } }>('/drafts/:articleId', async (req, reply) => {
    const articleId = Math.max(0, Number(req.params.articleId) || 0);
    await getDb()
      .delete(schema.articleDrafts)
      .where(and(eq(schema.articleDrafts.user_id, req.authUser!.id), eq(schema.articleDrafts.article_id, articleId)));
    return ok(reply, null);
  });
};
