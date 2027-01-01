import type { FastifyPluginAsync } from 'fastify';
import { getPool } from '../db/client.js';
import { ok } from '../services/response.js';

export const healthRoutes: FastifyPluginAsync = async (app) => {
  app.get('/live', async (_req, reply) => ok(reply, { status: 'ok', uptime: Math.round(process.uptime()) }));

  app.get('/ready', async (_req, reply) => {
    try {
      await getPool().query('SELECT 1');
      return ok(reply, { status: 'ready', db: 'up' });
    } catch {
      return reply.code(503).send({ code: 1, message: '数据库未就绪', data: { status: 'down', db: 'down' } });
    }
  });

  app.get('/', async (_req, reply) => {
    try {
      await getPool().query('SELECT 1');
      return ok(reply, { status: 'ok', db: 'up', uptime: Math.round(process.uptime()) });
    } catch {
      return reply.code(503).send({ code: 1, message: '数据库未就绪', data: { status: 'down', db: 'down' } });
    }
  });
};
