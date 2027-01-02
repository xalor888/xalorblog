/**
 * 反爬闸门服务（PoW + 票据 + X-Sig HMAC + 一次性 nonce + 刮取窗）
 * 票据绑定「指纹 + UA + 签发时间 + jti」，刻意不绑精确 IP 以兼容双栈切换。
 */
import crypto from 'node:crypto';
import { eq, gt } from 'drizzle-orm';
import { getDb, schema } from '../db/client.js';
import { env } from '../env.js';
import { logger } from '../logger.js';
import { timingSafeEqualStr } from './crypto.js';
import { getScore, normalizeIpKey } from './reputation.js';

const SECRET = `${env.jwt.secret}:gate-v2`;
const VERSION = 'v2';
const FP_RE = /^[a-f0-9]{32,128}$/i;
const MAX_RENEWS = 16;

interface PuzzleEntry {
  ts: number;
  prefix: string;
  difficulty: number;
  fp: string;
  ua: string;
}

const puzzles = new Map<string, PuzzleEntry>();
const issuedJti = new Map<string, { ts: number; renews: number }>();
const usedNonces = new Map<string, number>();
const scrapeBuckets = new Map<string, { start: number; items: Set<string>; hits: number }>();
const PUZZLE_MAX = 5000;
const NONCE_MAX = 8000;

function hmac(data: string): string {
  return crypto.createHmac('sha256', SECRET).update(data).digest('hex');
}

function normUa(ua: unknown): string {
  return String(ua || '').slice(0, 120);
}

export function isValidFp(fp: unknown): fp is string {
  return typeof fp === 'string' && FP_RE.test(fp);
}

export function digestHasLeadingZeros(hexDigest: string, bits: number): boolean {
  const bytes = Buffer.from(hexDigest, 'hex');
  if (bytes.length < 32) return false;
  const full = Math.floor(bits / 8);
  for (let i = 0; i < full; i++) {
    if (bytes[i] !== 0) return false;
  }
  const remain = bits % 8;
  if (remain > 0 && (bytes[full] >> (8 - remain)) !== 0) return false;
  return true;
}

export function adaptiveDifficulty(ip: string): number {
  const score = getScore(ip || '');
  const extra = Math.min(env.security.powDifficultyMax - env.security.powDifficulty, Math.floor(score / 4));
  return env.security.powDifficulty + extra;
}

function pruneMap<K, V>(map: Map<K, V>, max: number, isExpired: (v: V) => boolean): void {
  if (map.size < max) return;
  for (const [k, v] of map.entries()) {
    if (isExpired(v)) map.delete(k);
  }
  while (map.size > Math.floor(max * 0.8)) {
    const first = map.keys().next().value;
    if (first === undefined) break;
    map.delete(first);
  }
}

export function issuePuzzle(headers: Record<string, unknown>, ip: string) {
  const now = Date.now();
  pruneMap(puzzles, PUZZLE_MAX, (p) => now - p.ts > env.security.puzzleTtl);
  const id = crypto.randomBytes(12).toString('hex');
  const prefix = crypto.randomBytes(16).toString('hex');
  const difficulty = adaptiveDifficulty(ip);
  const fp = String(headers['x-fp'] || '').slice(0, 128);
  const ua = normUa(headers['user-agent']);
  puzzles.set(id, { ts: now, prefix, difficulty, fp, ua });
  return {
    id,
    prefix,
    difficulty,
    ttl: env.security.puzzleTtl,
    enc_salt: env.security.encSalt,
  };
}

export function verifyPow(
  headers: Record<string, unknown>,
  body: { id?: string; nonce?: string | number } | undefined,
): { ok: boolean; reason?: string } {
  const id = String(body?.id || '');
  const nonce = String(body?.nonce ?? '');
  if (!id || !nonce) return { ok: false, reason: '参数缺失' };
  const p = puzzles.get(id);
  if (!p) return { ok: false, reason: '挑战不存在或已使用' };
  puzzles.delete(id); // 一次性消费
  if (Date.now() - p.ts > env.security.puzzleTtl) return { ok: false, reason: '挑战已过期' };
  const fp = String(headers['x-fp'] || '').slice(0, 128);
  if (!p.fp || fp !== p.fp) return { ok: false, reason: '设备指纹不匹配' };
  const ua = normUa(headers['user-agent']);
  if (p.ua !== ua) return { ok: false, reason: '客户端环境变化' };
  const digest = crypto.createHash('sha256').update(`${p.prefix}:${nonce}`).digest('hex');
  if (!digestHasLeadingZeros(digest, p.difficulty)) {
    return { ok: false, reason: '工作量证明无效' };
  }
  return { ok: true };
}

export async function loadPersistedTickets(): Promise<void> {
  try {
    const db = getDb();
    const rows = await db
      .select()
      .from(schema.gateTickets)
      .where(gt(schema.gateTickets.expires_at, new Date()));
    for (const r of rows) {
      issuedJti.set(r.jti, { ts: Number(r.issued_at), renews: Number(r.renews || 0) });
    }
    logger.info({ count: rows.length }, 'Loaded persisted gate tickets');
  } catch (err) {
    logger.warn({ err }, 'Could not load persisted gate tickets (will rely on memory)');
  }
}

