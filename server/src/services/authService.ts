/**
 * JWT v2 + 数据库可撤销会话 + 分级登录锁定 + 管理员昵称集合
 */
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { and, asc, count, eq, lt, or } from 'drizzle-orm';
import { getDb, schema } from '../db/client.js';
import { env } from '../env.js';
import { logger } from '../logger.js';

export const ISSUER = 'xalor-blog';
export const AUDIENCE = 'xalor-web';

export interface AuthUser {
  id: number;
  username: string;
  nickname: string;
  role: string;
  jti: string;
  fp: string;
}

const loginFails = new Map<string, { count: number; lockCycles: number; lockedUntil: number; lastAt: number }>();
const LOGIN_FAILS_MAX = 10_000;
const MAX_FAILS = 5;
const LOCK_MS = 5 * 60 * 1000;

function pruneLoginFails(now: number): void {
  if (loginFails.size < LOGIN_FAILS_MAX) return;
  for (const [k, rec] of loginFails) {
    if ((!rec.lockedUntil || now >= rec.lockedUntil) && now - rec.lastAt > 3600_000) {
      loginFails.delete(k);
    }
  }
  while (loginFails.size > Math.floor(LOGIN_FAILS_MAX * 0.8)) {
    const first = loginFails.keys().next().value;
    if (first === undefined) break;
    loginFails.delete(first);
  }
}

export function checkLoginLock(key: string): number {
  const rec = loginFails.get(key);
  if (!rec) return 0;
  const now = Date.now();
  if (rec.lockedUntil && now < rec.lockedUntil) {
    return Math.ceil((rec.lockedUntil - now) / 1000);
  }
  if ((rec.lockedUntil && now >= rec.lockedUntil) || now - rec.lastAt > 3600_000) {
    loginFails.delete(key);
  }
  return 0;
}

export function recordLoginFail(key: string): { reachedLock: boolean; lockCycles: number; lockSec: number } {
  const now = Date.now();
  pruneLoginFails(now);
  const rec = loginFails.get(key) || { count: 0, lockCycles: 0, lockedUntil: 0, lastAt: now };
  rec.count += 1;
  rec.lastAt = now;
  let reachedLock = false;
  let lockSec = 0;
  if (rec.count >= MAX_FAILS) {
    rec.count = 0;
    rec.lockCycles += 1;
    const ms = Math.min(LOCK_MS * Math.pow(2, rec.lockCycles - 1), 60 * 60_000);
    rec.lockedUntil = now + ms;
    reachedLock = true;
    lockSec = Math.ceil(ms / 1000);
  }
  loginFails.set(key, rec);
  return { reachedLock, lockCycles: rec.lockCycles, lockSec };
}

export function clearLoginFail(key: string): void {
  loginFails.delete(key);
}

const COMMON_PASSWORDS = new Set([
  '123456', '12345678', '123456789', 'password', 'admin123', 'admin1234',
  'admin888', 'qwerty', 'abc123', '111111', '654321', 'password1', 'passw0rd',
]);

export function checkPasswordPolicy(password: string, username = ''): string {
  if (typeof password !== 'string') return '密码长度需在 8-72 字节之间';
  const bytes = Buffer.byteLength(password, 'utf8');
  if (bytes < 8 || bytes > 72) return '密码长度需在 8-72 字节之间';
  if (/^\d+$/.test(password)) return '密码不能全是数字';
  if (/^[a-zA-Z]+$/.test(password)) return '密码不能全是字母';
  if (COMMON_PASSWORDS.has(password.toLowerCase())) return '密码过于常见，请更换';
  if (username && password.toLowerCase().includes(username.toLowerCase())) return '密码不能包含用户名';
  return '';
}

