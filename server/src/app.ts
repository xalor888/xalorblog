import fs from 'node:fs/promises';
import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import { env } from './env.js';
import { logger } from './logger.js';
import { configureAntiSpam } from './services/antiSpam.js';
import { isSearchBot, verifyCrawlerIp } from './services/crawlerVerify.js';
import { verifyRequestSignature, verifyTicket } from './services/pass.js';
import { isBanned, recordMiss, report } from './services/reputation.js';
import { getCustomWords, getSecurityConfig, isAllowedText } from './services/securitySettings.js';
import { MAX_UPLOAD_BYTES } from './services/uploads.js';
import { evaluateRequestWaf } from './services/wafEngine.js';
import { healthRoutes } from './routes/health.js';
import { antiRoutes } from './routes/anti.js';
import { homeRoutes } from './routes/home.js';
import { articleRoutes } from './routes/articles.js';
import { noteRoutes } from './routes/notes.js';
import { projectRoutes } from './routes/projects.js';
import { categoryRoutes, tagRoutes } from './routes/taxonomy.js';
import { commentRoutes } from './routes/comments.js';
import { linkRoutes, messageRoutes } from './routes/community.js';
import { statsRoutes } from './routes/stats.js';
import { settingsRoutes } from './routes/settings.js';
import { aiPublicRoutes } from './routes/ai.js';
import { feedRoutes } from './routes/feed.js';
import { shareRoutes } from './routes/share.js';
import { hitokotoRoutes } from './routes/hitokoto.js';
import { authRoutes } from './routes/auth.js';
import { adminRoutes } from './routes/admin/index.js';

const GATE_SKIP = ['/anti', '/health', '/rss.xml', '/sitemap.xml', '/robots.txt', '/share', '/share-page', '/home/summary'];
const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const ALLOWED_METHODS = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']);

function matchesPathSegment(urlPath: string, prefix: string): boolean {
  const clean = prefix.endsWith('/') ? prefix.slice(0, -1) : prefix;
  return urlPath === clean || urlPath.startsWith(`${clean}/`);
}