export function issueTicket(fp: string, ua: string, renews = 0, persist = true) {
  const ts = Date.now();
  const jti = crypto.randomBytes(10).toString('hex');
  const normU = normUa(ua);
  const sig = hmac([VERSION, fp, normU, ts, jti].join('|'));
  const token = `${ts}.${jti}.${sig}`;
  issuedJti.set(jti, { ts, renews });
  pruneMap(issuedJti, 20_000, (v) => ts - v.ts > env.security.ticketTtl * 2);

  if (persist) {
    const expires = new Date(ts + env.security.ticketTtl);
    try {
      void getDb()
        .insert(schema.gateTickets)
        .values({ jti, issued_at: ts, renews, expires_at: expires })
        .onDuplicateKeyUpdate({ set: { issued_at: ts, renews, expires_at: expires } })
        .catch((err) => logger.warn({ err }, 'Failed to persist gate ticket'));
    } catch (err) {
      logger.warn({ err }, 'Failed to persist gate ticket');
    }
  }

  return { token, jti, ts };
}

export function verifyTicket(headers: Record<string, unknown>): {
  ok: boolean;
  reason?: string;
  jti?: string;
  ts?: number;
  ticket?: string;
  renews?: number;
} {
  const token = String(headers['x-pass'] || '');
  const fp = String(headers['x-fp'] || '').slice(0, 128);
  const ua = normUa(headers['user-agent']);
  if (!token || !isValidFp(fp)) return { ok: false, reason: '缺少通行证' };
  const parts = token.split('.');
  if (parts.length !== 3) return { ok: false, reason: '通行证格式无效' };
  const [tsStr, jti, sig] = parts;
  const ts = Number(tsStr);
  if (!Number.isFinite(ts) || !jti || !sig) return { ok: false, reason: '通行证无效' };
  const expected = hmac([VERSION, fp, ua, ts, jti].join('|'));
  if (!timingSafeEqualStr(sig, expected)) return { ok: false, reason: '通行证签名错误' };
  if (Date.now() - ts > env.security.ticketTtl) return { ok: false, reason: '通行证已过期' };
  const rec = issuedJti.get(jti);
  if (!rec) return { ok: false, reason: '通行证未登记' };
  return { ok: true, jti, ts, ticket: token, renews: rec.renews };
}

export function renewTicket(headers: Record<string, unknown>): { ok: boolean; reason?: string; token?: string } {
  const verified = verifyTicket(headers);
  if (!verified.ok || !verified.jti) return { ok: false, reason: verified.reason || '通行证无效' };
  const renews = (verified.renews ?? 0) + 1;
  if (renews > MAX_RENEWS) return { ok: false, reason: '已达续期上限，请重新验证' };
  issuedJti.delete(verified.jti);
  try {
    void getDb()
      .delete(schema.gateTickets)
      .where(eq(schema.gateTickets.jti, verified.jti))
      .catch((err) => logger.warn({ err }, 'Failed to remove old gate ticket'));
  } catch (err) {
    logger.warn({ err }, 'Failed to remove old gate ticket');
  }
  const issued = issueTicket(
    String(headers['x-fp'] || '').slice(0, 128),
    String(headers['user-agent'] || ''),
    renews,
    true,
  );
  return { ok: true, token: issued.token };
}

/** 校验请求签名：HMAC-SHA256(ticket, `${method}|${path}|${timestamp}|${nonce}`) */
export function verifyRequestSignature(
  method: string,
  pathOnly: string,
  headers: Record<string, unknown>,
): { ok: boolean; reason?: string } {
  const ticket = String(headers['x-pass'] || '');
  const sig = String(headers['x-sig'] || '');
  const tsStr = String(headers['x-timestamp'] || '');
  const nonce = String(headers['x-nonce'] || '');
  if (!ticket || !sig || !tsStr || !nonce) {
    return { ok: false, reason: '缺少请求签名' };
  }
  const ts = Number(tsStr);
  const now = Date.now();
  if (!Number.isFinite(ts) || Math.abs(now - ts) > env.security.sigWindow) {
    return { ok: false, reason: '请求时间戳过期' };
  }
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(nonce)) {
    return { ok: false, reason: 'nonce 非法' };
  }
  const cleanPath = pathOnly.split('?')[0];
  const expected = crypto
    .createHmac('sha256', ticket)
    .update(`${method.toUpperCase()}|${cleanPath}|${tsStr}|${nonce}`)
    .digest('hex');
  if (!timingSafeEqualStr(sig, expected)) {
    return { ok: false, reason: '签名校验失败' };
  }
  // 仅清理已过期 nonce，绝不提前淘汰未过期记录；触达上限则 fail-closed 防重放绕过
  if (usedNonces.size >= NONCE_MAX) {
    for (const [k, exp] of usedNonces) {
      if (exp < now) usedNonces.delete(k);
    }
    if (usedNonces.size >= NONCE_MAX) {
      return { ok: false, reason: '系统繁忙，请稍后重试' };
    }
  }
  if (usedNonces.has(nonce)) {
    return { ok: false, reason: '请求重放' };
  }
  usedNonces.set(nonce, now + env.security.sigWindow * 2);
  return { ok: true };
}

/** 正文刮取窗：同一 IP 45 秒内最多读取 12 篇不同文章/手记或 24 次详情 */
export function noteArticleRead(ip: string, fp: unknown, itemKey: string): { ok: boolean } {
  const key = `${normalizeIpKey(ip)}|${String(fp || '').slice(0, 16)}`;
  const now = Date.now();
  let b = scrapeBuckets.get(key);
  if (!b || now - b.start > 45_000) {
    b = { start: now, items: new Set(), hits: 0 };
    scrapeBuckets.set(key, b);
  }
  b.hits++;
  b.items.add(itemKey);
  if (b.items.size > 12 || b.hits > 24) return { ok: false };
  return { ok: true };
}
