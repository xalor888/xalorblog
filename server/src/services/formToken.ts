/**
 * 表单令牌（Form Token）+ 动态蜜罐字段服务
 */
import crypto from 'node:crypto';
import { env } from '../env.js';
import { timingSafeEqualStr } from './crypto.js';

const SECRET = `${env.jwt.secret}:anti-token-v2`;
const TOKEN_TTL = 60 * 60 * 1000;
const USED = new Map<string, number>();
const USED_MAX = 3000;
const ALPHABET = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';

function sign(str: string): string {
  return crypto.createHmac('sha256', SECRET).update(str).digest('hex').slice(0, 32);
}

function normUa(ua: unknown): string {
  return String(ua || '').slice(0, 120);
}

export function issueFormToken(headers: Record<string, unknown>, path = ''): string {
  const fp = String(headers['x-fp'] || '').slice(0, 128);
  const ua = normUa(headers['user-agent']);
  const ts = Date.now();
  const nonce = crypto.randomBytes(6).toString('hex');
  const sig = sign([fp, ua, path, ts, nonce].join('|'));
  return `${ts}.${nonce}.${sig}`;
}

export function verifyFormToken(
  headers: Record<string, unknown>,
  token: unknown,
  path = '',
): { ok: boolean; reason?: string } {
  if (typeof token !== 'string') return { ok: false, reason: '缺少安全令牌' };
  const parts = token.split('.');
  if (parts.length !== 3) return { ok: false, reason: '安全令牌无效' };
  const [tsStr, nonce, sig] = parts;
  const ts = Number(tsStr);
  if (!Number.isFinite(ts)) return { ok: false, reason: '安全令牌无效' };

  const fp = String(headers['x-fp'] || '').slice(0, 128);
  const ua = normUa(headers['user-agent']);
  const expect = sign([fp, ua, path, ts, nonce].join('|'));
  if (!timingSafeEqualStr(sig, expect)) {
    return { ok: false, reason: '安全令牌校验失败' };
  }
  const now = Date.now();
  if (now - ts > TOKEN_TTL) return { ok: false, reason: '安全令牌已过期，请刷新页面' };
  const exp = USED.get(nonce);
  if (exp && exp > now) return { ok: false, reason: '安全令牌已被使用' };
  if (USED.size >= USED_MAX) {
    for (const [k, e] of USED) {
      if (e < now) USED.delete(k);
    }
    if (USED.size >= USED_MAX) return { ok: false, reason: '系统繁忙，请稍后重试' };
  }
  USED.set(nonce, now + TOKEN_TTL);
  return { ok: true };
}

export function honeypotFieldName(headers: Record<string, unknown>, ip: string, path = ''): string {
  const seed = String(headers['x-fp'] || ip || 'unknown');
  const digest = crypto
    .createHmac('sha256', `${SECRET}:hp`)
    .update(`${seed}|${path}|${Date.now().toString().slice(0, 8)}`)
    .digest('hex');
  let name = 'hp_';
  for (let i = 0; i < 8; i++) {
    name += ALPHABET[parseInt(digest.slice(i * 2, i * 2 + 2), 16) % ALPHABET.length];
  }
  return name;
}
