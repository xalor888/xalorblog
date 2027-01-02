import type { FastifyPluginAsync } from 'fastify';
import { asc, eq, sql } from 'drizzle-orm';
import { categorySchema, slugify, tagSchema } from '@xalor/shared';
import { getDb, schema } from '../../db/client.js';
import { fail, notFound, ok } from '../../services/response.js';
import { cleanLine, cleanText } from '../../services/sanitize.js';

export const adminTaxonomyRoutes: FastifyPluginAsync = async (app) => {
  app.get('/categories/admin/list', async (_req, reply) => {
    const rows = await getDb()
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
      .leftJoin(schema.articles, eq(schema.articles.category_id, schema.categories.id))
      .groupBy(schema.categories.id)
      .orderBy(asc(schema.categories.sort), asc(schema.categories.id));
    return ok(
      reply,
      rows.map((r) => {
        const n = Number(r.article_count || 0);
        return { ...r, article_count: n, count: n };
      }),
    );
  });

  app.post('/categories', async (req, reply) => {
    const parsed = categorySchema.safeParse(req.body);
    if (!parsed.success) return fail(reply, parsed.error.issues[0]?.message || '参数错误');
    const name = cleanLine(parsed.data.name, 50);
    const slug = slugify(parsed.data.slug || name, 'cat');
    const [ins] = await getDb().insert(schema.categories).values({
      name,
      slug,
      description: cleanText(parsed.data.description, 255),
      color: /^#[0-9a-f]{3,6}$/i.test(parsed.data.color) ? parsed.data.color : '#e4573d',
      sort: parsed.data.sort,
    });
    return ok(reply, { id: Number(ins.insertId), slug }, '已创建', 201);
  });

  app.put<{ Params: { id: string } }>('/categories/:id', async (req, reply) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return fail(reply, '参数不合法');
    const parsed = categorySchema.partial().safeParse(req.body);
    if (!parsed.success) return fail(reply, parsed.error.issues[0]?.message || '参数错误');
    const patch: Record<string, unknown> = {};
    if (parsed.data.name !== undefined) patch.name = cleanLine(parsed.data.name, 50);
    if (parsed.data.slug !== undefined) patch.slug = slugify(parsed.data.slug, 'cat');
    if (parsed.data.description !== undefined) patch.description = cleanText(parsed.data.description, 255);
    if (parsed.data.color !== undefined && /^#[0-9a-f]{3,6}$/i.test(parsed.data.color)) patch.color = parsed.data.color;
    if (parsed.data.sort !== undefined) patch.sort = parsed.data.sort;
    if (Object.keys(patch).length) {
      await getDb().update(schema.categories).set(patch).where(eq(schema.categories.id, id));
    }
    return ok(reply, { id }, '已保存');
  });

  app.delete<{ Params: { id: string } }>('/categories/:id', async (req, reply) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return fail(reply, '参数不合法');
    await getDb().delete(schema.categories).where(eq(schema.categories.id, id));
    return ok(reply, null, '已删除');
  });

  app.post('/tags', async (req, reply) => {
    const parsed = tagSchema.safeParse(req.body);
    if (!parsed.success) return fail(reply, parsed.error.issues[0]?.message || '参数错误');
    const name = cleanLine(parsed.data.name, 50);
    const slug = slugify(parsed.data.slug || name, 'tag');
    const [ins] = await getDb().insert(schema.tags).values({ name, slug });
    return ok(reply, { id: Number(ins.insertId), slug }, '已创建', 201);
  });

  app.post<{ Body: { from_id?: number; to_id?: number; fromId?: number; toId?: number } }>(
    '/tags/merge',
    async (req, reply) => {
      const fromId = Number(req.body?.from_id ?? req.body?.fromId);
      const toId = Number(req.body?.to_id ?? req.body?.toId);
      if (!Number.isInteger(fromId) || fromId <= 0 || !Number.isInteger(toId) || toId <= 0) {
        return fail(reply, '请提供有效的源标签与目标标签 ID', 400);
      }
      if (fromId === toId) return fail(reply, '不能将标签合并到自身', 400);
      const db = getDb();
      const [src] = await db.select({ id: schema.tags.id }).from(schema.tags).where(eq(schema.tags.id, fromId)).limit(1);
      const [dst] = await db.select({ id: schema.tags.id }).from(schema.tags).where(eq(schema.tags.id, toId)).limit(1);
      if (!src || !dst) return notFound(reply, '源标签或目标标签不存在');

      const moved = await db.transaction(async (tx) => {
        const links = await tx
          .select({ article_id: schema.articleTags.article_id })
          .from(schema.articleTags)
          .where(eq(schema.articleTags.tag_id, fromId));
        for (const l of links) {
          await tx.insert(schema.articleTags).ignore().values({ article_id: l.article_id, tag_id: toId });
        }
        await tx.delete(schema.articleTags).where(eq(schema.articleTags.tag_id, fromId));
        await tx.delete(schema.tags).where(eq(schema.tags.id, fromId));
        return links.length;
      });
      return ok(reply, { from_id: fromId, to_id: toId, moved }, '标签已合并');
    },
  );

  app.delete<{ Params: { id: string } }>('/tags/:id', async (req, reply) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return fail(reply, '参数不合法');
    await getDb().delete(schema.tags).where(eq(schema.tags.id, id));
    return ok(reply, null, '已删除');
  });
};
