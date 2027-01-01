import type { FastifyPluginAsync } from 'fastify';
import { fail, ok } from '../services/response.js';

let cache = { text: '', at: 0 };
const CACHE_MS = 10_000;

export const hitokotoRoutes: FastifyPluginAsync = async (app) => {
  app.get('/', async (_req, reply) => {
    if (cache.text && Date.now() - cache.at < CACHE_MS) {
      return ok(reply, { hitokoto: cache.text });
    }
    const degrade = () =>
      cache.text ? ok(reply, { hitokoto: cache.text }) : fail(reply, '一言暂时不可用', 502);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    try {
      const res = await fetch('https://v1.hitokoto.cn/?encode=json&charset=utf-8', {
        signal: ctrl.signal,
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) return degrade();
      const data = (await res.json()) as { hitokoto?: string; from?: string };
      const q = String(data?.hitokoto || '').trim();
      if (!q) return degrade();
      const text = (data.from ? `${q} —— ${data.from}` : q).slice(0, 120);
      cache = { text, at: Date.now() };
      return ok(reply, { hitokoto: text });
    } catch {
      return degrade();
    } finally {
      clearTimeout(timer);
    }
  });
};
