import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { desc, eq } from 'drizzle-orm';
import { getDb, schema } from '../db/client.js';
import { env } from '../env.js';
import { getAllSettings } from '../services/settings.js';
import { noteSummary } from '../services/notes.js';
import { localDateStr } from '../services/datetime.js';
import { plainText } from '../services/sanitize.js';

function escapeXml(s: string): string {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** 输出 RFC 822 时间（RSS 2.0 的 pubDate 要求）；无法解析时返回空串 */
function rssDate(input: unknown): string {
  if (!input) return '';
  const d = input instanceof Date
    ? input
    : new Date(String(input).includes('T') ? String(input) : String(input).replace(' ', 'T'));
  return Number.isNaN(d.getTime()) ? '' : d.toUTCString();
}

function isHomeHost(req: FastifyRequest): boolean {
  if (!env.homeSiteHost) return false;
  const host = String(req.headers.host || '').split(':')[0].toLowerCase();
  return host === env.homeSiteHost;
}

function resolveSiteUrl(req: FastifyRequest, settings: Record<string, unknown>, home: boolean): string {
  const configured = String(home ? settings.home_site_url : settings.site_url || '').trim().replace(/\/+$/, '');
  if (/^https?:\/\//i.test(configured)) return configured;
  const proto = String(req.headers['x-forwarded-proto'] || 'https').split(',')[0].trim();
  const host = String(req.headers.host || 'localhost').split(',')[0].trim();
  return `${proto}://${host}`;
}

export async function buildRobotsTxt(req: FastifyRequest): Promise<string> {
  const settings = await getAllSettings();
  const base = resolveSiteUrl(req, settings, isHomeHost(req));
  return ['User-agent: *', 'Allow: /', `Sitemap: ${base}/sitemap.xml`, ''].join('\n');
}

export const feedRoutes: FastifyPluginAsync = async (app) => {
  app.get('/robots.txt', async (req, reply) => {
    reply.header('Content-Type', 'text/plain; charset=utf-8');
    reply.header('Cache-Control', 'public, max-age=3600');
    reply.header('Vary', 'Host');
    return buildRobotsTxt(req);
  });

  app.get('/sitemap.xml', async (req, reply) => {
    const home = isHomeHost(req);
    const settings = await getAllSettings();
    const base = resolveSiteUrl(req, settings, home);
    const db = getDb();
    const urls: Array<{ loc: string; lastmod?: string }> = [{ loc: `${base}/` }];

    if (home) {
      urls.push({ loc: `${base}/#/notes` }, { loc: `${base}/#/card` });
      const rows = await db
        .select({ id: schema.notes.id, updated_at: schema.notes.updated_at })
        .from(schema.notes)
        .where(eq(schema.notes.status, 'published'))
        .orderBy(desc(schema.notes.published_at))
        .limit(200);
      for (const r of rows) {
        const lastmod = r.updated_at instanceof Date ? localDateStr(r.updated_at) : (r.updated_at ? String(r.updated_at).slice(0, 10) : undefined);
        urls.push({ loc: `${base}/#/notes/${r.id}`, lastmod });
      }
    } else {
      urls.push({ loc: `${base}/#/articles` }, { loc: `${base}/#/archive` }, { loc: `${base}/#/tags` }, { loc: `${base}/#/about` });
      const rows = await db
        .select({ slug: schema.articles.slug, updated_at: schema.articles.updated_at })
        .from(schema.articles)
        .where(eq(schema.articles.status, 'published'))
        .orderBy(desc(schema.articles.published_at))
        .limit(500);
      for (const r of rows) {
        const lastmod = r.updated_at instanceof Date ? localDateStr(r.updated_at) : (r.updated_at ? String(r.updated_at).slice(0, 10) : undefined);
        urls.push({
          loc: `${base}/#/article/${encodeURIComponent(r.slug)}`,
          lastmod,
        });
      }
    }

    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
      .map((u) => `  <url><loc>${escapeXml(u.loc)}</loc>${u.lastmod ? `<lastmod>${escapeXml(u.lastmod)}</lastmod>` : ''}</url>`)
      .join('\n')}\n</urlset>`;
    reply.header('Content-Type', 'application/xml; charset=utf-8');
    reply.header('Cache-Control', 'public, max-age=1800');
    reply.header('Vary', 'Host');
    return xml;
  });

  app.get('/rss.xml', async (req, reply) => {
    const home = isHomeHost(req);
    const settings = await getAllSettings();
    const base = resolveSiteUrl(req, settings, home);
    const siteName = String(settings.site_name || 'Xalor的小站');
    const siteDesc = String(settings.site_desc || '');
    const db = getDb();
    const full = Boolean(settings.rss_full_content);

    const items: string[] = [];
    if (home) {
      const rows = await db
        .select()
        .from(schema.notes)
        .where(eq(schema.notes.status, 'published'))
        .orderBy(desc(schema.notes.published_at))
        .limit(30);
      for (const r of rows) {
        const s = noteSummary(r);
        const link = `${base}/#/notes/${r.id}`;
        const pub = rssDate(r.published_at || r.created_at);
        items.push(
          `<item><title>${escapeXml(s.excerpt.slice(0, 40) || `手记 #${r.id}`)}</title><link>${escapeXml(link)}</link><guid>${escapeXml(link)}</guid>${pub ? `<pubDate>${escapeXml(pub)}</pubDate>` : ''}<description>${escapeXml(s.excerpt)}</description></item>`,
        );
      }
    } else {
      const rows = await db
        .select()
        .from(schema.articles)
        .where(eq(schema.articles.status, 'published'))
        .orderBy(desc(schema.articles.published_at))
        .limit(30);
      for (const r of rows) {
        const link = `${base}/#/article/${encodeURIComponent(r.slug)}`;
        const desc = full ? plainText(r.content) : r.summary || plainText(r.content).slice(0, 200);
        const pub = rssDate(r.published_at || r.created_at);
        items.push(
          `<item><title>${escapeXml(r.title)}</title><link>${escapeXml(link)}</link><guid>${escapeXml(link)}</guid>${pub ? `<pubDate>${escapeXml(pub)}</pubDate>` : ''}<description>${escapeXml(desc)}</description></item>`,
        );
      }
    }

    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0"><channel><title>${escapeXml(
      home ? `${siteName} · 手记` : siteName,
    )}</title><link>${escapeXml(base)}</link><description>${escapeXml(siteDesc)}</description><language>zh-CN</language><lastBuildDate>${new Date().toUTCString()}</lastBuildDate>${items.join('')}</channel></rss>`;
    reply.header('Content-Type', 'application/rss+xml; charset=utf-8');
    reply.header('Cache-Control', 'public, max-age=1800');
    reply.header('Vary', 'Host');
    return xml;
  });
};
