import crypto from 'node:crypto';
import type { FastifyPluginAsync } from 'fastify';
import { count, desc, eq, sql } from 'drizzle-orm';
import { countWords } from '@xalor/shared';
import { getDb, schema } from '../db/client.js';
import { calcRunningDays, localDateStr } from '../services/datetime.js';
import { fail, ok } from '../services/response.js';
import { getAllSettings } from '../services/settings.js';
import { logger } from '../logger.js';

export interface ArchiveArticleRow {
  id: number;
  title: string;
  slug: string;
  published_at: unknown;
  created_at: unknown;
  category_name: string | null;
  category_color: string | null;
}

const pvGuard = new Map<string, number>();
let summaryCache: { data: unknown; at: number } | null = null;
let readingCache: { data: unknown; at: number } | null = null;
let archiveRowsCache: { data: ArchiveArticleRow[]; at: number } | null = null;
const CACHE_TTL = 60_000;

export function invalidateStatsCaches(): void {
  summaryCache = null;
  readingCache = null;
  archiveRowsCache = null;
}

export async function fetchPublishedArchiveRows(): Promise<ArchiveArticleRow[]> {
  if (archiveRowsCache && Date.now() - archiveRowsCache.at < CACHE_TTL * 2) {
    return archiveRowsCache.data;
  }
  const rows = await getDb()
    .select({
      id: schema.articles.id,
      title: schema.articles.title,
      slug: schema.articles.slug,
      published_at: schema.articles.published_at,
      created_at: schema.articles.created_at,
      category_name: schema.categories.name,
      category_color: schema.categories.color,
    })
    .from(schema.articles)
    .leftJoin(schema.categories, eq(schema.articles.category_id, schema.categories.id))
    .where(eq(schema.articles.status, 'published'))
    .orderBy(desc(schema.articles.published_at), desc(schema.articles.id));
  archiveRowsCache = { data: rows, at: Date.now() };
  return rows;
}

export const statsRoutes: FastifyPluginAsync = async (app) => {
  app.get('/summary', async (_req, reply) => {
    try {
      if (summaryCache && Date.now() - summaryCache.at < CACHE_TTL) {
        return ok(reply, summaryCache.data);
      }
      const db = getDb();
      const today = localDateStr();
      const [visitAgg, todayRow, articleCnt, commentCnt, settings] = await Promise.all([
        db
          .select({
            total_pv: sql<number>`COALESCE(SUM(${schema.visits.pv}), 0)`,
            total_uv: sql<number>`COALESCE(SUM(${schema.visits.uv}), 0)`,
          })
          .from(schema.visits),
        db.select({ pv: schema.visits.pv, uv: schema.visits.uv }).from(schema.visits).where(eq(schema.visits.day, today)).limit(1),
        db.select({ cnt: count() }).from(schema.articles).where(eq(schema.articles.status, 'published')),
        db.select({ cnt: count() }).from(schema.comments).where(eq(schema.comments.status, 'approved')),
        getAllSettings().catch(() => ({} as Record<string, unknown>)),
      ]);
      const totalPv = Number(visitAgg[0]?.total_pv || 0);
      const articleCount = Number(articleCnt[0]?.cnt || 0);
      const commentCount = Number(commentCnt[0]?.cnt || 0);
      const days = calcRunningDays(settings.home_since_date);
      const data = {
        total_pv: totalPv,
        total_uv: Number(visitAgg[0]?.total_uv || 0),
        today_pv: Number(todayRow[0]?.pv || 0),
        today_uv: Number(todayRow[0]?.uv || 0),
        article_count: articleCount,
        comment_count: commentCount,
        articles: articleCount,
        comments: commentCount,
        views: totalPv,
        days,
      };
      summaryCache = { data, at: Date.now() };
      return ok(reply, data);
    } catch (err) {
      logger.error({ err }, 'GET /stats/summary failed');
      return fail(reply, '获取统计失败', 500);
    }
  });

  app.get('/reading', async (_req, reply) => {
    try {
      if (readingCache && Date.now() - readingCache.at < CACHE_TTL * 5) {
        return ok(reply, readingCache.data);
      }
      const rows = await getDb()
        .select({
          title: schema.articles.title,
          slug: schema.articles.slug,
          content: schema.articles.content,
        })
        .from(schema.articles)
        .where(eq(schema.articles.status, 'published'));

      let totalWords = 0;
      let totalMinutes = 0;
      let longest: { title: string; slug: string; words: number } | null = null;
      for (const r of rows) {
        const ws = countWords(r.content || '');
        totalWords += ws.total;
        totalMinutes += ws.readingMinutes;
        if (!longest || ws.total > longest.words) {
          longest = { title: r.title, slug: r.slug, words: ws.total };
        }
      }
      const data = {
        total_articles: rows.length,
        total_words: totalWords,
        avg_words: rows.length ? Math.round(totalWords / rows.length) : 0,
        total_reading_minutes: totalMinutes,
        longest,
      };
      readingCache = { data, at: Date.now() };
      return ok(reply, data);
    } catch (err) {
      logger.error({ err }, 'GET /stats/reading failed');
      return fail(reply, '获取阅读统计失败', 500);
    }
  });

  app.get('/archive', async (_req, reply) => {
    try {
      const rows = await fetchPublishedArchiveRows();
      const grouped = new Map<string, ArchiveArticleRow[]>();
      for (const r of rows) {
        const ts = r.published_at || r.created_at;
        const year = ts instanceof Date ? String(ts.getFullYear()) : (String(ts || '').match(/\b(19|20)\d{2}\b/)?.[0] || '未标注');
        const list = grouped.get(year) || [];
        list.push(r);
        grouped.set(year, list);
      }
      const data = [...grouped.entries()].map(([year, items]) => ({ year, articles: items }));
      return ok(reply, data);
    } catch (err) {
      logger.error({ err }, 'GET /stats/archive failed');
      return fail(reply, '获取归档失败', 500);
    }
  });

  app.post('/record', async (req, reply) => {
    const now = Date.now();
    if ((pvGuard.get(req.ip) || 0) > now) return ok(reply, { counted: false });
    pvGuard.set(req.ip, now + 10_000);
    if (pvGuard.size > 10_000) {
      for (const [k, t] of pvGuard) if (t < now) pvGuard.delete(k);
    }

    const db = getDb();
    const today = localDateStr();
    const fp = String(req.headers['x-fp'] || 'anon');
    const h = crypto.createHash('sha256').update(`${today}:${req.ip}:${fp}`).digest('hex').slice(0, 32);

    try {
      const [uvRes] = await db
        .insert(schema.visitUv)
        .ignore()
        .values({ day: today, h });
      const isNewUv = Number((uvRes as { affectedRows?: number })?.affectedRows || 0) > 0;
      await db
        .insert(schema.visits)
        .values({ day: today, pv: 1, uv: isNewUv ? 1 : 0 })
        .onDuplicateKeyUpdate({
          set: {
            pv: sql`${schema.visits.pv} + 1`,
            uv: sql`${schema.visits.uv} + ${isNewUv ? 1 : 0}`,
          },
        });
      return ok(reply, { counted: true, uv: isNewUv });
    } catch (err) {
      logger.warn({ err }, 'POST /stats/record failed');
      return ok(reply, { counted: false });
    }
  });
};
