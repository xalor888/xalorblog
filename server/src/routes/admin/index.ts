import type { FastifyPluginAsync } from 'fastify';
import { verifyAuthHeader, type AuthUser } from '../../services/authService.js';
import { fail } from '../../services/response.js';
import { logAudit } from '../../services/auditService.js';
import { adminArticleRoutes } from './articles.js';
import { adminNoteRoutes } from './notes.js';
import { adminProjectRoutes } from './projects.js';
import { adminTaxonomyRoutes } from './taxonomy.js';
import { adminCommunityRoutes } from './community.js';
import { adminSystemRoutes } from './system.js';

declare module 'fastify' {
  interface FastifyRequest {
    authUser?: AuthUser;
  }
}

export const adminRoutes: FastifyPluginAsync = async (app) => {
  app.addHook('preHandler', async (req, reply) => {
    const user = await verifyAuthHeader(req.headers);
    if (!user) return fail(reply, '未登录或会话已过期', 401, 'UNAUTHORIZED');
    req.authUser = user;
  });

  app.addHook('onResponse', async (req, reply) => {
    if (req.authUser && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && reply.statusCode < 400) {
      void logAudit({
        userId: req.authUser.id,
        username: req.authUser.username,
        action: `${req.method} ${req.url.split('?')[0].slice(0, 100)}`,
        detail: `status=${reply.statusCode}`,
        ip: req.ip,
        fp: req.authUser.fp,
      });
    }
  });

  await app.register(adminArticleRoutes);
  await app.register(adminNoteRoutes);
  await app.register(adminProjectRoutes);
  await app.register(adminTaxonomyRoutes);
  await app.register(adminCommunityRoutes);
  await app.register(adminSystemRoutes);
};
