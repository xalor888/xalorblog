import type { FastifyPluginAsync } from 'fastify';
import { env } from '../env.js';
import { fail, ok } from '../services/response.js';
import { isValidFp, issuePuzzle, issueTicket, renewTicket, verifyPow, verifyTicket } from '../services/pass.js';
import { honeypotFieldName, issueFormToken } from '../services/formToken.js';

export const antiRoutes: FastifyPluginAsync = async (app) => {
  app.get('/puzzle', { config: { rateLimit: { max: 15, timeWindow: '15 seconds' } } }, async (req, reply) => {
    const puzzle = issuePuzzle(req.headers, req.ip);
    return ok(reply, puzzle);
  });

  app.post<{ Body: { id?: string; nonce?: string | number } }>(
    '/ticket',
    { config: { rateLimit: { max: 25, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const fp = String(req.headers['x-fp'] || '').slice(0, 128);
      if (!isValidFp(fp)) return fail(reply, '设备指纹无效', 403);
      const pow = verifyPow(req.headers, req.body);
      if (!pow.ok) return fail(reply, pow.reason || '验证失败', 403);
      const issued = issueTicket(fp, String(req.headers['user-agent'] || ''), 0, true);
      const ttl = env.security.ticketTtl;
      return ok(reply, {
        token: issued.token,
        ttl,
        renew_at: Math.min(env.security.renewWindow, Math.floor(ttl * 0.9)),
        enc_salt: env.security.encSalt,
      });
    },
  );

  app.post('/renew', { config: { rateLimit: { max: 25, timeWindow: '1 minute' } } }, async (req, reply) => {
    const fp = String(req.headers['x-fp'] || '').slice(0, 128);
    if (!isValidFp(fp)) return fail(reply, '设备指纹无效', 403);
    const result = renewTicket(req.headers);
    if (!result.ok || !result.token) return fail(reply, result.reason || '续期失败', 403);
    const ttl = env.security.ticketTtl;
    return ok(reply, {
      token: result.token,
      ttl,
      renew_at: Math.min(env.security.renewWindow, Math.floor(ttl * 0.9)),
      enc_salt: env.security.encSalt,
    });
  });

  app.get<{ Querystring: { for?: string } }>(
    '/seed',
    { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const forPath = String(req.query?.for || '').replace(/\s/g, '').slice(0, 60);
      const token = issueFormToken(req.headers, forPath);
      return ok(reply, {
        token,
        min_interval: 2000,
        ttl: 60 * 60 * 1000,
        hp_field: honeypotFieldName(req.headers, req.ip, forPath),
      });
    },
  );

  app.get('/admin-path', { config: { rateLimit: { max: 25, timeWindow: '1 minute' } } }, async (req, reply) => {
    if (!verifyTicket(req.headers).ok) return fail(reply, '访问被拒绝', 403);
    return ok(reply, { path: env.adminPath });
  });
};
