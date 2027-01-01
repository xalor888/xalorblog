/**
 * IP 信誉与封禁服务（修复旧 flushPersist 丢旧批、dbLoaded 失败永不重试）
 */
import { eq, gt } from 'drizzle-orm';
import { getDb, schema } from '../db/client.js';
import { getSecurityConfig, isIpTrusted } from './securitySettings.js';
import { logger } from '../logger.js';

type EventKind = 'waf' | 'rate' | 'spam' | 'auth' | 'miss';
const EVENT_WEIGHTS: Record<EventKind, number> = {
  waf: 5,
  rate: 2,
  spam: 4,
  auth: 3,
  miss: 1,
};

interface ScoreEntry {
  score: number;
  updatedAt: number;
}
interface BanEntry {
  until: number;
  count: number;
  reason: string;
}

const scores = new Map<string, ScoreEntry>();
const bans = new Map<string, BanEntry>();
const missBuckets = new Map<string, { count: number; start: number }>();
const pendingAuditQueue: Array<{ action: string; detail: string; ip: string; username: string }> = [];

const DECAY_HALF_LIFE_MS = 30 * 60 * 1000;
const PERSIST_QUEUE_MAX = 500;
let dbLoaded = false;
let lastLoadAttempt = 0;
let flushTimer: NodeJS.Timeout | null = null;

export function normalizeIpKey(ip: string): string {
  let s = String(ip || 'unknown').trim().toLowerCase();
  if (s.startsWith('::ffff:')) s = s.slice(7);
  if (s.includes(':')) {
    // IPv6 聚合到 /64，防同前缀轮换地址绕封禁
    const parts = s.split(':').slice(0, 4);
    return `${parts.join(':')}::/64`;
  }
  return s;
}

export function getScore(ip: string): number {
  const key = normalizeIpKey(ip);
  const rec = scores.get(key);
  if (!rec) return 0;
  const elapsed = Date.now() - rec.updatedAt;
  const decayed = rec.score * Math.pow(0.5, elapsed / DECAY_HALF_LIFE_MS);
  if (decayed < 0.5) {
    scores.delete(key);
    return 0;
  }
  return Math.round(decayed * 10) / 10;
}

export async function loadPersistedBans(force = false): Promise<void> {
  if (!force && dbLoaded) return;
  if (!force && Date.now() - lastLoadAttempt < 30_000) return;
  lastLoadAttempt = Date.now();
  try {
    const db = getDb();
    const rows = await db
      .select()
      .from(schema.ipBans)
      .where(gt(schema.ipBans.banned_until, new Date()));
    for (const r of rows) {
      bans.set(r.ip, {
        until: new Date(r.banned_until).getTime(),
        count: Number(r.ban_count || 1),
        reason: r.reason || '',
      });
    }
    dbLoaded = true;
  } catch (err) {
    logger.warn({ err }, 'Failed to load persisted ip_bans; will retry');
  }
}

export function isBanned(ip: string): BanEntry | null {
  if (isIpTrusted(ip)) return null;
  const key = normalizeIpKey(ip);
  const ban = bans.get(key);
  if (!ban) return null;
  if (Date.now() >= ban.until) {
    bans.delete(key);
    return null;
  }
  return ban;
}

export async function banIp(ip: string, minutes: number, reason: string): Promise<void> {
  const key = normalizeIpKey(ip);
  const prev = bans.get(key);
  const count = (prev?.count || 0) + 1;
  const untilMs = Date.now() + Math.max(1, minutes) * 60_000;
  bans.set(key, { until: untilMs, count, reason: reason.slice(0, 120) });
  try {
    const db = getDb();
    await db
      .insert(schema.ipBans)
      .values({
        ip: key,
        banned_until: new Date(untilMs),
        ban_count: count,
        reason: reason.slice(0, 120),
      })
      .onDuplicateKeyUpdate({
        set: {
          banned_until: new Date(untilMs),
          ban_count: count,
          reason: reason.slice(0, 120),
        },
      });
  } catch (err) {
    logger.error({ err, ip: key }, 'Failed to persist ip_ban');
  }
}

export async function unbanIp(ip: string): Promise<void> {
  const key = normalizeIpKey(ip);
  bans.delete(key);
  scores.delete(key);
  try {
    const db = getDb();
    await db.delete(schema.ipBans).where(eq(schema.ipBans.ip, key));
  } catch (err) {
    logger.error({ err, ip: key }, 'Failed to delete persisted ip_ban');
  }
}

function scheduleFlush(): void {
  if (flushTimer) return;
  flushTimer = setTimeout(async () => {
    flushTimer = null;
    if (!pendingAuditQueue.length) return;
    const batch = pendingAuditQueue.splice(0, 100);
    try {
      const db = getDb();
      await db.insert(schema.auditLogs).values(
        batch.map((e) => ({
          user_id: 0,
          username: e.username.slice(0, 50),
          action: e.action.slice(0, 120),
          detail: e.detail.slice(0, 200),
          ip: e.ip.slice(0, 64),
          fp: '',
        })),
      );
    } catch (err) {
      // 失败放回队首（保住取证老事件），并安排 60s 后重试
      pendingAuditQueue.unshift(...batch);
      if (pendingAuditQueue.length > PERSIST_QUEUE_MAX) {
        pendingAuditQueue.length = PERSIST_QUEUE_MAX;
      }
      logger.warn({ err, queued: pendingAuditQueue.length }, 'Failed to flush security audit queue; retrying in 60s');
      if (!flushTimer) {
        flushTimer = setTimeout(() => {
          flushTimer = null;
          scheduleFlush();
        }, 60_000);
        flushTimer.unref?.();
      }
    }
  }, 3000);
  flushTimer.unref?.();
}

export function report(ip: string, kind: EventKind, detail: string): void {
  if (isIpTrusted(ip)) return;
  const key = normalizeIpKey(ip);
  const weight = EVENT_WEIGHTS[kind] ?? 1;
  const next = getScore(key) + weight;
  scores.set(key, { score: next, updatedAt: Date.now() });

  pendingAuditQueue.push({
    action: `SEC-EVENT ${kind.toUpperCase()}`,
    detail: `${detail} (score=${next})`,
    ip: key,
    username: 'system',
  });
  if (pendingAuditQueue.length > PERSIST_QUEUE_MAX) {
    pendingAuditQueue.splice(0, pendingAuditQueue.length - PERSIST_QUEUE_MAX);
  }
  scheduleFlush();

  const cfg = getSecurityConfig();
  if (next >= cfg.banThreshold && !isBanned(key)) {
    void banIp(key, cfg.banMinutes, `${kind}:${detail}`);
  }
}

export function recordMiss(ip: string, path: string): boolean {
  if (isIpTrusted(ip)) return false;
  const key = normalizeIpKey(ip);
  const now = Date.now();
  let rec = missBuckets.get(key);
  if (!rec || now - rec.start > 60_000) {
    rec = { count: 0, start: now };
    missBuckets.set(key, rec);
  }
  rec.count++;
  if (rec.count > 25) {
    report(key, 'miss', `404-BURST ${path}`);
    return true;
  }
  return false;
}

export function listActiveBans() {
  const now = Date.now();
  const out: Array<{ ip: string; until: string; count: number; reason: string }> = [];
  for (const [ip, b] of bans.entries()) {
    if (b.until > now) {
      out.push({ ip, until: new Date(b.until).toISOString(), count: b.count, reason: b.reason });
    }
  }
  return out;
}
