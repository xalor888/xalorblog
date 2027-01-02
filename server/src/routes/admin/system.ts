import net from 'node:net';
import type { FastifyPluginAsync } from 'fastify';
import { and, asc, count, desc, eq, gte, like, sql } from 'drizzle-orm';
import { safeCover, safeUrl, slugify } from '@xalor/shared';
import { getDb, schema } from '../../db/client.js';
import { logger } from '../../logger.js';
import {
  cancelPendingAdminAction,
  executePendingAdminAction,
  runAdminAgent,
  runBatchModerationPending,
} from '../../services/adminAgent.js';
import { chatOnce, moderateContent, recordAiUsage, resolveAiConfig } from '../../services/aiService.js';
import { clampDays, localDateStr } from '../../services/datetime.js';
import { sendNotify, smtpReady } from '../../services/notifyMail.js';
import { banIp, listActiveBans, unbanIp } from '../../services/reputation.js';
import { fail, ok } from '../../services/response.js';
import { cleanLine, cleanMarkdown, cleanText } from '../../services/sanitize.js';
import { getSecurityConfig, isIpTrusted, reloadSecurityConfig, saveSecurityConfig, type SecurityConfig } from '../../services/securitySettings.js';
import { getAllSettings, saveSettings, SECRET_KEY_RE, stripSecretSettings } from '../../services/settings.js';
import { deleteUploadFile, listUploadFiles, saveUploadedImage } from '../../services/uploads.js';
import { evaluateRequestWaf } from '../../services/wafEngine.js';
import { RULE_INDEX } from '../../services/wafRules.js';
import { invalidateHomeSummaryCache } from '../home.js';
import { invalidateStatsCaches } from '../stats.js';

const dashboardCache = new Map<number, { data: unknown; at: number }>();
const ORPHAN_GRACE_MS = 10 * 60_000;

function collectUploadRefs(text: unknown, out: Set<string>): void {
  if (typeof text !== 'string' || !text.includes('/uploads/')) return;
  const re = /\/uploads\/(?:ai\/)?[A-Za-z0-9._-]+/g;
  for (const m of text.matchAll(re)) {
    out.add(m[0]);
    try {
      out.add(decodeURI(m[0]));
    } catch {
      /* ignore malformed */
    }
  }
}

