import type { FastifyPluginAsync } from 'fastify';
import { fail, ok } from '../services/response.js';

let cache: { hitokoto: string; from: string; at: number } = { hitokoto: '', from: '', at: 0 };
const CACHE_MS = 10_000;

export const hitokotoRoutes: FastifyPluginAsync = async (app) => {
  app.get('/', async (_req, reply) => {
    if (cache.hitokoto && Date.now() - cache.at < CACHE_MS) {
      return ok(reply, { hitokoto: cache.hitokoto, ...(cache.from ? { from: cache.from } : {}) });
    }
    const degrade = () =>
      cache.hitokoto
        ? ok(reply, { hitokoto: cache.hitokoto, ...(cache.from ? { from: cache.from } : {}) })
        : fail(reply, '一言暂时不可用', 502);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    try {
      const res = await fetch('https://v1.hitokoto.cn/?encode=json&charset=utf-8', {
        signal: ctrl.signal,
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) return degrade();
      const data = (await res.json()) as { hitokoto?: string; from?: string };
      const q = String(data?.hitokoto || '').trim().slice(0, 100);
      if (!q) return degrade();
      const from = String(data.from || '').trim().slice(0, 40);
      cache = { hitokoto: q, from, at: Date.now() };
      return ok(reply, { hitokoto: q, ...(from ? { from } : {}) });
    } catch {
      return degrade();
    } finally {
      clearTimeout(timer);
    }
  });
};
