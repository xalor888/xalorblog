import type { FastifyPluginAsync } from 'fastify';
import { and, count, desc, eq, gt } from 'drizzle-orm';
import { linkSubmitSchema, messageSubmitSchema, safeCover, safeEmail, safeUrl } from '@xalor/shared';
import { getDb, schema } from '../db/client.js';
import { antiSpam } from '../services/antiSpam.js';
import { moderateContent } from '../services/aiService.js';
import { logAudit } from '../services/auditService.js';
import { getAdminNicknames, verifyAuthHeader } from '../services/authService.js';
import { localDateTimeStr } from '../services/datetime.js';
import { honeypotFieldName, verifyFormToken } from '../services/formToken.js';
import { sendNotify } from '../services/notifyMail.js';
import { report } from '../services/reputation.js';
import { fail, ok, retryAfter } from '../services/response.js';
import { cleanLine, cleanText } from '../services/sanitize.js';
import { getAllSettings } from '../services/settings.js';
import { logger } from '../logger.js';

export const messageRoutes: FastifyPluginAsync = async (app) => {
  app.get<{ Querystring: { page?: string; pageSize?: string } }>('/', async (req, reply) => {
    try {
      const db = getDb();
      const page = Math.min(10000, Math.max(1, Number(req.query.page) || 1));
      const pageSize = Math.min(50, Math.max(1, Number(req.query.pageSize) || 20));
      const [cntRows, rows, admins] = await Promise.all([
        db.select({ cnt: count() }).from(schema.messages).where(eq(schema.messages.status, 'approved')),
        db
          .select({
            id: schema.messages.id,
            nickname: schema.messages.nickname,
            content: schema.messages.content,
            reply: schema.messages.reply,
            replied_at: schema.messages.replied_at,
            created_at: schema.messages.created_at,
          })
          .from(schema.messages)
          .where(eq(schema.messages.status, 'approved'))
          .orderBy(desc(schema.messages.created_at), desc(schema.messages.id))
          .limit(pageSize)
          .offset((page - 1) * pageSize),
        getAdminNicknames(),
      ]);
      const total = Number(cntRows[0]?.cnt || 0);
      return ok(reply, {
        items: rows.map((r) => ({ ...r, is_admin: admins.has(r.nickname.trim().toLowerCase()) })),
        total,
        list: rows.map((r) => ({ ...r, is_admin: admins.has(r.nickname.trim().toLowerCase()) })),
        pagination: { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) },
      });
    } catch (err) {
      logger.error({ err }, 'GET /messages failed');
      return fail(reply, '获取留言失败', 500);
    }
  });

  app.post('/', { config: { rateLimit: { max: 6, timeWindow: '1 minute' } } }, async (req, reply) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const hpExpected = honeypotFieldName(req.headers, req.ip, '/messages');
    const hpHeader = String(req.headers['x-hp-field'] || '');
    if (body[hpExpected] || (hpHeader && body[hpHeader])) return fail(reply, '提交被拒绝', 403);
    const tokenVerdict = verifyFormToken(req.headers, body.form_token ?? body._form_token, '/messages');
    if (!tokenVerdict.ok) return fail(reply, tokenVerdict.reason || '令牌校验失败', 403);

    const parsed = messageSubmitSchema.safeParse(body);
    if (!parsed.success) return fail(reply, parsed.error.issues[0]?.message || '参数不合法');
    const cleanNickname = cleanLine(parsed.data.nickname, 50);
    const cleanContent = cleanText(parsed.data.content, 2000);
    const cleanEmail = safeEmail(parsed.data.email, 100);
    if (!cleanNickname || !cleanContent) return fail(reply, '昵称与内容不能为空');

    const admins = await getAdminNicknames();
    if (admins.has(cleanNickname.toLowerCase())) {
      const user = await verifyAuthHeader(req.headers);
      if (!user || user.role !== 'admin') return fail(reply, '该昵称已被占用', 403);
    }

    const spam = antiSpam(parsed.data.content, 1);
    if (!spam.ok) {
      report(req.ip, 'spam', 'POST /messages');
      return fail(reply, spam.reason || '内容包含不当关键词', 400);
    }

    const db = getDb();
    const since = new Date(localDateTimeStr(new Date(Date.now() - 30 * 60_000)));
    const [dup] = await db
      .select({ id: schema.messages.id })
      .from(schema.messages)
      .where(and(eq(schema.messages.ip, req.ip), eq(schema.messages.content, cleanContent), gt(schema.messages.created_at, since)))
      .limit(1);
    if (dup) {
      retryAfter(reply, 1800);
      return fail(reply, '内容重复，请勿重复提交', 429);
    }

    const settings = await getAllSettings();
    const verdict = await moderateContent(cleanContent, cleanNickname, '', settings, { failClosed: true, forceLlm: true });
    if (verdict.action === 'rejected') report(req.ip, 'spam', `AI-REJECT ${verdict.reason}`);
    const status =
      verdict.action === 'rejected'
        ? 'rejected'
        : verdict.action === 'pending'
          ? 'pending'
          : settings.message_moderation
            ? 'pending'
            : 'approved';

    await db.insert(schema.messages).values({
      nickname: cleanNickname,
      email: cleanEmail,
      content: cleanContent,
      ip: req.ip.slice(0, 64),
      status,
      ai_reason: verdict.action === 'approved' ? '' : verdict.reason.slice(0, 120),
    });

    void logAudit({
      action: 'AI-MODERATION 留言',
      detail: `verdict=${verdict.action} score=${verdict.score}`,
      ip: req.ip,
      username: cleanNickname,
    });
    void sendNotify(`新留言：${cleanNickname}`, `${cleanNickname} 留言：\n\n${cleanContent.slice(0, 300)}`);
    const published = status === 'approved';
    return ok(reply, { moderated: !published }, published ? '留言成功' : '留言已提交，审核通过后展示');
  });
};

