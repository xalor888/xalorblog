import type { FastifyPluginAsync } from 'fastify';
import bcrypt from 'bcryptjs';
import { and, desc, eq } from 'drizzle-orm';
import { loginSchema } from '@xalor/shared';
import { getDb, schema } from '../db/client.js';
import { logAudit } from '../services/auditService.js';
import {
  checkLoginLock,
  checkPasswordPolicy,
  clearLoginFail,
  recordLoginFail,
  revokeSession,
  revokeUserSessions,
  signToken,
  verifyAuthHeader,
} from '../services/authService.js';
import { report } from '../services/reputation.js';
import { fail, ok, retryAfter } from '../services/response.js';
import { generateSecret, otpauthUri, verifyCode } from '../services/totp.js';

const FAKE_HASH = bcrypt.hashSync('timing-equalizer-xalor', 12);
const totpReplay = new Map<string, number>();

export const authRoutes: FastifyPluginAsync = async (app) => {
  app.post('/login', { config: { rateLimit: { max: 12, timeWindow: '1 minute' } } }, async (req, reply) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) return fail(reply, '请填写用户名与密码', 400);
    const { username, password, totp_code } = parsed.data;
    const ipKey = `ip:${req.ip}`;
    const userKey = `u:${username.toLowerCase()}`;

    const lockedSec = Math.max(checkLoginLock(ipKey), checkLoginLock(userKey));
    if (lockedSec > 0) {
      retryAfter(reply, lockedSec);
      return fail(reply, `尝试次数过多，请 ${lockedSec} 秒后再试`, 429, 'LOGIN_LOCKED');
    }

    const db = getDb();
    const [user] = await db
      .select()
      .from(schema.users)
      .where(eq(schema.users.username, username))
      .limit(1);

    const validPw = await bcrypt.compare(password, user ? user.password : FAKE_HASH);
    if (!user || !validPw) {
      const f1 = recordLoginFail(ipKey);
      recordLoginFail(userKey);
      // 分级风控：前 4 次不记信誉分；第 5 次锁定才记一次分
      if (f1.reachedLock) report(req.ip, 'auth', `LOGIN-LOCK ${username}`);
      void logAudit({ username, action: 'AUTH LOGIN_FAIL', detail: '用户名或密码错误', ip: req.ip });
      return fail(reply, '用户名或密码错误', 401, 'INVALID_CREDENTIALS');
    }

    if (user.totp_enabled && user.totp_secret) {
      if (!totp_code) {
        return fail(reply, '请输入两步验证动态口令', 401, 'TOTP_REQUIRED');
      }
      if (!verifyCode(user.totp_secret, totp_code, totpReplay, String(user.id))) {
        recordLoginFail(ipKey);
        return fail(reply, '动态口令错误或已使用', 401, 'TOTP_INVALID');
      }
    }

    clearLoginFail(ipKey);
    clearLoginFail(userKey);

    try {
      const token = await signToken(user, req.headers, req.ip);
      void logAudit({ userId: user.id, username: user.username, action: 'AUTH LOGIN_OK', ip: req.ip });
      return ok(reply, {
        token,
        user: {
          id: user.id,
          username: user.username,
          nickname: user.nickname || user.username,
          avatar: user.avatar || '',
          role: user.role || 'admin',
          totp_enabled: Boolean(user.totp_enabled),
        },
      });
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === 'FP_INVALID') return fail(reply, '设备指纹缺失或不合法', 400, 'FP_INVALID');
      throw err;
    }
  });

  app.post('/logout', async (req, reply) => {
    const user = await verifyAuthHeader(req.headers);
    if (user) await revokeSession(user.jti);
    return ok(reply, null, '已退出登录');
  });

  app.get('/me', async (req, reply) => {
    const user = await verifyAuthHeader(req.headers);
    if (!user) return fail(reply, '未登录', 401, 'UNAUTHORIZED');
    const [row] = await getDb()
      .select({
        id: schema.users.id,
        username: schema.users.username,
        nickname: schema.users.nickname,
        avatar: schema.users.avatar,
        role: schema.users.role,
        totp_enabled: schema.users.totp_enabled,
      })
      .from(schema.users)
      .where(eq(schema.users.id, user.id))
      .limit(1);
    return ok(reply, row ? { ...row, totp_enabled: Boolean(row.totp_enabled) } : null);
  });

  app.post<{ Body: { old_password?: string; new_password?: string } }>('/password', async (req, reply) => {
    const user = await verifyAuthHeader(req.headers);
    if (!user) return fail(reply, '未登录', 401);
    const db = getDb();
    const [row] = await db.select().from(schema.users).where(eq(schema.users.id, user.id)).limit(1);
    if (!row) return fail(reply, '用户不存在', 404);
    const oldPw = String(req.body?.old_password || '');
    const newPw = String(req.body?.new_password || '');
    if (!(await bcrypt.compare(oldPw, row.password))) return fail(reply, '原密码错误', 400);
    const policyErr = checkPasswordPolicy(newPw, row.username);
    if (policyErr) return fail(reply, policyErr, 400);
    const hash = await bcrypt.hash(newPw, 12);
    await db.update(schema.users).set({ password: hash }).where(eq(schema.users.id, user.id));
    await revokeUserSessions(user.id, user.jti);
    void logAudit({ userId: user.id, username: user.username, action: 'AUTH PASSWORD_CHANGE', ip: req.ip });
    return ok(reply, null, '密码已修改');
  });

  app.post('/totp/setup', async (req, reply) => {
    const user = await verifyAuthHeader(req.headers);
    if (!user) return fail(reply, '未登录', 401);
    const secret = generateSecret(32);
    return ok(reply, { secret, uri: otpauthUri(secret, user.username) });
  });

  app.post<{ Body: { secret?: string; code?: string } }>('/totp/enable', async (req, reply) => {
    const user = await verifyAuthHeader(req.headers);
    if (!user) return fail(reply, '未登录', 401);
    const secret = String(req.body?.secret || '').trim();
    const code = String(req.body?.code || '').trim();
    if (!secret || !verifyCode(secret, code)) return fail(reply, '验证码不正确', 400);
    await getDb()
      .update(schema.users)
      .set({ totp_secret: secret, totp_enabled: true })
      .where(eq(schema.users.id, user.id));
    void logAudit({ userId: user.id, username: user.username, action: 'AUTH TOTP_ENABLE', ip: req.ip });
    return ok(reply, null, '已启用两步验证');
  });

  app.post<{ Body: { code?: string } }>('/totp/disable', async (req, reply) => {
    const user = await verifyAuthHeader(req.headers);
    if (!user) return fail(reply, '未登录', 401);
    const db = getDb();
    const [row] = await db.select().from(schema.users).where(eq(schema.users.id, user.id)).limit(1);
    if (!row?.totp_secret || !verifyCode(row.totp_secret, String(req.body?.code || ''))) {
      return fail(reply, '验证码不正确', 400);
    }
    await db.update(schema.users).set({ totp_secret: null, totp_enabled: false }).where(eq(schema.users.id, user.id));
    void logAudit({ userId: user.id, username: user.username, action: 'AUTH TOTP_DISABLE', ip: req.ip });
    return ok(reply, null, '已关闭两步验证');
  });

  app.get('/sessions', async (req, reply) => {
    const user = await verifyAuthHeader(req.headers);
    if (!user) return fail(reply, '未登录', 401);
    const rows = await getDb()
      .select({
        jti: schema.sessions.jti,
        ip: schema.sessions.ip,
        ua: schema.sessions.ua,
        expires_at: schema.sessions.expires_at,
        created_at: schema.sessions.created_at,
      })
      .from(schema.sessions)
      .where(and(eq(schema.sessions.user_id, user.id), eq(schema.sessions.revoked, false)))
      .orderBy(desc(schema.sessions.created_at));
    return ok(
      reply,
      rows.map((r) => ({ ...r, current: r.jti === user.jti })),
    );
  });
};
