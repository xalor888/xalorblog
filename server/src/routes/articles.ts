import type { FastifyPluginAsync } from 'fastify';
import { and, count, desc, eq, inArray, like, lt, gt, or, sql } from 'drizzle-orm';
import { escapeLike } from '@xalor/shared';
import { getDb, schema } from '../db/client.js';
import { encryptPayload } from '../services/crypto.js';
import { noteArticleRead } from '../services/pass.js';
import { report } from '../services/reputation.js';
import { fail, notFound, ok, retryAfter } from '../services/response.js';
import { logger } from '../logger.js';

const likeGuard = new Map<string, number>();
function canLike(ip: string, articleId: number): boolean {
  const key = `${ip}:${articleId}`;
  const now = Date.now();
  if ((likeGuard.get(key) || 0) > now) return false;
  likeGuard.set(key, now + 10_000);
  if (likeGuard.size > 5000) {
    for (const [k, exp] of likeGuard) if (exp < now) likeGuard.delete(k);
  }
  return true;
}

async function getTagsMap(articleIds: number[]) {
  const map: Record<number, Array<{ id: number; name: string; slug: string }>> = {};
  if (!articleIds.length) return map;
  const rows = await getDb()
    .select({
      article_id: schema.articleTags.article_id,
      id: schema.tags.id,
      name: schema.tags.name,
      slug: schema.tags.slug,
    })
    .from(schema.articleTags)
    .innerJoin(schema.tags, eq(schema.articleTags.tag_id, schema.tags.id))
    .where(inArray(schema.articleTags.article_id, articleIds));
  for (const r of rows) {
    (map[r.article_id] ||= []).push({ id: r.id, name: r.name, slug: r.slug });
  }
  return map;
}

