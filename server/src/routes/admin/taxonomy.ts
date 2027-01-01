import type { FastifyPluginAsync } from 'fastify';
import { asc, eq, sql } from 'drizzle-orm';
import { categorySchema, slugify, tagSchema } from '@xalor/shared';
import { getDb, schema } from '../../db/client.js';
import { fail, ok } from '../../services/response.js';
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
    return ok(reply, rows.map((r) => ({ ...r, article_count: Number(r.article_count || 0) })));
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
    await getDb().update(schema.categories).set(patch).where(eq(schema.categories.id, id));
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

  app.delete<{ Params: { id: string } }>('/tags/:id', async (req, reply) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return fail(reply, '参数不合法');
    await getDb().delete(schema.tags).where(eq(schema.tags.id, id));
    return ok(reply, null, '已删除');
  });
};
