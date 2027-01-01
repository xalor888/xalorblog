import type { FastifyPluginAsync } from 'fastify';
import { count, desc, eq, gte, like, sql } from 'drizzle-orm';
import { getDb, schema } from '../../db/client.js';
import { logger } from '../../logger.js';
import { chatOnce, resolveAiConfig, streamChat } from '../../services/aiService.js';
import { localDateStr } from '../../services/datetime.js';
import { sendNotify, smtpReady } from '../../services/notifyMail.js';
import { banIp, listActiveBans, unbanIp } from '../../services/reputation.js';
import { fail, ok } from '../../services/response.js';
import { getSecurityConfig, reloadSecurityConfig, saveSecurityConfig, type SecurityConfig } from '../../services/securitySettings.js';
import { getAllSettings, saveSettings, SECRET_KEY_RE } from '../../services/settings.js';
import { deleteUploadFile, listUploadFiles, saveUploadedImage } from '../../services/uploads.js';
import { evaluateRequestWaf } from '../../services/wafEngine.js';
import { RULE_INDEX } from '../../services/wafRules.js';
import { invalidateHomeSummaryCache } from '../home.js';
import { invalidateStatsCaches } from '../stats.js';

let dashboardCache: { data: unknown; at: number } | null = null;

export const adminSystemRoutes: FastifyPluginAsync = async (app) => {
  // ---------- 仪表盘（短时缓存 + 权威 today_pv/uv） ----------
  app.get('/stats/dashboard', async (_req, reply) => {
    if (dashboardCache && Date.now() - dashboardCache.at < 20_000) {
      return ok(reply, dashboardCache.data);
    }
    const db = getDb();
    const today = localDateStr();
    const since14 = new Date(Date.now() - 13 * 86_400_000);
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
        .where(gte(schema.visits.day, localDateStr(since14)))
        .orderBy(schema.visits.day),
    ]);

    const data = {
      articles: Number(articlesAgg[0]?.cnt || 0),
      notes: Number(notesAgg[0]?.cnt || 0),
      projects: Number(projectsAgg[0]?.cnt || 0),
      pending: {
        comments: Number(pendingComments[0]?.cnt || 0),
        messages: Number(pendingMessages[0]?.cnt || 0),
        links: Number(pendingLinks[0]?.cnt || 0),
      },
      total_pv: Number(totalVisits[0]?.total_pv || 0),
      total_uv: Number(totalVisits[0]?.total_uv || 0),
      today_visit: {
        day: today,
        pv: Number(todayVisit[0]?.pv || 0),
        uv: Number(todayVisit[0]?.uv || 0),
      },
      trend: trend.map((t) => ({ day: String(t.day), pv: Number(t.pv || 0), uv: Number(t.uv || 0) })),
      active_bans: listActiveBans().length,
      smtp_ready: smtpReady(),
    };
    dashboardCache = { data, at: Date.now() };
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
    return ok(
      reply,
      result,
      result.rejected.length
        ? `已保存 ${result.saved.length} 项，跳过 ${result.rejected.length} 项非法配置`
        : '设置已保存',
    );
  });

  app.post('/settings/test-mail', async (_req, reply) => {
    const sent = await sendNotify('Xalor Blog 邮件测试', `这是一封测试邮件（${new Date().toISOString()}）`);
    return sent ? ok(reply, null, '测试邮件已发送') : fail(reply, '邮件发送失败，请检查 SMTP 配置与服务端日志', 500);
  });

  // ---------- 审计日志 ----------
  app.get<{ Querystring: { page?: string; pageSize?: string } }>('/audit/logs', async (req, reply) => {
    const db = getDb();
    const page = Math.max(1, Number(req.query.page) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize) || 30));
    const [{ cnt }] = await db.select({ cnt: count() }).from(schema.auditLogs);
    const rows = await db
      .select()
      .from(schema.auditLogs)
      .orderBy(desc(schema.auditLogs.created_at))
      .limit(pageSize)
      .offset((page - 1) * pageSize);
    return ok(reply, {
      list: rows,
      pagination: { page, pageSize, total: Number(cnt || 0), totalPages: Math.max(1, Math.ceil(Number(cnt || 0) / pageSize)) },
    });
  });

  app.delete('/audit/logs', async (_req, reply) => {
    await getDb().delete(schema.auditLogs);
    return ok(reply, null, '审计日志已清空');
  });

  // ---------- 上传文件管理（异步 + 含 /uploads/ai/） ----------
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
    const ip = String(req.body?.ip || '').trim();
    if (!ip) return fail(reply, 'IP 不能为空');
    await banIp(ip, Number(req.body?.minutes) || 60, String(req.body?.reason || 'manual'));
    return ok(reply, null, '已封禁');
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

  // ---------- AI 写作与用量 ----------
  app.get('/ai/status', async (_req, reply) => {
    const settings = await getAllSettings();
    const cfg = resolveAiConfig(settings);
    return ok(reply, { ready: cfg.ready, model: cfg.model, baseUrl: cfg.baseUrl });
  });

  app.post('/ai/test', async (_req, reply) => {
    try {
      const settings = await getAllSettings();
      const cfg = resolveAiConfig(settings);
      const res = await chatOnce(cfg, [{ role: 'user', content: '回复 OK' }], 15_000);
      return ok(reply, { reply: res.text.slice(0, 60), model: cfg.model });
    } catch (err) {
      return fail(reply, (err as Error).message || 'AI 连接测试失败', 502);
    }
  });

  app.post<{ Body: { prompt?: string; context?: string } }>('/ai/write', async (req, reply) => {
    const prompt = String(req.body?.prompt || '').trim().slice(0, 4000);
    if (!prompt) return fail(reply, '请输入写作指令');
    const context = String(req.body?.context || '').slice(0, 12_000);
    reply.hijack();
    const raw = reply.raw;
    raw.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    });
    const send = (obj: unknown) => {
      if (!raw.writableEnded) raw.write(`data: ${JSON.stringify(obj)}\n\n`);
    };
    const ac = new AbortController();
    raw.on('close', () => ac.abort());
    try {
      const settings = await getAllSettings();
      const cfg = resolveAiConfig(settings);
      await streamChat(
        cfg,
        [
          {
            role: 'system',
            content: String(settings.ai_system_prompt || '你是中文技术与人文博客的写作编辑助手。输出清晰的 Markdown。'),
          },
          ...(context ? [{ role: 'user', content: `当前正文参考：\n${context}` }] : []),
          { role: 'user', content: prompt },
        ],
        {
          signal: ac.signal,
          onChunk: (delta) => send({ type: 'text', delta }),
          onUsage: (usage) => send({ type: 'usage', usage }),
        },
      );
      send({ type: 'done' });
    } catch {
      send({ type: 'error', message: 'AI 写作失败' });
    } finally {
      if (!raw.writableEnded) raw.end();
    }
  });

  app.get('/ai/usage', async (_req, reply) => {
    const rows = await getDb()
      .select()
      .from(schema.aiUsage)
      .orderBy(desc(schema.aiUsage.created_at))
      .limit(200);
    const totalTokens = rows.reduce((s, r) => s + Number(r.total_tokens || 0), 0);
    return ok(reply, {
      total_calls: rows.length,
      total_tokens: totalTokens,
      list: rows,
    });
  });
};
