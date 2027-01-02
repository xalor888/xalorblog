import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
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
import { fail, notFound, ok, retryAfter } from '../services/response.js';
import { generateSecret, otpauthUri, verifyCode } from '../services/totp.js';

const FAKE_HASH = bcrypt.hashSync('timing-equalizer-xalor', 12);
const totpReplay = new Map<string, number>();

function verifyTotpWithGuard(secret: string, code: string, userId: number): boolean {
  if (totpReplay.size > 5000) {
    const minStep = Math.floor(Date.now() / 1000 / 30) - 10;
    for (const [k, step] of totpReplay) {
      if (step < minStep) totpReplay.delete(k);
    }
  }
  return verifyCode(secret, code, totpReplay, String(userId));
}

async function handleChangePassword(
  req: FastifyRequest<{
    Body: { oldPassword?: string; newPassword?: string; old_password?: string; new_password?: string };
  }>,
  reply: FastifyReply,
) {
  const user = await verifyAuthHeader(req.headers);
  if (!user) return fail(reply, '未登录', 401);
  const db = getDb();
  const [row] = await db.select().from(schema.users).where(eq(schema.users.id, user.id)).limit(1);
  if (!row) return fail(reply, '用户不存在', 404);
  const oldPw = String(req.body?.oldPassword ?? req.body?.old_password ?? '');
  const newPw = String(req.body?.newPassword ?? req.body?.new_password ?? '');
  if (!oldPw || !newPw) return fail(reply, '请填写原密码与新密码', 400);
  if (!(await bcrypt.compare(oldPw, row.password))) return fail(reply, '原密码错误', 400);
  const policyErr = checkPasswordPolicy(newPw, row.username);
  if (policyErr) return fail(reply, policyErr, 400);
  const hash = await bcrypt.hash(newPw, 12);
  await db.update(schema.users).set({ password: hash }).where(eq(schema.users.id, user.id));
  await revokeUserSessions(user.id, user.jti);
  void logAudit({ userId: user.id, username: user.username, action: 'AUTH PASSWORD_CHANGE', ip: req.ip });
  return ok(reply, null, '密码已修改');
}

