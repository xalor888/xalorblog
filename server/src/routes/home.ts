import type { FastifyPluginAsync } from 'fastify';
import { asc, count, desc, eq, sql } from 'drizzle-orm';
import { getDb, schema } from '../db/client.js';
import { ok } from '../services/response.js';
import { getAllSettings } from '../services/settings.js';
import { plainText } from '../services/sanitize.js';
import { noteSummary } from '../services/notes.js';
import { serializeProject } from '../services/projects.js';
import { calcRunningDays, localDateTimeStr } from '../services/datetime.js';
import { logger } from '../logger.js';

let summaryCache: Record<string, unknown> | null = null;
let summaryCacheAt = 0;
const SUMMARY_TTL = 60_000;

export function invalidateHomeSummaryCache(): void {
  summaryCache = null;
  summaryCacheAt = 0;
}

/** 唯一免票公开读接口：固定白名单字段，绝不包含任何密钥与手记正文 */
export const homeRoutes: FastifyPluginAsync = async (app) => {
  app.get('/summary', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (_req, reply) => {
    try {
      if (summaryCache && Date.now() - summaryCacheAt < SUMMARY_TTL) {
        return ok(reply, summaryCache);
      }
      const db = getDb();
      const [
        settings,
        linkRows,
        articleCntRows,
        noteCntRows,
        projectCntRows,
        commentCntRows,
        approvedLinkCntRows,
        visitAggRows,
        postRows,
        noteRows,
        projectRows,
      ] = await Promise.all([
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
        db.select({ cnt: count() }).from(schema.comments).where(eq(schema.comments.status, 'approved')),
        db.select({ cnt: count() }).from(schema.links).where(eq(schema.links.status, 'approved')),
        db
          .select({ total_pv: sql<number>`COALESCE(SUM(${schema.visits.pv}), 0)` })
          .from(schema.visits),
        db
          .select({
            id: schema.articles.id,
            title: schema.articles.title,
            slug: schema.articles.slug,
            summary: schema.articles.summary,
            cover: schema.articles.cover,
            views: schema.articles.views,
            published_at: schema.articles.published_at,
            category_name: schema.categories.name,
          })
          .from(schema.articles)
          .leftJoin(schema.categories, eq(schema.articles.category_id, schema.categories.id))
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

      const siteName = String(settings.site_name || 'Xalor的小站');
      const authorName = siteName.replace(/的小站$/, '').trim() || 'Xalor';
      const siteDesc = String(settings.site_desc || '');
      const avatar = String(settings.avatar || '/logo-256.webp');
      const announcement = String(settings.announcement || '');
      const footer = String(settings.footer || '');
      const icp = String(settings.icp || '');
      const homeSiteUrl = String(settings.home_site_url || '');
      const blogSiteUrl = String(settings.site_url || '');
      const sinceDate = String(settings.home_since_date || '2024-01-01');
      const runningDays = calcRunningDays(sinceDate);
      const aboutExcerpt =
        String(settings.home_about_excerpt || '').trim() ||
        plainText(settings.about_content).slice(0, 200);
      const heroStatusRaw = String(settings.home_status || 'online');
      const heroStatus = (['online', 'busy', 'away', 'offline'].includes(heroStatusRaw)
        ? heroStatusRaw
        : 'online') as 'online' | 'busy' | 'away' | 'offline';
      const socialGithub = String(settings.social_github || '');
      const socialWeibo = String(settings.social_weibo || '');
      const socialEmail = String(settings.social_email || '');
      const articleCount = Number(articleCntRows[0]?.cnt || 0);
      const noteCount = Number(noteCntRows[0]?.cnt || 0);
      const projectCount = Number(projectCntRows[0]?.cnt || 0);
      const commentCount = Number(commentCntRows[0]?.cnt || 0);
      const linkCount = Number(approvedLinkCntRows[0]?.cnt || 0);
      const totalViews = Number(visitAggRows[0]?.total_pv || 0);

      const rawTagline = String(settings.card_tagline || settings.home_hero_role || '').trim();
      const cardTagline = !rawTagline || rawTagline === 'Independent Builder · Writer' ? '学生开发者' : rawTagline;
      const rawLocation = String(settings.card_location || '').trim();
      const cardLocation = rawLocation === 'UTC+8' ? '' : rawLocation;
      const rawGreeting = String(settings.home_hero_greeting || '').trim();
      const heroGreeting = !rawGreeting || rawGreeting === "Hi, I'm" ? '你好，我是' : rawGreeting;
      const rawMotto = String(settings.card_motto || '').trim();
      const cardMotto = !rawMotto || rawMotto === 'Ancora imparo.' ? '' : rawMotto;

      const recentArticles = postRows.map((p) => ({
        id: p.id,
        title: p.title,
        slug: p.slug,
        summary: p.summary || '',
        cover: p.cover || '',
        views: Number(p.views || 0),
        category_name: p.category_name || '',
        published_at: p.published_at instanceof Date ? localDateTimeStr(p.published_at) : (p.published_at ? String(p.published_at) : null),
      }));

      const summary = {
        // 新版 HomeSummaryData (web/src/api/homePublic.ts)
        profile: {
          site_name: siteName,
          author_name: authorName,
          author_avatar: avatar,
          author_bio: aboutExcerpt,
          home_tagline: String(settings.home_hero_quote || siteDesc || ''),
          home_hero_image: String(settings.home_hero_image || ''),
          home_card_role: cardTagline,
          home_card_location: cardLocation,
          home_email: socialEmail,
          social_github: socialGithub,
          social_weibo: socialWeibo,
          social_email: socialEmail,
          social_rss: '/rss.xml',
          blog_site_url: blogSiteUrl,
          home_site_url: homeSiteUrl,
          icp,
          footer,
          about_content: aboutExcerpt,
          started_at: sinceDate,
          announcement,
        },
        recent_articles: recentArticles,
        // 兼容字段（shared HomeSummary）
        site_name: siteName,
        site_desc: siteDesc,
        avatar,
        announcement,
        icp,
        home_site_url: homeSiteUrl,
        hero: {
          greeting: heroGreeting,
          role: String(settings.home_hero_role || ''),
          quote: String(settings.home_hero_quote || ''),
          status: heroStatus,
          image: String(settings.home_hero_image || ''),
        },
        card: {
          tagline: cardTagline,
          location: cardLocation,
          email: socialEmail,
          url: homeSiteUrl || blogSiteUrl || 'https://xalor.cn',
          motto: cardMotto,
        },
        since_date: sinceDate,
        running_days: runningDays,
        about_excerpt: aboutExcerpt,
        social: {
          github: socialGithub,
          weibo: socialWeibo,
          email: socialEmail,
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
          articles: articleCount,
          notes: noteCount,
          comments: commentCount,
          links: linkCount,
          views: totalViews,
          days: runningDays,
          projects: projectCount,
          article_count: articleCount,
          note_count: noteCount,
          project_count: projectCount,
        },
        recent_posts: recentArticles,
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