export async function buildApp(): Promise<FastifyInstance> {
  configureAntiSpam({ getCustomWords, isAllowedText });
  await fs.mkdir(env.uploadDir, { recursive: true });

  const app = Fastify({
    logger: false,
    trustProxy: env.trustProxy,
    bodyLimit: 2 * 1024 * 1024,
    requestTimeout: 30_000,
    routerOptions: { ignoreTrailingSlash: true },
  });

  await app.register(helmet, {
    contentSecurityPolicy: false, // 页面级 CSP 由前端 HTML & Nginx 下发；API 单独设 no-store
    crossOriginResourcePolicy: { policy: 'same-origin' },
  });

  await app.register(cors, {
    origin: (origin, cb) => {
      if (!origin) return cb(null, true);
      if (env.corsOrigins.includes(origin) || !env.isProd && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) {
        return cb(null, true);
      }
      cb(new Error('不允许的跨域来源'), false);
    },
    credentials: true,
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'X-Fp',
      'X-Pass',
      'X-Sig',
      'X-Timestamp',
      'X-Nonce',
      'X-Hp-Field',
    ],
  });

  await app.register(rateLimit, {
    global: true,
    max: 180,
    timeWindow: '1 minute',
    errorResponseBuilder: (_req, ctx) => ({
      code: 1,
      message: `请求过于频繁，请 ${Math.ceil(ctx.ttl / 1000)} 秒后再试`,
      data: null,
    }),
  });

  await app.register(multipart, {
    limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 },
  });

  // 静态上传目录（强安全头防 SVG/HTML 嗅探执行）
  await app.register(fastifyStatic, {
    root: env.uploadDir,
    prefix: '/uploads/',
    decorateReply: false,
    setHeaders: (res) => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; sandbox");
      res.setHeader('Cache-Control', 'public, max-age=2592000, immutable');
    },
  });

  const api = env.apiPrefix;

  // 全局前置安全链：方法白名单 -> Host 校验 -> IP 封禁 -> WAF -> API no-store & 闸门
  app.addHook('onRequest', async (req, reply) => {
    if (!ALLOWED_METHODS.has(req.method)) {
      return reply.code(405).send({ code: 1, message: '方法不允许', data: null });
    }
    const host = String(req.headers.host || '').split(':')[0].toLowerCase();
    if (env.isProd && host && !env.allowedHosts.includes(host)) {
      return reply.code(403).send({ code: 1, message: '访问被拒绝', data: null });
    }
    const urlPath = req.url.split('?')[0];
    if (isBanned(req.ip) && !matchesPathSegment(urlPath, '/health') && !matchesPathSegment(urlPath, `${api}/health`)) {
      return reply.code(403).send({ code: 1, message: '访问被拒绝', data: null });
    }
    if (urlPath.startsWith(api)) {
      reply.header('Cache-Control', 'no-store');
      reply.header('X-Content-Type-Options', 'nosniff');
    }
  });

  // WAF + Fetch Metadata + PoW 票据/签名闸门（Body 解析后执行）
  app.addHook('preHandler', async (req, reply) => {
    const urlPath = req.url.split('?')[0];
    if (urlPath.startsWith('/uploads/') || matchesPathSegment(urlPath, '/health') || matchesPathSegment(urlPath, `${api}/health`)) {
      return;
    }

    // 1. WAF 异常评分制
    const wafVerdict = evaluateRequestWaf(
      {
        path: urlPath,
        query: req.query as Record<string, unknown>,
        headers: req.headers,
        body: req.body,
      },
      getSecurityConfig(),
    );
    if (wafVerdict.blocked) {
      report(req.ip, 'waf', `${wafVerdict.reason} ${urlPath}`);
      return reply.code(403).send({ code: 1, message: '访问被拒绝', data: null });
    }

    if (!urlPath.startsWith(api)) return;
    if (req.method === 'OPTIONS') return;

    const subPath = urlPath.slice(api.length) || '/';
    if (GATE_SKIP.some((p) => matchesPathSegment(subPath, p))) {
      return;
    }

    // 2. Fetch Metadata 跨站写防护
    if (WRITE_METHODS.has(req.method)) {
      const sfs = String(req.headers['sec-fetch-site'] || '').toLowerCase();
      if (sfs === 'cross-site') {
        return reply.code(403).send({ code: 1, message: '跨站请求被拒绝', data: null });
      }
    }

    // 3. 搜索引擎爬虫只读放行（FCrDNS fail-closed）
    if (req.method === 'GET' && isSearchBot(req.headers['user-agent'])) {
      const check = await verifyCrawlerIp(req.ip, req.headers['user-agent']);
      if (check.ok) return;
      report(req.ip, 'waf', `FAKE-CRAWLER ${subPath}`);
      return reply.code(403).send({ code: 1, message: '访问被拒绝', data: null });
    }

    // 4. 空 UA 拒绝（测试环境注入跳过仅在显式无 UA 需求外严格）
    if (!req.headers['user-agent']) {
      return reply.code(403).send({ code: 1, message: '访问被拒绝', data: null });
    }

    // 5. PoW 票据 + X-Sig HMAC 签名 + 一次性 nonce
    const ticket = verifyTicket(req.headers);
    if (!ticket.ok) {
      return reply.code(403).send({ code: 1, message: '访问被拒绝', data: null, errorCode: 'TICKET_INVALID' });
    }
    const sig = verifyRequestSignature(req.method, urlPath, req.headers);
    if (!sig.ok) {
      return reply.code(403).send({ code: 1, message: '访问被拒绝', data: null, errorCode: 'SIG_INVALID' });
    }
  });

  // 根路径健康与 SEO 别名
  await app.register(healthRoutes, { prefix: '/health' });
  app.get('/.well-known/security.txt', async (_req, reply) => {
    reply.header('Content-Type', 'text/plain; charset=utf-8');
    return [
      '# Xalor的小站 Security Policy',
      `Expires: ${new Date(Date.now() + 365 * 86_400_000).toISOString()}`,
      'Preferred-Languages: zh-CN, en',
      '',
    ].join('\n');
  });

  // API 路由注册
  await app.register(healthRoutes, { prefix: `${api}/health` });
  await app.register(antiRoutes, { prefix: `${api}/anti` });
  await app.register(homeRoutes, { prefix: `${api}/home` });
  await app.register(articleRoutes, { prefix: `${api}/articles` });
  await app.register(noteRoutes, { prefix: `${api}/notes` });
  await app.register(projectRoutes, { prefix: `${api}/projects` });
  await app.register(categoryRoutes, { prefix: `${api}/categories` });
  await app.register(tagRoutes, { prefix: `${api}/tags` });
  await app.register(commentRoutes, { prefix: `${api}/comments` });
  await app.register(messageRoutes, { prefix: `${api}/messages` });
  await app.register(linkRoutes, { prefix: `${api}/links` });
  await app.register(statsRoutes, { prefix: `${api}/stats` });
  await app.register(settingsRoutes, { prefix: `${api}/settings` });
  await app.register(aiPublicRoutes, { prefix: `${api}/ai` });
  await app.register(hitokotoRoutes, { prefix: `${api}/hitokoto` });
  await app.register(authRoutes, { prefix: `${api}/auth` });
  await app.register(feedRoutes, { prefix: api });
  await app.register(shareRoutes, { prefix: api });
  await app.register(adminRoutes, { prefix: `${api}/${env.adminPath}` });

  // 根路径 sitemap / rss 便捷访问
  await app.register(feedRoutes);

  // 根路径分享页 /share/:slug：服务端渲染 OG 元信息，供社交平台抓取（nginx 把 /share/ 反代到后端）
  await app.register(shareRoutes);

  // 统一 404（与 403 同形，防接口探测）
  app.setNotFoundHandler(async (req, reply) => {
    reply.header('Cache-Control', 'no-store');
    recordMiss(req.ip, req.url.split('?')[0]);
    return reply.code(404).send({ code: 1, message: '访问被拒绝', data: null });
  });

  // 统一脱敏错误处理
  app.setErrorHandler(async (err, req, reply) => {
    const fErr = err as { statusCode?: number; code?: string; message?: string };
    if (fErr.message === '不允许的跨域来源') {
      logger.warn({ origin: req.headers.origin }, 'CORS origin rejected');
      return reply.code(403).send({ code: 1, message: '不允许的跨域来源', data: null });
    }
    if (fErr.code === 'FST_REQ_FILE_TOO_LARGE') {
      return reply.code(400).send({ code: 1, message: '文件大小超过 5MB 限制', data: null });
    }
    if (fErr.statusCode && fErr.statusCode >= 400 && fErr.statusCode < 500) {
      return reply.code(fErr.statusCode).send({ code: 1, message: fErr.message || '请求不合法', data: null });
    }
    logger.error({ err, rid: req.id, url: req.url }, 'Unhandled server error');
    return reply.code(500).send({ code: 1, message: '服务器开小差了，请稍后再试', data: null });
  });

  return app;
}