export const linkRoutes: FastifyPluginAsync = async (app) => {
  app.get('/', async (_req, reply) => {
    try {
      const rows = await getDb()
        .select({
          id: schema.links.id,
          name: schema.links.name,
          url: schema.links.url,
          avatar: schema.links.avatar,
          description: schema.links.description,
          sort: schema.links.sort,
        })
        .from(schema.links)
        .where(eq(schema.links.status, 'approved'))
        .orderBy(desc(schema.links.sort), schema.links.id);
      return ok(reply, rows);
    } catch (err) {
      logger.error({ err }, 'GET /links failed');
      return fail(reply, '获取友链失败', 500);
    }
  });

  app.post('/', { config: { rateLimit: { max: 5, timeWindow: '1 minute' } } }, async (req, reply) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const hpExpected = honeypotFieldName(req.headers, req.ip, '/links');
    const hpHeader = String(req.headers['x-hp-field'] || '');
    if (body[hpExpected] || (hpHeader && body[hpHeader])) return fail(reply, '提交被拒绝', 403);
    const tokenVerdict = verifyFormToken(req.headers, body.form_token ?? body._form_token, '/links');
    if (!tokenVerdict.ok) return fail(reply, tokenVerdict.reason || '令牌校验失败', 403);

    const parsed = linkSubmitSchema.safeParse(body);
    if (!parsed.success) return fail(reply, parsed.error.issues[0]?.message || '参数不合法');
    const cleanName = cleanLine(parsed.data.name, 80);
    const cleanUrl = safeUrl(parsed.data.url, 300);
    const cleanAvatar = safeCover(parsed.data.avatar);
    const cleanDesc = cleanText(parsed.data.description, 200);
    const cleanEmail = safeEmail(parsed.data.email, 100);
    if (!cleanName || !cleanUrl) return fail(reply, '名称与合法网址不能为空');

    const db = getDb();
    const [existing] = await db
      .select({ id: schema.links.id, status: schema.links.status })
      .from(schema.links)
      .where(eq(schema.links.url, cleanUrl))
      .limit(1);
    if (existing?.status === 'pending') return fail(reply, '该网址的友链申请正在审核中');
    if (existing?.status === 'approved') return fail(reply, '该友链已收录，无需重复申请');

    const settings = await getAllSettings();
    const verdict = await moderateContent(`${cleanName} ${cleanDesc}`, cleanName, cleanUrl, settings, { failClosed: true });
    if (verdict.action === 'rejected') report(req.ip, 'spam', `AI-REJECT-LINK ${verdict.reason}`);

    await db.insert(schema.links).values({
      name: cleanName,
      url: cleanUrl,
      avatar: cleanAvatar,
      description: cleanDesc,
      email: cleanEmail,
      status: verdict.action === 'rejected' ? 'rejected' : 'pending',
    });
    void logAudit({
      action: 'AI-MODERATION 友链',
      detail: `verdict=${verdict.action} score=${verdict.score} reason=${verdict.reason}`.slice(0, 200),
      ip: req.ip,
      username: cleanName,
    });
    void sendNotify('新友链申请', `站点「${cleanName}」申请友链：${cleanUrl}\n描述：${cleanDesc}\nAI 结论：${verdict.action} (${verdict.reason})`);
    return ok(
      reply,
      { moderated: true, status: verdict.action === 'rejected' ? 'rejected' : 'pending' },
      verdict.action === 'rejected' ? '申请内容未通过审核规则' : '友链申请已提交，等待审核',
    );
  });
};
