import type { FastifyPluginAsync } from 'fastify';
import { asc, desc, eq } from 'drizzle-orm';
import { getDb, schema } from '../db/client.js';
import { serializeProject } from '../services/projects.js';
import { fail, ok } from '../services/response.js';
import { logger } from '../logger.js';

export const projectRoutes: FastifyPluginAsync = async (app) => {
  app.get('/', async (_req, reply) => {
    try {
      const rows = await getDb()
        .select()
        .from(schema.projects)
        .where(eq(schema.projects.status, 'published'))
        .orderBy(asc(schema.projects.sort), desc(schema.projects.id));
      return ok(
        reply,
        rows.map((r) => {
          const item = serializeProject(r);
          delete item.status;
          return item;
        }),
      );
    } catch (err) {
      logger.error({ err }, 'GET /projects failed');
      return fail(reply, '获取项目列表失败', 500);
    }
  });
};
