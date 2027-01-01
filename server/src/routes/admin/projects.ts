import type { FastifyPluginAsync } from 'fastify';
import { asc, desc, eq } from 'drizzle-orm';
import { projectCreateSchema, projectUpdateSchema, safeCover, safeUrl, slugify } from '@xalor/shared';
import { getDb, schema } from '../../db/client.js';
import { serializeProject } from '../../services/projects.js';
import { fail, notFound, ok } from '../../services/response.js';
import { cleanLine, cleanText } from '../../services/sanitize.js';
import { invalidateHomeSummaryCache } from '../home.js';

export const adminProjectRoutes: FastifyPluginAsync = async (app) => {
  app.get('/projects/admin/list', async (_req, reply) => {
    const rows = await getDb()
      .select()
      .from(schema.projects)
      .orderBy(asc(schema.projects.sort), desc(schema.projects.id));
    return ok(reply, rows.map(serializeProject));
  });

  app.post('/projects', async (req, reply) => {
    const parsed = projectCreateSchema.safeParse(req.body);
    if (!parsed.success) return fail(reply, parsed.error.issues[0]?.message || '参数错误');
    const d = parsed.data;
    const title = cleanLine(d.title, 120);
    const slug = slugify(d.slug || title, 'project') + '-' + Date.now().toString(36).slice(-4);
    const [ins] = await getDb().insert(schema.projects).values({
      slug,
      title,
      tagline: cleanLine(d.tagline, 200),
      description: cleanText(d.description, 5000),
      tech_stack: JSON.stringify(d.tech_stack.map((t) => cleanLine(t, 40)).filter(Boolean)),
      highlights: JSON.stringify(d.highlights.map((h) => cleanLine(h, 160)).filter(Boolean)),
      cover: d.cover ? safeCover(d.cover) : '',
      demo_url: d.demo_url ? safeUrl(d.demo_url, 500) : '',
      repo_url: d.repo_url ? safeUrl(d.repo_url, 500) : '',
      status: d.status,
      sort: d.sort,
    });
    invalidateHomeSummaryCache();
    return ok(reply, { id: Number(ins.insertId), slug }, '已创建项目', 201);
  });

  app.put<{ Params: { id: string } }>('/projects/:id', async (req, reply) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return fail(reply, '参数不合法');
    const db = getDb();
    const [existing] = await db.select().from(schema.projects).where(eq(schema.projects.id, id)).limit(1);
    if (!existing) return notFound(reply, '项目不存在');
    const parsed = projectUpdateSchema.safeParse(req.body);
    if (!parsed.success) return fail(reply, parsed.error.issues[0]?.message || '参数错误');
    const d = parsed.data;
    const patch: Record<string, unknown> = {};
    if (d.title !== undefined) patch.title = cleanLine(d.title, 120);
    if (d.tagline !== undefined) patch.tagline = cleanLine(d.tagline, 200);
    if (d.description !== undefined) patch.description = cleanText(d.description, 5000);
    if (d.tech_stack !== undefined) patch.tech_stack = JSON.stringify(d.tech_stack.map((t) => cleanLine(t, 40)).filter(Boolean));
    if (d.highlights !== undefined) patch.highlights = JSON.stringify(d.highlights.map((h) => cleanLine(h, 160)).filter(Boolean));
    if (d.cover !== undefined) patch.cover = d.cover ? safeCover(d.cover) : '';
    if (d.demo_url !== undefined) patch.demo_url = d.demo_url ? safeUrl(d.demo_url, 500) : '';
    if (d.repo_url !== undefined) patch.repo_url = d.repo_url ? safeUrl(d.repo_url, 500) : '';
    if (d.status !== undefined) patch.status = d.status;
    if (d.sort !== undefined) patch.sort = d.sort;
    if (Object.keys(patch).length) await db.update(schema.projects).set(patch).where(eq(schema.projects.id, id));
    invalidateHomeSummaryCache();
    return ok(reply, { id }, '已保存');
  });

  app.delete<{ Params: { id: string } }>('/projects/:id', async (req, reply) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return fail(reply, '参数不合法');
    await getDb().delete(schema.projects).where(eq(schema.projects.id, id));
    invalidateHomeSummaryCache();
    return ok(reply, null, '已删除');
  });
};
