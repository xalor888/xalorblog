import 'dotenv/config';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeApiPrefix } from '@xalor/shared';

const here = path.dirname(fileURLToPath(import.meta.url));
export const SERVER_ROOT = path.resolve(here, '..');

export const isProd = process.env.NODE_ENV === 'production';
export const isTest = process.env.NODE_ENV === 'test' || process.env.VITEST === 'true';

function resolveListenHost(): string {
  const host = String(process.env.LISTEN_HOST || '127.0.0.1').trim();
  if (!host || host.length > 253 || /[\s/?#]/.test(host)) {
    throw new Error('LISTEN_HOST 格式不合法');
  }
  return host;
}

function resolveTrustProxy(): boolean | string | string[] {
  const raw = String(process.env.TRUST_PROXY ?? 'loopback').trim();
  if (!raw || /^(?:0|false|off|none)$/i.test(raw)) return false;
  if (/^(?:true|[1-9]\d*)$/i.test(raw)) {
    throw new Error('TRUST_PROXY 禁止使用 true/代理跳数；请填写 loopback 或明确的代理 IP/CIDR');
  }
  const proxies = raw.split(',').map((s) => s.trim()).filter(Boolean);
  if (!proxies.length || proxies.some((s) => s.length > 128 || /[\s/?#]/.test(s))) {
    throw new Error('TRUST_PROXY 格式不合法');
  }
  return proxies.length === 1 ? proxies[0] : proxies;
}

let cachedSecret: string | null = null;
function resolveSecret(): string {
  if (cachedSecret) return cachedSecret;
  const envSecret = process.env.JWT_SECRET || '';
  if (isProd && envSecret.length < 32) {
    throw new Error('生产环境必须配置 JWT_SECRET（至少 32 字符强随机串）');
  }
  if (envSecret.length >= 32) {
    cachedSecret = envSecret;
    return cachedSecret;
  }
  cachedSecret = isTest
    ? 'test-only-jwt-secret-placeholder-32-chars-minimum!'
    : crypto.randomBytes(48).toString('hex');
  return cachedSecret;
}

let cachedAdminPath: string | null = null;
function resolveAdminPath(secret: string): string {
  if (cachedAdminPath) return cachedAdminPath;
  const custom = String(process.env.ADMIN_PATH || '').trim();
  if (custom) {
    if (!/^[A-Za-z0-9_-]{4,24}$/.test(custom)) {
      throw new Error('ADMIN_PATH 须为 4-24 位字母、数字、下划线或连字符');
    }
    cachedAdminPath = custom;
    return cachedAdminPath;
  }
  cachedAdminPath = crypto
    .createHmac('sha256', secret)
    .update('admin-path-v1')
    .digest('hex')
    .slice(0, 12);
  return cachedAdminPath;
}

export function assertDbPassword(password = process.env.DB_PASSWORD || ''): string {
  if (isTest && !password) return 'test-placeholder-password-16chars';
  if (!password) throw new Error('必须配置 DB_PASSWORD（请使用强随机密码）');
  if (['xalor2026', 'CHANGE_ME_STRONG_PASSWORD', '__REPLACE_WITH_A_STRONG_RANDOM_PASSWORD__'].includes(password)) {
    throw new Error('禁止使用占位/默认 DB_PASSWORD');
  }
  if (password.length < 16) throw new Error('DB_PASSWORD 长度必须不少于 16 字符');
  return password;
}

const jwtSecret = resolveSecret();
const encSaltEnv = process.env.ENC_SALT || '';
if (isProd && (encSaltEnv.length < 16 || encSaltEnv === 'xalor-content-v1')) {
  throw new Error('生产环境必须配置 ENC_SALT（≥16 字符且禁止默认值）');
}

export const env = {
  isProd,
  isTest,
  port: Number(process.env.PORT || 3000),
  listenHost: resolveListenHost(),
  trustProxy: resolveTrustProxy(),
  apiPrefix: normalizeApiPrefix(process.env.API_PREFIX || '/api'),
  uploadDir: path.join(SERVER_ROOT, 'uploads'),
  db: {
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'xalor',
    get password(): string {
      return assertDbPassword();
    },
    database: process.env.DB_NAME || 'xalor_blog',
  },
  jwt: {
    secret: jwtSecret,
    expiresIn: process.env.JWT_EXPIRES_IN || '2h',
  },
  adminPath: resolveAdminPath(jwtSecret),
  allowedHosts: (process.env.ALLOWED_HOSTS || 'localhost,127.0.0.1,::1')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean),
  homeSiteHost: String(process.env.HOME_SITE_HOST || '')
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, ''),
  corsOrigins: (
    process.env.CORS_ORIGINS ||
    'http://127.0.0.1:5173,http://localhost:5173,http://127.0.0.1:4173,http://localhost:4173'
  )
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  trustedIps: (process.env.TRUSTED_IPS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  security: {
    encSalt: encSaltEnv || 'xalor-content-v1',
    powDifficulty: Math.min(22, Math.max(8, Number(process.env.POW_DIFFICULTY || (isProd ? 14 : 10)))),
    powDifficultyMax: Math.min(24, Math.max(12, Number(process.env.POW_DIFFICULTY_MAX || 22))),
    ticketTtl: 60 * 60 * 1000,
    renewWindow: 55 * 60 * 1000,
    puzzleTtl: 60 * 1000,
    sigWindow: 5 * 60 * 1000,
  },
  ops: {
    backupDir: String(process.env.OPS_BACKUP_DIR || '/var/backups/xalor').trim(),
    certFile: String(process.env.OPS_CERT_FILE || '/etc/letsencrypt/live/xalor.cn/fullchain.pem').trim(),
  },
  smtp: {
    host: process.env.SMTP_HOST || '',
    port: Number(process.env.SMTP_PORT || 587),
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
    notifyEmail: process.env.NOTIFY_EMAIL || '',
    secure: process.env.SMTP_SECURE === '1' || Number(process.env.SMTP_PORT) === 465,
    requireTls: process.env.SMTP_REQUIRE_TLS !== '0',
  },
  ai: {
    enabled: process.env.AI_MODERATION !== 'false',
    apiKey: process.env.AI_API_KEY || '',
    baseUrl: process.env.AI_BASE_URL || 'https://api.openai.com/v1',
    model: process.env.AI_MODEL || 'gpt-5-mini',
    reasoningEffort: process.env.AI_REASONING_EFFORT || '',
    maxTokens: Number(process.env.AI_MAX_TOKENS || 4096),
    temperature: Number(process.env.AI_TEMPERATURE ?? 0.7),
    rejectScore: Number(process.env.AI_REJECT_SCORE || 60),
    pendingScore: Number(process.env.AI_PENDING_SCORE || 30),
  },
  webSearch: {
    provider: process.env.WEBSEARCH_PROVIDER || 'tavily',
    apiKey: process.env.WEBSEARCH_API_KEY || '',
    baseUrl: process.env.WEBSEARCH_BASE_URL || '',
  },
  imageSearch: {
    provider: process.env.IMAGESEARCH_PROVIDER || 'auto',
    apiKey: process.env.IMAGESEARCH_API_KEY || '',
  },
};
