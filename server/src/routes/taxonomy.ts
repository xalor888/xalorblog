import type { FastifyPluginAsync } from 'fastify';
import { asc, count, eq, sql } from 'drizzle-orm';
import { getDb, schema } from '../db/client.js';
import { fail, ok } from '../services/response.js';
import { logger } from '../logger.js';

export const categoryRoutes: FastifyPluginAsync = async (app) => {
  app.get('/', async (_req, reply) => {
    try {
      const db = getDb();
      const rows = await db
        .select({
          id: schema.categories.id,
          name: schema.categories.name,
          slug: schema.categories.slug,
          description: schema.categories.description,
          color: schema.categories.color,
          sort: schema.categories.sort,
          article_count: sql<number>`COUNT(${schema.articles.id})`,
        })
        .from(schema.categories)
        .leftJoin(
          schema.articles,
          sql`${schema.articles.category_id} = ${schema.categories.id} AND ${schema.articles.status} = 'published'`,
        )
        .groupBy(schema.categories.id)
        .orderBy(asc(schema.categories.sort), asc(schema.categories.id));
      return ok(
        reply,
        rows.map((r) => {
          const n = Number(r.article_count || 0);
          return { ...r, article_count: n, count: n };
        }),
      );
    } catch (err) {
      logger.error({ err }, 'GET /categories failed');
      return fail(reply, '获取分类失败', 500);
    }
  });
};

export const tagRoutes: FastifyPluginAsync = async (app) => {
  app.get('/', async (_req, reply) => {
    try {
      const db = getDb();
      const rows = await db
        .select({
          id: schema.tags.id,
          name: schema.tags.name,
          slug: schema.tags.slug,
          article_count: count(schema.articles.id),
        })
        .from(schema.tags)
        .leftJoin(schema.articleTags, eq(schema.tags.id, schema.articleTags.tag_id))
        .leftJoin(
          schema.articles,
          sql`${schema.articleTags.article_id} = ${schema.articles.id} AND ${schema.articles.status} = 'published'`,
        )
        .groupBy(schema.tags.id)
        .orderBy(sql`COUNT(${schema.articles.id}) DESC`, asc(schema.tags.id));
      return ok(
        reply,
        rows.map((r) => {
          const n = Number(r.article_count || 0);
          return { ...r, article_count: n, count: n };
        }),
      );
    } catch (err) {
      logger.error({ err }, 'GET /tags failed');
      return fail(reply, '获取标签失败', 500);
    }
  });
};
