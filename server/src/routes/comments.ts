import type { FastifyPluginAsync } from 'fastify';
import { and, asc, desc, eq, gt, sql } from 'drizzle-orm';
import { commentSubmitSchema, safeEmail, safeUrl } from '@xalor/shared';
import { getDb, schema } from '../db/client.js';
import { antiSpam } from '../services/antiSpam.js';
import { moderateContent } from '../services/aiService.js';
import { logAudit } from '../services/auditService.js';
import { getAdminNicknames, verifyAuthHeader } from '../services/authService.js';
import { localDateTimeStr } from '../services/datetime.js';
import { honeypotFieldName, verifyFormToken } from '../services/formToken.js';
import { sendNotify } from '../services/notifyMail.js';
import { report } from '../services/reputation.js';
import { fail, notFound, ok, retryAfter } from '../services/response.js';
import { cleanLine, cleanText } from '../services/sanitize.js';
import { getAllSettings } from '../services/settings.js';
import { logger } from '../logger.js';

const MAX_TREE_DEPTH = 10;
const likeGuard = new Map<string, number>();

interface TreeComment {
  id: number;
  parent_id: number | null;
  nickname: string;
  website: string | null;
  content: string;
  likes: number;
  created_at: unknown;
  is_admin: boolean;
  children: TreeComment[];
}

function buildCommentTree(rows: Omit<TreeComment, 'children'>[], order: 'asc' | 'desc'): TreeComment[] {
  const map = new Map<number, TreeComment>();
  const depth = new Map<number, number>();
  const roots: TreeComment[] = [];

  for (const r of rows) {
    map.set(r.id, { ...r, children: [] });
  }
  for (const r of rows) {
    const node = map.get(r.id)!;
    const parent = r.parent_id ? map.get(r.parent_id) : undefined;
    if (parent) {
      const d = (depth.get(parent.id) || 0) + 1;
      if (d <= MAX_TREE_DEPTH) {
        depth.set(node.id, d);
        parent.children.push(node);
        continue;
      }
    }
    roots.push(node);
  }
  roots.sort((a, b) => {
    const diff = new Date(String(a.created_at)).getTime() - new Date(String(b.created_at)).getTime();
    return order === 'desc' ? -diff || b.id - a.id : diff || a.id - b.id;
  });
  return roots;
}