export const adminSystemRoutes: FastifyPluginAsync = async (app) => {
  // ---------- 仪表盘（按 days 短时缓存 + 权威 today_pv/uv） ----------
  app.get<{ Querystring: { days?: string } }>('/stats/dashboard', async (req, reply) => {
    const days = clampDays(req.query.days, 14, 1, 90);
    const cached = dashboardCache.get(days);
    if (cached && Date.now() - cached.at < 20_000) {
      return ok(reply, cached.data);
    }
    const db = getDb();
    const today = localDateStr();
    const since = new Date(Date.now() - (days - 1) * 86_400_000);
    const [
      articlesAgg,
      notesAgg,
      projectsAgg,
      pendingComments,
      pendingMessages,
      pendingLinks,
      totalVisits,
      todayVisit,
      trend,
    ] = await Promise.all([
      db.select({ cnt: count() }).from(schema.articles),
      db.select({ cnt: count() }).from(schema.notes),
      db.select({ cnt: count() }).from(schema.projects),
      db.select({ cnt: count() }).from(schema.comments).where(eq(schema.comments.status, 'pending')),
      db.select({ cnt: count() }).from(schema.messages).where(eq(schema.messages.status, 'pending')),
      db.select({ cnt: count() }).from(schema.links).where(eq(schema.links.status, 'pending')),
      db
        .select({
          total_pv: sql<number>`COALESCE(SUM(${schema.visits.pv}), 0)`,
          total_uv: sql<number>`COALESCE(SUM(${schema.visits.uv}), 0)`,
        })
        .from(schema.visits),
      db.select().from(schema.visits).where(eq(schema.visits.day, today)).limit(1),
      db
        .select()
        .from(schema.visits)
        .where(gte(schema.visits.day, localDateStr(since)))
        .orderBy(schema.visits.day),
    ]);

    const articlesCount = Number(articlesAgg[0]?.cnt || 0);
    const notesCount = Number(notesAgg[0]?.cnt || 0);
    const projectsCount = Number(projectsAgg[0]?.cnt || 0);
    const trendList = trend.map((t) => ({ day: String(t.day), pv: Number(t.pv || 0), uv: Number(t.uv || 0) }));

    const data = {
      days,
      totals: {
        articles: articlesCount,
        notes: notesCount,
        projects: projectsCount,
      },
      articles: articlesCount,
      notes: notesCount,
      projects: projectsCount,
      pending: {
        comments: Number(pendingComments[0]?.cnt || 0),
        messages: Number(pendingMessages[0]?.cnt || 0),
        links: Number(pendingLinks[0]?.cnt || 0),
      },
      visits: trendList,
      trend: trendList,
      total_pv: Number(totalVisits[0]?.total_pv || 0),
      total_uv: Number(totalVisits[0]?.total_uv || 0),
      today_visit: {
        day: today,
        pv: Number(todayVisit[0]?.pv || 0),
        uv: Number(todayVisit[0]?.uv || 0),
      },
      active_bans: listActiveBans().length,
      smtp_ready: smtpReady(),
    };
    if (dashboardCache.size > 30) {
      const oldest = dashboardCache.keys().next().value;
      if (oldest !== undefined) dashboardCache.delete(oldest);
    }
    dashboardCache.set(days, { data, at: Date.now() });
    return ok(reply, data);
  });

  // ---------- 站点设置（保存返回 saved + rejected，不静默丢弃非法值） ----------
  app.get('/settings/admin', async (_req, reply) => {
    const raw = await getAllSettings();
    const masked: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(raw)) {
      if (SECRET_KEY_RE.test(k)) masked[k] = v ? '********' : '';
      else masked[k] = v;
    }
    return ok(reply, masked);
  });

  app.put<{ Body: Record<string, unknown> }>('/settings', async (req, reply) => {
    const result = await saveSettings(req.body || {});
    invalidateHomeSummaryCache();
    invalidateStatsCaches();
    dashboardCache.clear();
    return ok(
      reply,
      result,
      result.rejected.length
        ? `已保存 ${result.saved.length} 项，跳过 ${result.rejected.length} 项非法配置`
        : '设置已保存',
    );
  });

  app.get('/settings/export', async (_req, reply) => {
    const db = getDb();
    const [rawSettings, categories, tags, articles, articleTags, notes, projects, links] = await Promise.all([
      getAllSettings(),
      db.select().from(schema.categories),
      db.select().from(schema.tags),
      db.select().from(schema.articles),
      db.select().from(schema.articleTags),
      db.select().from(schema.notes),
      db.select().from(schema.projects),
      db.select().from(schema.links),
    ]);
    const tagById = new Map(tags.map((t) => [t.id, t.name]));
    const tagsByArticle = new Map<number, string[]>();
    for (const rel of articleTags) {
      const name = tagById.get(rel.tag_id);
      if (!name) continue;
      const arr = tagsByArticle.get(rel.article_id) || [];
      arr.push(name);
      tagsByArticle.set(rel.article_id, arr);
    }
    return ok(reply, {
      version: 2,
      exported_at: new Date().toISOString(),
      settings: stripSecretSettings(rawSettings),
      categories,
      tags,
      articles: articles.map((a) => ({ ...a, tags: tagsByArticle.get(a.id) || [] })),
      notes,
      projects,
      links,
    });
  });

  app.post<{ Body: Record<string, unknown> }>('/settings/import', async (req, reply) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : null) as Record<string, unknown> | null;
    if (!body) return fail(reply, '备份内容必须是 JSON 对象', 400);

    const db = getDb();
    const hasStructured = ['settings', 'categories', 'tags', 'articles', 'notes', 'projects', 'links'].some((k) =>
      Object.prototype.hasOwnProperty.call(body, k),
    );
    const settingsInput = hasStructured
      ? (body.settings && typeof body.settings === 'object' ? (body.settings as Record<string, unknown>) : null)
      : body;

    const summary = {
      settings: settingsInput ? await saveSettings(settingsInput) : { saved: [] as string[], rejected: [] as Array<{ key: string; reason: string }> },
      categories: 0,
      tags: 0,
      articles: 0,
      notes: 0,
      projects: 0,
      links: 0,
    };

    if (Array.isArray(body.categories)) {
      for (const raw of body.categories.slice(0, 100)) {
        if (!raw || typeof raw !== 'object') continue;
        const r = raw as Record<string, unknown>;
        const name = cleanLine(r.name, 50);
        if (!name) continue;
        const slug = slugify(String(r.slug || name), 'cat');
        await db
          .insert(schema.categories)
          .ignore()
          .values({
            name,
            slug,
            description: cleanText(r.description || '', 255),
            color: /^#[0-9a-f]{3,6}$/i.test(String(r.color || '')) ? String(r.color) : '#e4573d',
            sort: Number(r.sort) || 0,
          });
        summary.categories++;
      }
    }

    if (Array.isArray(body.tags)) {
      for (const raw of body.tags.slice(0, 300)) {
        if (!raw || typeof raw !== 'object') continue;
        const r = raw as Record<string, unknown>;
        const name = cleanLine(r.name, 50);
        if (!name) continue;
        await db
          .insert(schema.tags)
          .ignore()
          .values({ name, slug: slugify(String(r.slug || name), 'tag') });
        summary.tags++;
      }
    }

    if (Array.isArray(body.articles)) {
      for (const raw of body.articles.slice(0, 100)) {
        if (!raw || typeof raw !== 'object') continue;
        const r = raw as Record<string, unknown>;
        const title = cleanLine(r.title, 200);
        const content = cleanMarkdown(r.content);
        if (!title || !content) continue;
        const slug = `${slugify(String(r.slug || title), 'post')}-${Date.now().toString(36).slice(-4)}`;
        await db
          .insert(schema.articles)
          .ignore()
          .values({
            title,
            slug,
            summary: cleanText(r.summary || '', 500),
            content,
            cover: safeCover(String(r.cover || '')),
            status: r.status === 'published' ? 'published' : 'draft',
            published_at: r.status === 'published' ? new Date() : null,
          });
        summary.articles++;
      }
    }

    if (Array.isArray(body.notes)) {
      for (const raw of body.notes.slice(0, 200)) {
        if (!raw || typeof raw !== 'object') continue;
        const r = raw as Record<string, unknown>;
        const content = cleanMarkdown(r.content, 50_000);
        if (!content) continue;
        const imgs = Array.isArray(r.images)
          ? r.images.map((u) => safeCover(String(u ?? ''))).filter(Boolean).slice(0, 9)
          : [];
        await db.insert(schema.notes).values({
          content,
          images: JSON.stringify(imgs),
          excerpt: cleanText(r.excerpt || '', 500),
          mood: cleanLine(r.mood || '', 40),
          location: cleanLine(r.location || '', 80),
          is_pinned: Boolean(r.is_pinned),
          status: r.status === 'published' ? 'published' : 'draft',
          published_at: r.status === 'published' ? new Date() : null,
        });
        summary.notes++;
      }
    }

    if (Array.isArray(body.projects)) {
      for (const raw of body.projects.slice(0, 50)) {
        if (!raw || typeof raw !== 'object') continue;
        const r = raw as Record<string, unknown>;
        const title = cleanLine(r.title, 120);
        if (!title) continue;
        const slug = `${slugify(String(r.slug || title), 'project')}-${Date.now().toString(36).slice(-4)}`;
        const tech = Array.isArray(r.tech_stack) ? r.tech_stack.map((t) => cleanLine(t, 40)).filter(Boolean) : [];
        const highlights = Array.isArray(r.highlights) ? r.highlights.map((h) => cleanLine(h, 160)).filter(Boolean) : [];
        await db
          .insert(schema.projects)
          .ignore()
          .values({
            slug,
            title,
            tagline: cleanLine(r.tagline || '', 200),
            description: cleanText(r.description || '', 5000),
            tech_stack: JSON.stringify(tech),
            highlights: JSON.stringify(highlights),
            cover: safeCover(String(r.cover || '')),
            demo_url: r.demo_url ? safeUrl(r.demo_url, 500) : '',
            repo_url: r.repo_url ? safeUrl(r.repo_url, 500) : '',
            status: r.status === 'draft' ? 'draft' : 'published',
            sort: Number(r.sort) || 0,
          });
        summary.projects++;
      }
    }

    if (Array.isArray(body.links)) {
      for (const raw of body.links.slice(0, 100)) {
        if (!raw || typeof raw !== 'object') continue;
        const r = raw as Record<string, unknown>;
        const name = cleanLine(r.name, 80);
        const url = safeUrl(r.url, 300);
        if (!name || !url) continue;
        await db.insert(schema.links).values({
          name,
          url,
          avatar: safeCover(String(r.avatar || '')),
          description: cleanText(r.description || '', 200),
          email: '',
          status: r.status === 'approved' ? 'approved' : r.status === 'rejected' ? 'rejected' : 'pending',
          sort: Number(r.sort) || 0,
        });
        summary.links++;
      }
    }

    invalidateHomeSummaryCache();
    invalidateStatsCaches();
    dashboardCache.clear();
    return ok(reply, summary, '备份已导入');
  });

  app.post('/settings/test-mail', async (_req, reply) => {
    const sent = await sendNotify('Xalor Blog 邮件测试', `这是一封测试邮件（${new Date().toISOString()}）`);
    return sent ? ok(reply, { sent: true }, '测试邮件已发送') : fail(reply, '邮件发送失败，请检查 SMTP 配置与服务端日志', 500);
  });

  // ---------- 审计日志 ----------
  app.get<{ Querystring: { page?: string; pageSize?: string } }>('/audit/logs', async (req, reply) => {
    const db = getDb();
    const page = Math.max(1, Number(req.query.page) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize) || 30));
    const [{ cnt }] = await db.select({ cnt: count() }).from(schema.auditLogs);
    const total = Number(cnt || 0);
    const rows = await db
      .select()
      .from(schema.auditLogs)
      .orderBy(desc(schema.auditLogs.created_at))
      .limit(pageSize)
      .offset((page - 1) * pageSize);
    return ok(reply, {
      items: rows,
      total,
      list: rows,
      pagination: { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) },
    });
  });

  app.delete<{ Body: { confirm?: unknown } }>('/audit/logs', async (req, reply) => {
    if (req.body?.confirm !== true) {
      return fail(reply, '清空审计日志必须传入 confirm: true', 400, 'CONFIRM_REQUIRED');
    }
    await getDb().delete(schema.auditLogs);
    return ok(reply, null, '审计日志已清空');
  });

  // ---------- 上传文件管理（异步 + 含 /uploads/ai/ + 孤儿清理） ----------
  app.post('/upload', async (req, reply) => {
    try {
      const part = await req.file();
      if (!part) return fail(reply, '请选择图片文件');
      const buf = await part.toBuffer();
      const saved = await saveUploadedImage(buf);
      return ok(reply, saved, '上传成功', 201);
    } catch (err) {
      return fail(reply, (err as Error).message || '上传失败', 400);
    }
  });

  app.get('/uploads/list', async (_req, reply) => {
    const files = await listUploadFiles();
    return ok(reply, files);
  });

  app.post('/uploads/cleanup-orphans', async (_req, reply) => {
    const db = getDb();
    const [files, articles, notes, projects, links, settings, users, drafts] = await Promise.all([
      listUploadFiles(),
      db.select({ cover: schema.articles.cover, content: schema.articles.content }).from(schema.articles),
      db.select({ images: schema.notes.images, content: schema.notes.content }).from(schema.notes),
      db.select({ cover: schema.projects.cover, description: schema.projects.description }).from(schema.projects),
      db.select({ avatar: schema.links.avatar }).from(schema.links),
      db.select({ value: schema.settings.value }).from(schema.settings),
      db.select({ avatar: schema.users.avatar }).from(schema.users),
      db.select({ cover: schema.articleDrafts.cover, content: schema.articleDrafts.content }).from(schema.articleDrafts),
    ]);

    const referenced = new Set<string>();
    for (const a of articles) {
      collectUploadRefs(a.cover, referenced);
      collectUploadRefs(a.content, referenced);
    }
    for (const n of notes) {
      collectUploadRefs(n.images, referenced);
      collectUploadRefs(n.content, referenced);
    }
    for (const p of projects) {
      collectUploadRefs(p.cover, referenced);
      collectUploadRefs(p.description, referenced);
    }
    for (const l of links) collectUploadRefs(l.avatar, referenced);
    for (const s of settings) collectUploadRefs(s.value, referenced);
    for (const u of users) collectUploadRefs(u.avatar, referenced);
    for (const d of drafts) {
      collectUploadRefs(d.cover, referenced);
      collectUploadRefs(d.content, referenced);
    }

    const now = Date.now();
    const removedFiles: string[] = [];
    for (const f of files) {
      if (referenced.has(f.url)) continue;
      const ageMs = now - new Date(f.mtime).getTime();
      if (Number.isFinite(ageMs) && ageMs < ORPHAN_GRACE_MS) continue;
      if (await deleteUploadFile(f.rel)) removedFiles.push(f.rel);
    }
    return ok(
      reply,
      { removed: removedFiles.length, kept: files.length - removedFiles.length, files: removedFiles },
      `已清理 ${removedFiles.length} 个未引用文件`,
    );
  });

  app.delete<{ Params: { '*': string } }>('/uploads/*', async (req, reply) => {
    const rel = req.params['*'] || '';
    const deleted = await deleteUploadFile(rel);
    return deleted ? ok(reply, null, '已删除') : fail(reply, '文件不存在或路径非法', 404);
  });

  // ---------- 安全中心（DB 故障显式返回 503，绝不伪装空数组） ----------
  app.get('/security', async (_req, reply) => {
    await reloadSecurityConfig();
    return ok(reply, {
      config: getSecurityConfig(),
      bans: listActiveBans(),
      rules: Object.values(RULE_INDEX),
    });
  });

  app.get('/security/config', async (_req, reply) => {
    await reloadSecurityConfig();
    return ok(reply, getSecurityConfig());
  });

  app.put<{ Body: Partial<SecurityConfig> }>('/security/config', async (req, reply) => {
    try {
      const next = await saveSecurityConfig(req.body || {});
      return ok(reply, next, '安全配置已更新');
    } catch (err) {
      logger.error({ err }, 'PUT /security/config failed');
      return fail(reply, '保存安全配置失败（数据库不可用）', 503);
    }
  });

  app.post<{ Body: { ip?: string; minutes?: number; reason?: string } }>('/security/ban', async (req, reply) => {
    const ip = String(req.body?.ip || '').trim().replace(/^\[|\]$/g, '');
    if (!ip || !net.isIP(ip)) return fail(reply, 'IP 地址格式非法', 400);
    if (isIpTrusted(ip)) return fail(reply, '该 IP 在可信白名单中，无法封禁', 400);
    const minutes = Math.min(1440 * 7, Math.max(1, Math.floor(Number(req.body?.minutes) || 60)));
    await banIp(ip, minutes, String(req.body?.reason || 'manual'));
    return ok(reply, { ip, minutes }, '已封禁');
  });

  app.post<{ Body: { ip?: string } }>('/security/unban', async (req, reply) => {
    const ip = String(req.body?.ip || '').trim();
    if (!ip) return fail(reply, 'IP 不能为空');
    await unbanIp(ip);
    return ok(reply, null, '已解封');
  });

  app.get('/security/audit', async (_req, reply) => {
    try {
      const rows = await getDb()
        .select()
        .from(schema.auditLogs)
        .where(like(schema.auditLogs.action, 'SEC-EVENT%'))
        .orderBy(desc(schema.auditLogs.created_at))
        .limit(100);
      return ok(reply, rows);
    } catch (err) {
      logger.error({ err }, 'GET /security/audit failed');
      return fail(reply, '安全日志暂不可用', 503);
    }
  });

  app.post<{ Body: { path?: string; payload?: string } }>('/security/test', async (req, reply) => {
    const cfg = getSecurityConfig();
    const verdict = evaluateRequestWaf(
      { path: String(req.body?.path || '/'), body: { test: String(req.body?.payload || '') } },
      cfg,
    );
    return ok(reply, verdict);
  });

  // ---------- AI 写作、会话管理与审核测试 ----------
  app.get('/ai/status', async (_req, reply) => {
    const settings = await getAllSettings();
    const cfg = resolveAiConfig(settings);
    return ok(reply, {
      ready: cfg.ready,
      model: cfg.model,
      baseUrl: cfg.baseUrl,
      moderation: settings.ai_moderation !== false,
      llmModeration: settings.ai_llm_moderation !== false,
      webSearch: Boolean(settings.websearch_enabled),
    });
  });

  app.post('/ai/test', async (_req, reply) => {
    const started = Date.now();
    try {
      const settings = await getAllSettings();
      const cfg = resolveAiConfig(settings);
      const res = await chatOnce(cfg, [{ role: 'user', content: '只回复 OK 两个字母' }], 15_000);
      return ok(reply, { reply: res.text.slice(0, 60), model: cfg.model, latencyMs: Date.now() - started });
    } catch (err) {
      return fail(reply, (err as Error).message || 'AI 连接测试失败', 502);
    }
  });

  app.post<{ Body: { content?: string; nickname?: string; website?: string } }>('/ai/moderation/test', async (req, reply) => {
    const content = String(req.body?.content || '').trim();
    if (!content) return fail(reply, '请输入待测试文本');
    const settings = await getAllSettings();
    const verdict = await moderateContent(
      content,
      String(req.body?.nickname || '访客'),
      String(req.body?.website || ''),
      settings,
      { failClosed: true, forceLlm: Boolean(settings.ai_llm_moderation) },
    );
    return ok(reply, verdict);
  });

  app.post<{ Body: { dry_run?: boolean } }>('/ai/moderation/run-pending', async (req, reply) => {
    const settings = await getAllSettings();
    const res = await runBatchModerationPending(settings, Boolean(req.body?.dry_run));
    return ok(
      reply,
      res,
      res.checked === 0
        ? '暂无待审内容'
        : `已完成 ${res.checked} 条复核（通过 ${res.approved} / 待审 ${res.pending} / 拒绝 ${res.rejected}）`,
    );
  });

  app.post<{ Params: { id: string } }>('/ai/actions/:id/confirm', async (req, reply) => {
    const res = await executePendingAdminAction(req.params.id, req.authUser!.id);
    if (!res.ok) return fail(reply, res.note || '操作执行失败或已过期', 400, res.code);
    return ok(reply, res.data ?? null, '已执行确认操作');
  });

  app.post<{ Params: { id: string } }>('/ai/actions/:id/cancel', async (req, reply) => {
    const canceled = cancelPendingAdminAction(req.params.id, req.authUser!.id);
    return canceled ? ok(reply, { canceled: true }, '已取消操作') : fail(reply, '待确认操作不存在或已过期', 404);
  });

  app.get('/ai/sessions', async (req, reply) => {
    const userId = req.authUser!.id;
    const rows = await getDb()
      .select({
        id: schema.aiSessions.id,
        title: schema.aiSessions.title,
        message_count: schema.aiSessions.message_count,
        last_active_at: schema.aiSessions.last_active_at,
        created_at: schema.aiSessions.created_at,
      })
      .from(schema.aiSessions)
      .where(and(eq(schema.aiSessions.kind, 'admin'), eq(schema.aiSessions.user_id, userId)))
      .orderBy(desc(schema.aiSessions.last_active_at))
      .limit(50);
    return ok(reply, rows);
  });

  app.get<{ Params: { id: string } }>('/ai/sessions/:id', async (req, reply) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return fail(reply, '参数不合法');
    const db = getDb();
    const [sess] = await db
      .select()
      .from(schema.aiSessions)
      .where(and(eq(schema.aiSessions.id, id), eq(schema.aiSessions.kind, 'admin'), eq(schema.aiSessions.user_id, req.authUser!.id)))
      .limit(1);
    if (!sess) return fail(reply, '会话不存在', 404);
    const msgs = await db
      .select({ id: schema.aiMessages.id, role: schema.aiMessages.role, content: schema.aiMessages.content, meta: schema.aiMessages.meta, created_at: schema.aiMessages.created_at })
      .from(schema.aiMessages)
      .where(eq(schema.aiMessages.session_id, id))
      .orderBy(asc(schema.aiMessages.seq));
    return ok(reply, { session: sess, messages: msgs });
  });

  app.put<{ Params: { id: string }; Body: { title?: string } }>('/ai/sessions/:id/rename', async (req, reply) => {
    const id = Number(req.params.id);
    const title = cleanLine(req.body?.title || '', 80);
    if (!Number.isInteger(id) || id <= 0 || !title) return fail(reply, '参数不合法');
    await getDb()
      .update(schema.aiSessions)
      .set({ title })
      .where(and(eq(schema.aiSessions.id, id), eq(schema.aiSessions.kind, 'admin'), eq(schema.aiSessions.user_id, req.authUser!.id)));
    return ok(reply, { id, title }, '已重命名');
  });

  app.delete<{ Params: { id: string } }>('/ai/sessions/:id', async (req, reply) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return fail(reply, '参数不合法');
    await getDb()
      .delete(schema.aiSessions)
      .where(and(eq(schema.aiSessions.id, id), eq(schema.aiSessions.kind, 'admin'), eq(schema.aiSessions.user_id, req.authUser!.id)));
    return ok(reply, null, '会话已删除');
  });

  app.post<{
    Body: {
      prompt?: string;
      context?: string;
      mode?: string;
      session_id?: number | null;
      confirm_destructive?: boolean;
    };
  }>('/ai/write', async (req, reply) => {
    const prompt = String(req.body?.prompt || '').trim().slice(0, 6000);
    if (!prompt) return fail(reply, '请输入写作或操作指令');
    const context = String(req.body?.context || '').slice(0, 14_000);
    const mode = String(req.body?.mode || 'agent');
    const confirmDestructive = req.body?.confirm_destructive !== false;
    const userId = req.authUser!.id;
    const username = req.authUser!.username;
    let sessionId = req.body?.session_id ? Number(req.body.session_id) : null;

    reply.hijack();
    const raw = reply.raw;
    raw.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    const send = (obj: unknown) => {
      if (!raw.writableEnded) raw.write(`data: ${JSON.stringify(obj)}\n\n`);
    };
    const ac = new AbortController();
    raw.on('close', () => ac.abort());

    const started = Date.now();
    let result: Awaited<ReturnType<typeof runAdminAgent>> | null = null;
    try {
      const db = getDb();
      const settings = await getAllSettings();
      let history: Array<{ role: 'user' | 'assistant'; content: string }> = [];
      if (sessionId && Number.isInteger(sessionId) && sessionId > 0) {
        const [owned] = await db
          .select({ id: schema.aiSessions.id })
          .from(schema.aiSessions)
          .where(and(eq(schema.aiSessions.id, sessionId), eq(schema.aiSessions.kind, 'admin'), eq(schema.aiSessions.user_id, userId)))
          .limit(1);
        if (!owned) sessionId = null;
        else {
          const prev = await db
            .select({ role: schema.aiMessages.role, content: schema.aiMessages.content })
            .from(schema.aiMessages)
            .where(eq(schema.aiMessages.session_id, sessionId))
            .orderBy(asc(schema.aiMessages.seq));
          history = prev
            .filter((m) => m.role === 'user' || m.role === 'assistant')
            .slice(-12)
            .map((m) => ({ role: m.role as 'user' | 'assistant', content: String(m.content || '').slice(0, 3000) }));
        }
      }

      if (!sessionId) {
        const [ins] = await db.insert(schema.aiSessions).values({
          kind: 'admin',
          user_id: userId,
          title: prompt.replace(/\s+/g, ' ').slice(0, 32) || '新会话',
          message_count: 0,
          last_active_at: new Date(),
        });
        sessionId = Number(ins.insertId);
      }
      send({ type: 'session', id: sessionId });

      result = await runAdminAgent({
        prompt,
        history,
        context,
        mode,
        userId,
        username,
        settings,
        confirmDestructive,
        signal: ac.signal,
        onEvent: send,
      });

      if (result.text.trim()) {
        const nextSeqBase = history.length + 1;
        await db.insert(schema.aiMessages).values([
          { session_id: sessionId, seq: nextSeqBase, role: 'user', content: prompt },
          {
            session_id: sessionId,
            seq: nextSeqBase + 1,
            role: 'assistant',
            content: result.text,
            meta: JSON.stringify({
              mode,
              reasoning: result.reasoning ? result.reasoning.slice(0, 4000) : undefined,
              tools: result.toolsMap,
            }),
          },
        ]);
        await db
          .update(schema.aiSessions)
          .set({ message_count: nextSeqBase + 1, last_active_at: new Date() })
          .where(eq(schema.aiSessions.id, sessionId));
      }
      send({ type: 'done', sessionId, toolCalls: Object.values(result.toolsMap).reduce((a, b) => a + b, 0) });
    } catch {
      send({ type: 'error', message: 'AI Agent 执行失败，请检查配置' });
    } finally {
      if (!raw.writableEnded) raw.end();
      void recordAiUsage({
        kind: 'admin',
        sessionId,
        model: result?.model || '',
        usage: result?.usage || { prompt: 0, completion: 0, total: 0 },
        tools: result?.toolsMap,
        durationMs: Date.now() - started,
        ok: Boolean(result?.ok),
        errorCode: result?.ok ? '' : 'AI_FAILED',
      });
    }
  });

  app.get<{ Querystring: { days?: string } }>('/ai/usage', async (req, reply) => {
    const days = clampDays(req.query.days, 14, 1, 90);
    const since = new Date(Date.now() - (days - 1) * 86_400_000);
    const db = getDb();
    const [aggRows, rows] = await Promise.all([
      db
        .select({
          calls: count(),
          total_tokens: sql<number>`COALESCE(SUM(${schema.aiUsage.total_tokens}), 0)`,
          ok_calls: sql<number>`COALESCE(SUM(CASE WHEN ${schema.aiUsage.ok} = 1 THEN 1 ELSE 0 END), 0)`,
          avg_ms: sql<number>`COALESCE(AVG(${schema.aiUsage.duration_ms}), 0)`,
        })
        .from(schema.aiUsage)
        .where(gte(schema.aiUsage.created_at, since)),
      db
        .select()
        .from(schema.aiUsage)
        .where(gte(schema.aiUsage.created_at, since))
        .orderBy(desc(schema.aiUsage.created_at))
        .limit(200),
    ]);
    const agg = aggRows[0];
    const calls = Number(agg?.calls || 0);
    const totalTokens = Number(agg?.total_tokens || 0);
    const okCalls = Number(agg?.ok_calls || 0);
    const avgMs = Math.round(Number(agg?.avg_ms || 0));
    return ok(reply, {
      days,
      totals: {
        calls,
        total_tokens: totalTokens,
        ok_calls: okCalls,
        avg_ms: avgMs,
      },
      total_calls: calls,
      total_tokens: totalTokens,
      list: rows,
    });
  });
};
