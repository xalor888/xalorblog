import type { FastifyPluginAsync } from 'fastify';
import { and, eq } from 'drizzle-orm';
import { getDb, schema } from '../db/client.js';
import { getAllSettings } from '../services/settings.js';

function escHtml(s: string): string {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export const shareRoutes: FastifyPluginAsync = async (app) => {
  const renderShare = async (slug: string, reqHost: string, reply: import('fastify').FastifyReply) => {
    const db = getDb();
    const [article] = await db
      .select({
        title: schema.articles.title,
        slug: schema.articles.slug,
        summary: schema.articles.summary,
        cover: schema.articles.cover,
      })
      .from(schema.articles)
      .where(and(eq(schema.articles.slug, slug), eq(schema.articles.status, 'published')))
      .limit(1);
    const settings = await getAllSettings();
    const siteName = String(settings.site_name || 'Xalor的小站');
    const siteUrl = String(settings.site_url || `https://${reqHost}`).replace(/\/+$/, '');

    if (!article) return reply.code(404).type('text/html; charset=utf-8').send('<!doctype html><title>Not Found</title>');
    const title = escHtml(article.title);
    const desc = escHtml((article.summary || siteName).slice(0, 180));
    const target = `${siteUrl}/#/article/${encodeURIComponent(article.slug)}`;
    const imgRaw = String(article.cover || settings.og_image || '/og-image.png');
    const img = escHtml(imgRaw.startsWith('http') ? imgRaw : `${siteUrl}${imgRaw.startsWith('/') ? '' : '/'}${imgRaw}`);

    const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>${title} · ${escHtml(siteName)}</title><meta property="og:type" content="article"><meta property="og:title" content="${title}"><meta property="og:description" content="${desc}"><meta property="og:image" content="${img}"><meta property="og:url" content="${escHtml(target)}"><meta name="twitter:card" content="summary_large_image"><meta http-equiv="refresh" content="0;url=${escHtml(target)}"></head><body><a href="${escHtml(target)}">${title}</a></body></html>`;
    return reply.header('Cache-Control', 'public, max-age=600').type('text/html; charset=utf-8').send(html);
  };

  app.get<{ Params: { slug: string } }>('/share/:slug', async (req, reply) =>
    renderShare(req.params.slug, String(req.headers.host || 'localhost'), reply),
  );
  app.get<{ Querystring: { slug?: string } }>('/share-page', async (req, reply) =>
    renderShare(String(req.query.slug || ''), String(req.headers.host || 'localhost'), reply),
  );
};
