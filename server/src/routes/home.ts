import type { FastifyPluginAsync } from 'fastify';
import { asc, count, desc, eq } from 'drizzle-orm';
import type { HomeSummary } from '@xalor/shared';
import { getDb, schema } from '../db/client.js';
import { ok } from '../services/response.js';
import { getAllSettings } from '../services/settings.js';
import { plainText } from '../services/sanitize.js';
import { noteSummary } from '../services/notes.js';
import { serializeProject } from '../services/projects.js';
import { logger } from '../logger.js';

let summaryCache: HomeSummary | null = null;
let summaryCacheAt = 0;
const SUMMARY_TTL = 60_000;

export function invalidateHomeSummaryCache(): void {
  summaryCache = null;
  summaryCacheAt = 0;
}

function calcRunningDays(sinceDate: unknown): number {
  const raw = /^\d{4}-\d{2}-\d{2}$/.test(String(sinceDate || '').trim())
    ? String(sinceDate).trim()
    : '2024-01-01';
  const start = new Date(`${raw}T00:00:00`).getTime();
  if (!Number.isFinite(start)) return 1;
  const diff = Math.floor((Date.now() - start) / 86_400_000);
  return diff > 0 ? diff : 1;
}

/** 唯一免票公开读接口：固定白名单字段，绝不包含任何密钥与手记正文 */
export const homeRoutes: FastifyPluginAsync = async (app) => {
  app.get('/summary', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (_req, reply) => {
    try {
      if (summaryCache && Date.now() - summaryCacheAt < SUMMARY_TTL) {
        return ok(reply, summaryCache);
      }
      const db = getDb();
      const [settings, linkRows, articleCntRows, noteCntRows, projectCntRows, postRows, noteRows, projectRows] =
        await Promise.all([
          getAllSettings(),
          db
            .select({
              id: schema.links.id,
              name: schema.links.name,
              url: schema.links.url,
              avatar: schema.links.avatar,
              description: schema.links.description,
            })
            .from(schema.links)
            .where(eq(schema.links.status, 'approved'))
            .orderBy(desc(schema.links.sort), asc(schema.links.id))
            .limit(8),
          db.select({ cnt: count() }).from(schema.articles).where(eq(schema.articles.status, 'published')),
          db.select({ cnt: count() }).from(schema.notes).where(eq(schema.notes.status, 'published')),
          db.select({ cnt: count() }).from(schema.projects).where(eq(schema.projects.status, 'published')),
          db
            .select({
              id: schema.articles.id,
              title: schema.articles.title,
              slug: schema.articles.slug,
              summary: schema.articles.summary,
              cover: schema.articles.cover,
              published_at: schema.articles.published_at,
            })
            .from(schema.articles)
            .where(eq(schema.articles.status, 'published'))
            .orderBy(desc(schema.articles.published_at))
            .limit(6),
          db
            .select({
              id: schema.notes.id,
              images: schema.notes.images,
              excerpt: schema.notes.excerpt,
              mood: schema.notes.mood,
              location: schema.notes.location,
              likes: schema.notes.likes,
              is_pinned: schema.notes.is_pinned,
              published_at: schema.notes.published_at,
              created_at: schema.notes.created_at,
              updated_at: schema.notes.updated_at,
            })
            .from(schema.notes)
            .where(eq(schema.notes.status, 'published'))
            .orderBy(desc(schema.notes.is_pinned), desc(schema.notes.published_at), desc(schema.notes.id))
            .limit(6),
          db
            .select()
            .from(schema.projects)
            .where(eq(schema.projects.status, 'published'))
            .orderBy(asc(schema.projects.sort), desc(schema.projects.id))
            .limit(8),
        ]);

      const aboutExcerpt =
        String(settings.home_about_excerpt || '').trim() ||
        plainText(settings.about_content).slice(0, 200);
      const sinceDate = String(settings.home_since_date || '2024-01-01');
      const heroStatusRaw = String(settings.home_status || 'online');
      const heroStatus = (['online', 'busy', 'away', 'offline'].includes(heroStatusRaw)
        ? heroStatusRaw
        : 'online') as HomeSummary['hero']['status'];

      const summary: HomeSummary = {
        site_name: String(settings.site_name || 'Xalor'),
        site_desc: String(settings.site_desc || ''),
        avatar: String(settings.avatar || '/logo-256.webp'),
        announcement: String(settings.announcement || ''),
        icp: String(settings.icp || ''),
        home_site_url: String(settings.home_site_url || ''),
        hero: {
          greeting: String(settings.home_hero_greeting || "Hi, I'm"),
          role: String(settings.home_hero_role || ''),
          quote: String(settings.home_hero_quote || ''),
          status: heroStatus,
          image: String(settings.home_hero_image || ''),
        },
        card: {
          tagline: String(settings.card_tagline || 'Independent Builder · Writer'),
          location: String(settings.card_location || 'UTC+8'),
          email: String(settings.social_email || ''),
          url: String(settings.home_site_url || settings.site_url || 'https://xalor.cn'),
          motto: String(settings.card_motto || 'Ancora imparo.'),
        },
        since_date: sinceDate,
        running_days: calcRunningDays(sinceDate),
        about_excerpt: aboutExcerpt,
        social: {
          github: String(settings.social_github || ''),
          weibo: String(settings.social_weibo || ''),
          email: String(settings.social_email || ''),
          extra: Array.isArray(settings.home_social_extra)
            ? (settings.home_social_extra as Array<{ label: string; url: string }>)
            : [],
        },
        links: linkRows.map((l) => ({
          id: l.id,
          name: l.name,
          url: l.url,
          avatar: l.avatar || '',
          description: l.description || '',
        })),
        stats: {
          article_count: Number(articleCntRows[0]?.cnt || 0),
          note_count: Number(noteCntRows[0]?.cnt || 0),
          project_count: Number(projectCntRows[0]?.cnt || 0),
        },
        recent_posts: postRows.map((p) => ({
          id: p.id,
          title: p.title,
          slug: p.slug,
          summary: p.summary || '',
          cover: p.cover || '',
          published_at: p.published_at ? String(p.published_at) : null,
        })),
        recent_notes: noteRows.map((n) => noteSummary(n, false)),
        projects: projectRows.map((p) => {
          const s = serializeProject(p);
          delete s.status;
          return s;
        }),
      };

      summaryCache = summary;
      summaryCacheAt = Date.now();
      return ok(reply, summary);
    } catch (err) {
      logger.error({ err }, 'GET /home/summary failed');
      return reply.code(500).send({ code: 1, message: '获取主页摘要失败', data: null });
    }
  });
};