export const commentRoutes: FastifyPluginAsync = async (app) => {
  app.get('/recent', async (_req, reply) => {
    try {
      const rows = await getDb()
        .select({
          id: schema.comments.id,
          nickname: schema.comments.nickname,
          content: schema.comments.content,
          created_at: schema.comments.created_at,
          article_slug: schema.articles.slug,
          article_title: schema.articles.title,
        })
        .from(schema.comments)
        .innerJoin(schema.articles, eq(schema.comments.article_id, schema.articles.id))
        .where(and(eq(schema.comments.status, 'approved'), eq(schema.articles.status, 'published')))
        .orderBy(desc(schema.comments.created_at), desc(schema.comments.id))
        .limit(6);
      return ok(
        reply,
        rows.map((r) => ({ ...r, content: String(r.content || '').slice(0, 60) })),
      );
    } catch (err) {
      logger.error({ err }, 'GET /comments/recent failed');
      return fail(reply, '获取最新评论失败', 500);
    }
  });

  app.get<{ Params: { articleId: string }; Querystring: { sort?: string } }>(
    '/article/:articleId',
    async (req, reply) => {
      const articleId = Number(req.params.articleId);
      if (!Number.isInteger(articleId) || articleId <= 0) return fail(reply, '参数不合法');
      const db = getDb();
      const [article] = await db
        .select({ id: schema.articles.id })
        .from(schema.articles)
        .where(and(eq(schema.articles.id, articleId), eq(schema.articles.status, 'published')))
        .limit(1);
      if (!article) return notFound(reply, '文章不存在');

      const order = req.query.sort === 'desc' || req.query.sort === 'newest' ? 'desc' : 'asc';
      const [rows, admins] = await Promise.all([
        db
          .select({
            id: schema.comments.id,
            parent_id: schema.comments.parent_id,
            nickname: schema.comments.nickname,
            website: schema.comments.website,
            content: schema.comments.content,
            likes: schema.comments.likes,
            created_at: schema.comments.created_at,
          })
          .from(schema.comments)
          .where(and(eq(schema.comments.article_id, articleId), eq(schema.comments.status, 'approved')))
          .orderBy(asc(schema.comments.created_at), asc(schema.comments.id)),
        getAdminNicknames(),
      ]);

      return ok(
        reply,
        buildCommentTree(
          rows.map((r) => ({
            ...r,
            likes: Number(r.likes || 0),
            is_admin: admins.has(r.nickname.trim().toLowerCase()),
          })),
          order,
        ),
      );
    },
  );

  app.post('/', { config: { rateLimit: { max: 6, timeWindow: '1 minute' } } }, async (req, reply) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const hpExpected = honeypotFieldName(req.headers, req.ip, '/comments');
    const hpHeader = String(req.headers['x-hp-field'] || '');
    if (body[hpExpected] || (hpHeader && body[hpHeader])) {
      return fail(reply, '提交被拒绝', 403);
    }
    const tokenVerdict = verifyFormToken(req.headers, body.form_token ?? body._form_token, '/comments');
    if (!tokenVerdict.ok) return fail(reply, tokenVerdict.reason || '令牌校验失败', 403);

    const parsed = commentSubmitSchema.safeParse(body);
    if (!parsed.success) return fail(reply, parsed.error.issues[0]?.message || '参数不合法');

    const cleanNickname = cleanLine(parsed.data.nickname, 50);
    const cleanContent = cleanText(parsed.data.content, 2000);
    const cleanEmail = safeEmail(parsed.data.email, 100);
    const cleanWebsite = safeUrl(parsed.data.website, 200);
    if (!cleanNickname || !cleanContent) return fail(reply, '昵称与内容不能为空');

    const admins = await getAdminNicknames();
    if (admins.has(cleanNickname.toLowerCase())) {
      const user = await verifyAuthHeader(req.headers);
      if (!user || user.role !== 'admin') {
        return fail(reply, '该昵称已被占用，请更换后重试', 403);
      }
    }

    const spam = antiSpam(parsed.data.content, 1);
    if (!spam.ok) {
      report(req.ip, 'spam', 'POST /comments');
      return fail(reply, spam.reason || '内容包含不当关键词', 400);
    }

    const db = getDb();
    const [article] = await db
      .select({ id: schema.articles.id, title: schema.articles.title, allow_comment: schema.articles.allow_comment })
      .from(schema.articles)
      .where(and(eq(schema.articles.id, parsed.data.article_id), eq(schema.articles.status, 'published')))
      .limit(1);
    if (!article) return notFound(reply, '文章不存在');
    if (!article.allow_comment) return fail(reply, '该文章已关闭评论');

    const since = new Date(localDateTimeStr(new Date(Date.now() - 30 * 60_000)));
    const [dup] = await db
      .select({ id: schema.comments.id })
      .from(schema.comments)
      .where(and(eq(schema.comments.ip, req.ip), eq(schema.comments.content, cleanContent), gt(schema.comments.created_at, since)))
      .limit(1);
    if (dup) {
      retryAfter(reply, 1800);
      return fail(reply, '内容重复，请勿重复提交', 429);
    }

    let finalParent: number | null = parsed.data.parent_id ?? null;
    if (finalParent) {
      const [p] = await db
        .select({ id: schema.comments.id, parent_id: schema.comments.parent_id, article_id: schema.comments.article_id })
        .from(schema.comments)
        .where(eq(schema.comments.id, finalParent))
        .limit(1);
      if (!p || p.article_id !== article.id) finalParent = null;
      else if (p.parent_id) {
        const [grand] = await db.select({ article_id: schema.comments.article_id }).from(schema.comments).where(eq(schema.comments.id, p.parent_id)).limit(1);
        finalParent = grand && grand.article_id === article.id ? p.parent_id : null;
      }
    }

    const settings = await getAllSettings();
    const verdict = await moderateContent(cleanContent, cleanNickname, cleanWebsite, settings);
    if (verdict.action === 'rejected') report(req.ip, 'spam', `AI-REJECT ${verdict.reason}`);
    const status =
      verdict.action === 'rejected'
        ? 'rejected'
        : verdict.action === 'pending'
          ? 'pending'
          : settings.comment_moderation
            ? 'pending'
            : 'approved';

    const [inserted] = await db.insert(schema.comments).values({
      article_id: article.id,
      parent_id: finalParent,
      nickname: cleanNickname,
      email: cleanEmail,
      website: cleanWebsite,
      content: cleanContent,
      ip: req.ip.slice(0, 64),
      status,
      ai_reason: verdict.action === 'approved' ? '' : verdict.reason.slice(0, 120),
    });

    void logAudit({
      action: 'AI-MODERATION 评论',
      detail: `verdict=${verdict.action} score=${verdict.score} article=${article.id}`,
      ip: req.ip,
      username: cleanNickname,
    });
    void sendNotify(
      `新评论：${cleanNickname}`,
      `${cleanNickname} 在《${article.title}》发表评论：\n\n${cleanContent.slice(0, 300)}`,
    );

    if (finalParent) {
      const [replied] = await db
        .select({ email: schema.comments.email })
        .from(schema.comments)
        .where(eq(schema.comments.id, finalParent))
        .limit(1);
      if (replied?.email && replied.email.toLowerCase() !== cleanEmail.toLowerCase()) {
        void sendNotify(
          '有人回复了你的评论',
          `${cleanNickname} 回复了你在《${article.title}》下的评论：\n\n${cleanContent.slice(0, 300)}`,
          replied.email,
        );
      }
    }

    const [created] = await db
      .select({
        id: schema.comments.id,
        parent_id: schema.comments.parent_id,
        nickname: schema.comments.nickname,
        website: schema.comments.website,
        content: schema.comments.content,
        likes: schema.comments.likes,
        created_at: schema.comments.created_at,
      })
      .from(schema.comments)
      .where(eq(schema.comments.id, Number(inserted.insertId)))
      .limit(1);

    return ok(
      reply,
      { ...created, is_admin: admins.has(cleanNickname.toLowerCase()), moderated: status !== 'approved' },
      status === 'pending' ? '评论已提交，等待审核后展示' : '评论成功',
    );
  });

  app.post<{ Params: { id: string } }>('/:id/like', async (req, reply) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return fail(reply, '参数不合法');
    const key = `${req.ip}:${id}`;
    const now = Date.now();
    if ((likeGuard.get(key) || 0) > now) {
      retryAfter(reply, 10);
      return fail(reply, '点赞太频繁了，请稍后再试', 429);
    }
    likeGuard.set(key, now + 10_000);
    if (likeGuard.size > 5000) {
      for (const [k, exp] of likeGuard) if (exp < now) likeGuard.delete(k);
    }
    const db = getDb();
    const [row] = await db
      .select({ id: schema.comments.id })
      .from(schema.comments)
      .where(and(eq(schema.comments.id, id), eq(schema.comments.status, 'approved')))
      .limit(1);
    if (!row) return notFound(reply, '评论不存在');
    await db
      .update(schema.comments)
      .set({ likes: sql`${schema.comments.likes} + 1` })
      .where(eq(schema.comments.id, id));
    const [updated] = await db.select({ likes: schema.comments.likes }).from(schema.comments).where(eq(schema.comments.id, id)).limit(1);
    return ok(reply, { likes: Number(updated?.likes || 1) });
  });
};
