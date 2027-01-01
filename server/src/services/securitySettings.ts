/**
 * 安全中心配置（独立于 settings 表，避免随公开设置接口外泄）
 * 修复旧版 defects：
 * 1. reload 失败后按 30s 退避重试，`loaded` 只在成功时置位；
 * 2. saveConfig 必须先读数据库权威行再合并，读失败直接抛错，严禁用空默认值覆盖线上规则。
 */
import { eq } from 'drizzle-orm';
import { getDb, schema } from '../db/client.js';
import { env } from '../env.js';
import { logger } from '../logger.js';

export interface SecurityConfig {
  wafEnabled: boolean;
  wafThreshold: number;
  paranoiaLevel: 1 | 2 | 3;
  disabledRules: string[];
  trustedIps: string[];
  customSpamWords: string[];
  allowWords: string[];
  banThreshold: number;
  banMinutes: number;
}

export const DEFAULT_SECURITY_CONFIG: SecurityConfig = {
  wafEnabled: true,
  wafThreshold: 5,
  paranoiaLevel: 1,
  disabledRules: [],
  trustedIps: [...env.trustedIps],
  customSpamWords: [],
  allowWords: [],
  banThreshold: 12,
  banMinutes: 60,
};

const ROW_ID = 'main';
let current: SecurityConfig = { ...DEFAULT_SECURITY_CONFIG };
let loaded = false;
let lastAttemptAt = 0;
const RETRY_INTERVAL = 30_000;

function normalize(raw: Partial<SecurityConfig>): SecurityConfig {
  const pl = Number(raw.paranoiaLevel);
  const safeList = (arr: unknown, max = 200) =>
    Array.isArray(arr)
      ? [...new Set(arr.map((x) => String(x || '').trim()).filter(Boolean))].slice(0, max)
      : [];
  return {
    wafEnabled: raw.wafEnabled !== false,
    wafThreshold: Math.min(20, Math.max(3, Number(raw.wafThreshold) || 5)),
    paranoiaLevel: pl === 2 ? 2 : pl === 3 ? 3 : 1,
    disabledRules: safeList(raw.disabledRules, 100),
    trustedIps: safeList(raw.trustedIps, 100),
    customSpamWords: safeList(raw.customSpamWords, 300),
    allowWords: safeList(raw.allowWords, 300),
    banThreshold: Math.min(100, Math.max(5, Number(raw.banThreshold) || 12)),
    banMinutes: Math.min(1440 * 7, Math.max(5, Number(raw.banMinutes) || 60)),
  };
}

export function getSecurityConfig(): SecurityConfig {
  return current;
}

export function getCustomWords(): string[] {
  return current.customSpamWords;
}

export function isAllowedText(text: string, _word: string): boolean {
  if (!current.allowWords.length) return false;
  const lower = text.toLowerCase();
  return current.allowWords.some((aw) => aw && lower.includes(aw.toLowerCase()));
}

export function isIpTrusted(ip: string): boolean {
  if (!ip) return false;
  const norm = ip.trim().toLowerCase().replace(/^::ffff:/, '');
  if (current.trustedIps.some((t) => t.trim().toLowerCase() === norm)) return true;
  if (env.trustedIps.some((t) => t.trim().toLowerCase() === norm)) return true;
  return false;
}

export async function reloadSecurityConfig(force = false): Promise<SecurityConfig> {
  if (!force && loaded) return current;
  if (!force && Date.now() - lastAttemptAt < RETRY_INTERVAL) return current;
  lastAttemptAt = Date.now();
  try {
    const db = getDb();
    const [row] = await db
      .select()
      .from(schema.securityConfig)
      .where(eq(schema.securityConfig.id, ROW_ID))
      .limit(1);
    if (row?.data) {
      const parsed = JSON.parse(row.data) as Partial<SecurityConfig>;
      current = normalize({ ...DEFAULT_SECURITY_CONFIG, ...parsed });
    } else {
      current = normalize(DEFAULT_SECURITY_CONFIG);
    }
    loaded = true;
  } catch (err) {
    logger.warn({ err }, 'Failed to reload security_config; will retry after backoff');
  }
  return current;
}

/** 保存前先读取数据库权威行，避免内存默认值意外覆盖线上白名单/阈值 */
export async function saveSecurityConfig(patch: Partial<SecurityConfig>): Promise<SecurityConfig> {
  const db = getDb();
  const [row] = await db
    .select()
    .from(schema.securityConfig)
    .where(eq(schema.securityConfig.id, ROW_ID))
    .limit(1);
  const base: SecurityConfig = row?.data
    ? normalize({ ...DEFAULT_SECURITY_CONFIG, ...(JSON.parse(row.data) as Partial<SecurityConfig>) })
    : normalize(DEFAULT_SECURITY_CONFIG);
  const next = normalize({ ...base, ...patch });
  const serialized = JSON.stringify(next);
  await db
    .insert(schema.securityConfig)
    .values({ id: ROW_ID, data: serialized })
    .onDuplicateKeyUpdate({ set: { data: serialized } });
  current = next;
  loaded = true;
  logger.info({ wafEnabled: next.wafEnabled, threshold: next.wafThreshold, pl: next.paranoiaLevel }, 'security_config saved');
  return next;
}