export async function signToken(
  user: { id: number; username: string; nickname: string | null; role: string | null },
  headers: Record<string, unknown>,
  ip: string,
): Promise<string> {
  const fp = String(headers['x-fp'] || '').slice(0, 128);
  if (!/^[a-f0-9]{32,128}$/i.test(fp)) {
    const err = new Error('设备指纹缺失或不合法') as Error & { code?: string };
    err.code = 'FP_INVALID';
    throw err;
  }
  const jti = crypto.randomBytes(12).toString('hex');
  const token = jwt.sign(
    {
      sub: String(user.id),
      jti,
      iss: ISSUER,
      aud: AUDIENCE,
      fp,
      username: user.username,
      role: user.role || 'admin',
      nickname: user.nickname || user.username,
      nbf: Math.floor(Date.now() / 1000) - 5,
    },
    env.jwt.secret,
    { expiresIn: env.jwt.expiresIn as jwt.SignOptions['expiresIn'] },
  );

  const decoded = jwt.decode(token) as { exp?: number } | null;
  const expMs = decoded?.exp ? decoded.exp * 1000 : Date.now() + 7200_000;
  const db = getDb();
  await db.insert(schema.sessions).values({
    jti,
    user_id: user.id,
    fp,
    ip: ip.slice(0, 64),
    ua: String(headers['user-agent'] || '').slice(0, 255),
    expires_at: new Date(expMs),
  });

  // 清理过期并限制每用户最多 20 个活跃会话
  void db
    .delete(schema.sessions)
    .where(and(eq(schema.sessions.user_id, user.id), or(eq(schema.sessions.revoked, true), lt(schema.sessions.expires_at, new Date()))))
    .catch((err) => logger.warn({ err }, 'Failed pruning expired sessions'));

  const [{ cnt }] = await db
    .select({ cnt: count() })
    .from(schema.sessions)
    .where(and(eq(schema.sessions.user_id, user.id), eq(schema.sessions.revoked, false)));
  if (Number(cnt) > 20) {
    const oldest = await db
      .select({ jti: schema.sessions.jti })
      .from(schema.sessions)
      .where(and(eq(schema.sessions.user_id, user.id), eq(schema.sessions.revoked, false)))
      .orderBy(asc(schema.sessions.created_at))
      .limit(Number(cnt) - 20);
    for (const row of oldest) {
      await db.update(schema.sessions).set({ revoked: true }).where(eq(schema.sessions.jti, row.jti));
    }
  }
  return token;
}

export async function verifyAuthHeader(headers: Record<string, unknown>): Promise<AuthUser | null> {
  const auth = String(headers['authorization'] || '');
  if (!auth.startsWith('Bearer ')) return null;
  const token = auth.slice(7).trim();
  if (!token) return null;
  try {
    const payload = jwt.verify(token, env.jwt.secret, {
      algorithms: ['HS256'],
      issuer: ISSUER,
      audience: AUDIENCE,
    }) as jwt.JwtPayload;
    const fp = String(headers['x-fp'] || '').slice(0, 128);
    if (!payload.jti || !payload.sub || (payload.fp && fp !== payload.fp)) return null;

    const db = getDb();
    const [sess] = await db
      .select()
      .from(schema.sessions)
      .where(and(eq(schema.sessions.jti, String(payload.jti)), eq(schema.sessions.revoked, false)))
      .limit(1);
    if (!sess || new Date(sess.expires_at).getTime() <= Date.now()) return null;

    const [user] = await db
      .select({
        id: schema.users.id,
        username: schema.users.username,
        nickname: schema.users.nickname,
        role: schema.users.role,
      })
      .from(schema.users)
      .where(eq(schema.users.id, Number(payload.sub)))
      .limit(1);
    if (!user) return null;

    return {
      id: user.id,
      username: user.username,
      nickname: user.nickname || user.username,
      role: user.role || 'admin',
      jti: String(payload.jti),
      fp,
    };
  } catch {
    return null;
  }
}

export async function revokeSession(jti: string): Promise<void> {
  await getDb().update(schema.sessions).set({ revoked: true }).where(eq(schema.sessions.jti, jti));
}

export async function revokeUserSessions(userId: number, exceptJti?: string): Promise<void> {
  const db = getDb();
  const rows = await db
    .select({ jti: schema.sessions.jti })
    .from(schema.sessions)
    .where(and(eq(schema.sessions.user_id, userId), eq(schema.sessions.revoked, false)));
  for (const r of rows) {
    if (exceptJti && r.jti === exceptJti) continue;
    await db.update(schema.sessions).set({ revoked: true }).where(eq(schema.sessions.jti, r.jti));
  }
}

export async function getAdminNicknames(): Promise<Set<string>> {
  const set = new Set<string>();
  try {
    const rows = await getDb()
      .select({ username: schema.users.username, nickname: schema.users.nickname })
      .from(schema.users);
    for (const r of rows) {
      if (r.username) set.add(r.username.trim().toLowerCase());
      if (r.nickname) set.add(r.nickname.trim().toLowerCase());
    }
  } catch (err) {
    logger.warn({ err }, 'Failed loading admin nicknames');
  }
  return set;
}