export const authRoutes: FastifyPluginAsync = async (app) => {
  app.post('/login', { config: { rateLimit: { max: 12, timeWindow: '1 minute' } } }, async (req, reply) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) return fail(reply, '请填写用户名与密码', 400);
    const { username, password } = parsed.data;
    const totpCode = String(parsed.data.totp ?? parsed.data.totp_code ?? '').trim();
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
      if (!totpCode) {
        return fail(reply, '请输入两步验证动态口令', 401, 'TOTP_REQUIRED');
      }
      if (!verifyTotpWithGuard(user.totp_secret, totpCode, user.id)) {
        const f1 = recordLoginFail(ipKey);
        const f2 = recordLoginFail(userKey);
        if (f1.reachedLock || f2.reachedLock) report(req.ip, 'auth', `TOTP-LOCK ${username}`);
        void logAudit({ userId: user.id, username: user.username, action: 'AUTH TOTP_FAIL', ip: req.ip });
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

  app.post('/logout-all', async (req, reply) => {
    const user = await verifyAuthHeader(req.headers);
    if (!user) return fail(reply, '未登录', 401, 'UNAUTHORIZED');
    await revokeUserSessions(user.id);
    void logAudit({ userId: user.id, username: user.username, action: 'AUTH LOGOUT_ALL', ip: req.ip });
    return ok(reply, null, '已退出所有设备');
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

  app.put('/password', handleChangePassword);
  app.post('/password', handleChangePassword);

  app.get('/2fa/status', async (req, reply) => {
    const user = await verifyAuthHeader(req.headers);
    if (!user) return fail(reply, '未登录', 401, 'UNAUTHORIZED');
    const [row] = await getDb()
      .select({ totp_enabled: schema.users.totp_enabled })
      .from(schema.users)
      .where(eq(schema.users.id, user.id))
      .limit(1);
    return ok(reply, { enabled: Boolean(row?.totp_enabled) });
  });

  app.post<{ Body: { password?: string } }>('/2fa/setup', async (req, reply) => {
    const user = await verifyAuthHeader(req.headers);
    if (!user) return fail(reply, '未登录', 401, 'UNAUTHORIZED');
    const password = String(req.body?.password || '');
    if (!password) return fail(reply, '请输入当前密码以验证身份', 400);
    const db = getDb();
    const [row] = await db.select().from(schema.users).where(eq(schema.users.id, user.id)).limit(1);
    if (!row) return notFound(reply, '用户不存在');
    if (row.totp_enabled) return fail(reply, '已启用两步验证，请先关闭后再重新设置', 400);
    if (!(await bcrypt.compare(password, row.password))) return fail(reply, '密码错误', 400);
    const secret = generateSecret(32);
    const otpauth = otpauthUri(secret, user.username);
    await db
      .update(schema.users)
      .set({ totp_secret: secret, totp_enabled: false })
      .where(eq(schema.users.id, user.id));
    return ok(reply, { secret, otpauth });
  });

  app.post<{ Body: { code?: string } }>('/2fa/verify', async (req, reply) => {
    const user = await verifyAuthHeader(req.headers);
    if (!user) return fail(reply, '未登录', 401, 'UNAUTHORIZED');
    const code = String(req.body?.code || '').trim();
    if (!code) return fail(reply, '请输入动态口令', 400);
    const db = getDb();
    const [row] = await db.select().from(schema.users).where(eq(schema.users.id, user.id)).limit(1);
    if (!row?.totp_secret) return fail(reply, '请先发起两步验证设置', 400);
    if (!verifyTotpWithGuard(row.totp_secret, code, user.id)) return fail(reply, '验证码不正确或已使用', 400);
    await db.update(schema.users).set({ totp_enabled: true }).where(eq(schema.users.id, user.id));
    void logAudit({ userId: user.id, username: user.username, action: 'AUTH TOTP_ENABLE', ip: req.ip });
    return ok(reply, { enabled: true }, '已启用两步验证');
  });

  app.post<{ Body: { code?: string; password?: string } }>('/2fa/disable', async (req, reply) => {
    const user = await verifyAuthHeader(req.headers);
    if (!user) return fail(reply, '未登录', 401, 'UNAUTHORIZED');
    const code = String(req.body?.code || '').trim();
    if (!code) return fail(reply, '请输入动态口令', 400);
    const db = getDb();
    const [row] = await db.select().from(schema.users).where(eq(schema.users.id, user.id)).limit(1);
    if (!row?.totp_enabled || !row.totp_secret) return fail(reply, '未启用两步验证', 400);
    if (req.body?.password !== undefined && !(await bcrypt.compare(String(req.body.password || ''), row.password))) {
      return fail(reply, '密码错误', 400);
    }
    if (!verifyTotpWithGuard(row.totp_secret, code, user.id)) {
      const f = recordLoginFail(`u:${row.username.toLowerCase()}`);
      if (f.reachedLock) report(req.ip, 'auth', `TOTP-DISABLE-LOCK ${row.username}`);
      return fail(reply, '验证码不正确或已使用', 400);
    }
    await db.update(schema.users).set({ totp_secret: null, totp_enabled: false }).where(eq(schema.users.id, user.id));
    void logAudit({ userId: user.id, username: user.username, action: 'AUTH TOTP_DISABLE', ip: req.ip });
    return ok(reply, { enabled: false }, '已关闭两步验证');
  });

  app.post<{ Body: { password?: string } }>('/totp/setup', async (req, reply) => {
    const user = await verifyAuthHeader(req.headers);
    if (!user) return fail(reply, '未登录', 401);
    const password = String(req.body?.password || '');
    if (!password) return fail(reply, '请输入当前密码以验证身份', 400);
    const db = getDb();
    const [row] = await db.select().from(schema.users).where(eq(schema.users.id, user.id)).limit(1);
    if (!row) return notFound(reply, '用户不存在');
    if (row.totp_enabled) return fail(reply, '已启用两步验证，请先关闭后再重新设置', 400);
    if (!(await bcrypt.compare(password, row.password))) return fail(reply, '密码错误', 400);
    const secret = generateSecret(32);
    const otpauth = otpauthUri(secret, user.username);
    await db
      .update(schema.users)
      .set({ totp_secret: secret, totp_enabled: false })
      .where(eq(schema.users.id, user.id));
    return ok(reply, { secret, uri: otpauth, otpauth });
  });

  app.post<{ Body: { secret?: string; code?: string } }>('/totp/enable', async (req, reply) => {
    const user = await verifyAuthHeader(req.headers);
    if (!user) return fail(reply, '未登录', 401);
    const code = String(req.body?.code || '').trim();
    const db = getDb();
    const [row] = await db.select().from(schema.users).where(eq(schema.users.id, user.id)).limit(1);
    if (!row?.totp_secret || row.totp_enabled) return fail(reply, '请先发起两步验证设置', 400);
    if (req.body?.secret && String(req.body.secret).trim() !== row.totp_secret) {
      return fail(reply, '密钥与服务端待验证密钥不匹配', 400);
    }
    if (!verifyTotpWithGuard(row.totp_secret, code, user.id)) return fail(reply, '验证码不正确或已使用', 400);
    await db
      .update(schema.users)
      .set({ totp_enabled: true })
      .where(eq(schema.users.id, user.id));
    void logAudit({ userId: user.id, username: user.username, action: 'AUTH TOTP_ENABLE', ip: req.ip });
    return ok(reply, { enabled: true }, '已启用两步验证');
  });

  app.post<{ Body: { code?: string; password?: string } }>('/totp/disable', async (req, reply) => {
    const user = await verifyAuthHeader(req.headers);
    if (!user) return fail(reply, '未登录', 401);
    const db = getDb();
    const [row] = await db.select().from(schema.users).where(eq(schema.users.id, user.id)).limit(1);
    if (!row?.totp_enabled || !row.totp_secret) return fail(reply, '未启用两步验证', 400);
    const password = String(req.body?.password || '');
    if (!password || !(await bcrypt.compare(password, row.password))) {
      return fail(reply, '请输入正确的当前密码', 400);
    }
    if (!verifyTotpWithGuard(row.totp_secret, String(req.body?.code || ''), user.id)) {
      const f = recordLoginFail(`u:${row.username.toLowerCase()}`);
      if (f.reachedLock) report(req.ip, 'auth', `TOTP-DISABLE-LOCK ${row.username}`);
      return fail(reply, '验证码不正确', 400);
    }
    await db.update(schema.users).set({ totp_secret: null, totp_enabled: false }).where(eq(schema.users.id, user.id));
    void logAudit({ userId: user.id, username: user.username, action: 'AUTH TOTP_DISABLE', ip: req.ip });
    return ok(reply, { enabled: false }, '已关闭两步验证');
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

  app.delete<{ Params: { jti: string } }>('/sessions/:jti', async (req, reply) => {
    const user = await verifyAuthHeader(req.headers);
    if (!user) return fail(reply, '未登录', 401, 'UNAUTHORIZED');
    const jti = String(req.params.jti || '').trim();
    if (!/^[a-f0-9]{16,64}$/i.test(jti)) return fail(reply, '会话标识不合法', 400);
    const [res] = await getDb()
      .update(schema.sessions)
      .set({ revoked: true })
      .where(and(eq(schema.sessions.jti, jti), eq(schema.sessions.user_id, user.id), eq(schema.sessions.revoked, false)));
    const affected = Number((res as { affectedRows?: number })?.affectedRows || 0);
    if (!affected) return notFound(reply, '会话不存在或已失效');
    void logAudit({ userId: user.id, username: user.username, action: 'AUTH SESSION_REVOKE', detail: jti.slice(0, 12), ip: req.ip });
    return ok(reply, { jti, revoked: true }, '已撤销会话');
  });
};