export const articleRoutes: FastifyPluginAsync = async (app) => {
  app.get<{
    Querystring: { page?: string; pageSize?: string; category?: string; tag?: string; keyword?: string; sort?: string };
  }>('/', async (req, reply) => {
    try {
      const db = getDb();
      const page = Math.min(10000, Math.max(1, Number(req.query.page) || 1));
      const pageSize = Math.min(50, Math.max(1, Number(req.query.pageSize) || 10));
      const category = String(req.query.category || '').trim();
      const tag = String(req.query.tag || '').trim();
      const keyword = String(req.query.keyword || '').trim().slice(0, 50);
      const sort = String(req.query.sort || 'latest');

      const conditions = [eq(schema.articles.status, 'published')];

      if (category === '0' || category === 'uncategorized') {
        conditions.push(sql`${schema.articles.category_id} IS NULL`);
      } else if (category) {
        conditions.push(eq(schema.categories.slug, category));
      }

      if (tag) {
        const sub = db
          .select({ aid: schema.articleTags.article_id })
          .from(schema.articleTags)
          .innerJoin(schema.tags, eq(schema.articleTags.tag_id, schema.tags.id))
          .where(eq(schema.tags.slug, tag));
        conditions.push(inArray(schema.articles.id, sub));
      }

      if (keyword) {
        const kw = `%${escapeLike(keyword)}%`;
        const kwCond = or(like(schema.articles.title, kw), like(schema.articles.summary, kw));
        if (kwCond) conditions.push(kwCond);
      }

      const whereClause = and(...conditions);

      const [{ cnt }] = await db
        .select({ cnt: count() })
        .from(schema.articles)
        .leftJoin(schema.categories, eq(schema.articles.category_id, schema.categories.id))
        .where(whereClause);
      const total = Number(cnt || 0);

      const commentCountSub = db
        .select({
          article_id: schema.comments.article_id,
          cnt: count().as('ccnt'),
        })
        .from(schema.comments)
        .where(eq(schema.comments.status, 'approved'))
        .groupBy(schema.comments.article_id)
        .as('cc');

      const rows = await db
        .select({
          id: schema.articles.id,
          title: schema.articles.title,
          slug: schema.articles.slug,
          summary: schema.articles.summary,
          cover: schema.articles.cover,
          category_id: schema.articles.category_id,
          category_name: schema.categories.name,
          category_slug: schema.categories.slug,
          category_color: schema.categories.color,
          is_top: schema.articles.is_top,
          views: schema.articles.views,
          likes: schema.articles.likes,
          allow_comment: schema.articles.allow_comment,
          allow_copy: schema.articles.allow_copy,
          published_at: schema.articles.published_at,
          created_at: schema.articles.created_at,
          updated_at: schema.articles.updated_at,
          comment_count: sql<number>`COALESCE(${commentCountSub.cnt}, 0)`,
        })
        .from(schema.articles)
        .leftJoin(schema.categories, eq(schema.articles.category_id, schema.categories.id))
        .leftJoin(commentCountSub, eq(schema.articles.id, commentCountSub.article_id))
        .where(whereClause)
        .orderBy(
          ...(sort === 'hot'
            ? [desc(schema.articles.views), desc(schema.articles.published_at)]
            : sort === 'commented'
              ? [desc(sql`COALESCE(${commentCountSub.cnt}, 0)`), desc(schema.articles.published_at)]
              : [desc(schema.articles.is_top), desc(schema.articles.published_at), desc(schema.articles.id)]),
        )
        .limit(pageSize)
        .offset((page - 1) * pageSize);

      const tagsMap = await getTagsMap(rows.map((r) => r.id));
      const list = rows.map((r) => ({
        ...r,
        is_top: Boolean(r.is_top),
        views: Number(r.views || 0),
        likes: Number(r.likes || 0),
        comment_count: Number(r.comment_count || 0),
        tags: tagsMap[r.id] || [],
      }));

      return ok(reply, {
        list,
        pagination: { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) },
      });
    } catch (err) {
      logger.error({ err }, 'GET /articles failed');
      return fail(reply, '获取文章列表失败', 500);
    }
  });

  app.get('/random', async (_req, reply) => {
    try {
      const [row] = await getDb()
        .select({ slug: schema.articles.slug })
        .from(schema.articles)
        .where(eq(schema.articles.status, 'published'))
        .orderBy(sql`RAND()`)
        .limit(1);
      if (!row) return notFound(reply, '暂无已发布文章');
      return ok(reply, { slug: row.slug });
    } catch (err) {
      logger.error({ err }, 'GET /articles/random failed');
      return fail(reply, '随机文章获取失败', 500);
    }
  });

  app.get<{ Params: { slug: string } }>('/:slug', async (req, reply) => {
    try {
      const slug = String(req.params.slug || '').trim().slice(0, 220);
      if (!slug) return fail(reply, '参数不合法');
      const db = getDb();

      const [row] = await db
        .select({
          id: schema.articles.id,
          title: schema.articles.title,
          slug: schema.articles.slug,
          summary: schema.articles.summary,
          content: schema.articles.content,
          cover: schema.articles.cover,
          category_id: schema.articles.category_id,
          category_name: schema.categories.name,
          category_slug: schema.categories.slug,
          category_color: schema.categories.color,
          is_top: schema.articles.is_top,
          views: schema.articles.views,
          likes: schema.articles.likes,
          allow_comment: schema.articles.allow_comment,
          allow_copy: schema.articles.allow_copy,
          published_at: schema.articles.published_at,
          created_at: schema.articles.created_at,
          updated_at: schema.articles.updated_at,
        })
        .from(schema.articles)
        .leftJoin(schema.categories, eq(schema.articles.category_id, schema.categories.id))
        .where(and(eq(schema.articles.slug, slug), eq(schema.articles.status, 'published')))
        .limit(1);

      if (!row) return notFound(reply, '文章不存在');

      const pass = String(req.headers['x-pass'] || '');
      if (pass) {
        const scrape = noteArticleRead(req.ip, req.headers['x-fp'], slug);
        if (!scrape.ok) {
          report(req.ip, 'rate', `SCRAPE /articles/${slug}`);
          retryAfter(reply, 60);
          return fail(reply, '阅读过于频繁，请稍后再试', 429);
        }
      }

      // 异步递增阅读数（不阻塞响应）
      void db
        .update(schema.articles)
        .set({ views: sql`${schema.articles.views} + 1` })
        .where(eq(schema.articles.id, row.id))
        .catch((err) => logger.warn({ err, id: row.id }, 'Failed incrementing article views'));

      const [tagsMap, commentCnt, prevRows, nextRows, relatedRows] = await Promise.all([
        getTagsMap([row.id]),
        db
          .select({ cnt: count() })
          .from(schema.comments)
          .where(and(eq(schema.comments.article_id, row.id), eq(schema.comments.status, 'approved'))),
        row.published_at
          ? db
              .select({ title: schema.articles.title, slug: schema.articles.slug })
              .from(schema.articles)
              .where(and(eq(schema.articles.status, 'published'), lt(schema.articles.published_at, row.published_at)))
              .orderBy(desc(schema.articles.published_at))
              .limit(1)
          : Promise.resolve([]),
        row.published_at
          ? db
              .select({ title: schema.articles.title, slug: schema.articles.slug })
              .from(schema.articles)
              .where(and(eq(schema.articles.status, 'published'), gt(schema.articles.published_at, row.published_at)))
              .orderBy(schema.articles.published_at)
              .limit(1)
          : Promise.resolve([]),
        db
          .select({
            id: schema.articles.id,
            title: schema.articles.title,
            slug: schema.articles.slug,
            cover: schema.articles.cover,
            published_at: schema.articles.published_at,
          })
          .from(schema.articles)
          .where(
            and(
              eq(schema.articles.status, 'published'),
              sql`${schema.articles.id} != ${row.id}`,
              ...(row.category_id ? [eq(schema.articles.category_id, row.category_id)] : []),
            ),
          )
          .orderBy(desc(schema.articles.published_at))
          .limit(4),
      ]);

      const encrypted = pass ? encryptPayload(row.content, pass, slug) : '';
      return ok(reply, {
        ...row,
        is_top: Boolean(row.is_top),
        allow_comment: Boolean(row.allow_comment),
        allow_copy: Boolean(row.allow_copy),
        views: Number(row.views || 0) + 1,
        likes: Number(row.likes || 0),
        comment_count: Number(commentCnt[0]?.cnt || 0),
        tags: tagsMap[row.id] || [],
        content: encrypted,
        content_enc: Boolean(encrypted),
        content_key: slug,
        prev: prevRows[0] || null,
        next: nextRows[0] || null,
        related: relatedRows,
      });
    } catch (err) {
      logger.error({ err }, 'GET /articles/:slug failed');
      return fail(reply, '获取文章失败', 500);
    }
  });

  app.post<{ Params: { id: string } }>('/:id/like', async (req, reply) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return fail(reply, '参数不合法');
    if (!canLike(req.ip, id)) {
      report(req.ip, 'rate', `LIKE-FLOOD /articles/${id}`);
      retryAfter(reply, 10);
      return fail(reply, '点赞太频繁了，请稍后再试', 429);
    }
    const db = getDb();
    const [row] = await db
      .select({ id: schema.articles.id })
      .from(schema.articles)
      .where(and(eq(schema.articles.id, id), eq(schema.articles.status, 'published')))
      .limit(1);
    if (!row) return notFound(reply, '文章不存在');
    await db
      .update(schema.articles)
      .set({ likes: sql`${schema.articles.likes} + 1` })
      .where(eq(schema.articles.id, id));
    const [updated] = await db.select({ likes: schema.articles.likes }).from(schema.articles).where(eq(schema.articles.id, id)).limit(1);
    return ok(reply, { likes: Number(updated?.likes || 0) });
  });
};
