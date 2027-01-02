/**
 * 站点设置服务（内存 60s 缓存 + 唯一键白名单 + 单层 JSON 编码 + 密钥自动过滤）
 */
import { eq } from 'drizzle-orm';
import { safeCover, safeUrl } from '@xalor/shared';
import { getDb, schema } from '../db/client.js';
import { isPrivateUrl } from './netGuard.js';
import { logger } from '../logger.js';

export const DEFAULT_SETTINGS: Record<string, string | boolean | Array<{ label: string; url: string }>> = {
  site_name: 'Xalor的小站',
  site_desc: '记录技术、生活与思考的个人小站',
  announcement: '欢迎来到 Xalor 的小站',
  footer: '© 2027 Xalor',
  about_content: '# 关于我\n\n这里是关于页内容，可以在后台修改。',
  avatar: '/logo-256.webp',
  og_image: '',
  site_url: '',
  social_github: 'https://github.com/xalor888',
  social_weibo: '',
  social_email: 'xalor888@gmail.com',
  comment_moderation: false,
  message_moderation: false,
  ai_moderation: process.env.AI_MODERATION !== 'false',
  ai_llm_moderation: true,
  ai_base_url: '',
  ai_model: '',
  ai_api_key: '',
  ai_temperature: '',
  ai_max_tokens: '',
  ai_reasoning_effort: '',
  ai_system_prompt: '',
  ai_ctx_chars: '',
  ai_ctx_turns: '',
  ai_ctx_compress: true,
  ai_price_input_per_m: '',
  ai_price_output_per_m: '',
  ai_price_currency: 'USD',
  ai_visitor_daily_limit: '100',
  ai_scope_guard: true,
  ai_custom_blocklist: '',
  ai_custom_allowlist: '',
  websearch_enabled: false,
  websearch_provider: 'tavily',
  websearch_api_key: '',
  websearch_base_url: '',
  imagesearch_provider: 'auto',
  imagesearch_api_key: '',
  allow_copy: true,
  rss_full_content: false,
  copyright_text: '',
  icp: '',
  home_site_url: '',
  home_hero_greeting: "Hi, I'm",
  home_hero_role: '在代码与文字之间写字的人',
  home_hero_quote: '慢一点写，认真一点做东西。',
  home_hero_image: '',
  home_status: 'online',
  home_since_date: '2024-01-01',
  home_social_extra: [],
  home_about_excerpt: '',
  card_tagline: 'Independent Builder · Writer',
  card_location: 'UTC+8',
  card_motto: 'Ancora imparo.',
};

export const SECRET_KEY_RE = /(api_key|apikey|secret_key|access_key|private_key|secret|password|passwd|token)$/i;
const ALLOWED_KEYS = new Set(Object.keys(DEFAULT_SETTINGS));
const BOOL_KEYS = new Set([
  'comment_moderation',
  'message_moderation',
  'rss_full_content',
  'allow_copy',
  'ai_moderation',
  'ai_llm_moderation',
  'ai_scope_guard',
  'ai_ctx_compress',
  'websearch_enabled',
]);
const JSON_ARRAY_KEYS = new Set(['home_social_extra']);

export type SiteSettings = Record<string, unknown>;

let cache: SiteSettings | null = null;
let cacheAt = 0;
const CACHE_TTL = 60_000;

export function invalidateSettingsCache(): void {
  cache = null;
  cacheAt = 0;
}

export function stripSecretSettings(settings: SiteSettings): SiteSettings {
  const out: SiteSettings = {};
  for (const [k, v] of Object.entries(settings)) {
    if (SECRET_KEY_RE.test(k)) continue;
    out[k] = v;
  }
  return out;
}

function parseExtraLinks(raw: unknown): Array<{ label: string; url: string }> {
  let list: unknown = raw;
  if (typeof list === 'string') {
    try {
      list = JSON.parse(list);
      // 兼容旧数据双重序列化
      if (typeof list === 'string') list = JSON.parse(list);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(list)) return [];
  return list
    .filter((it): it is { label: string; url: string } => {
      if (!it || typeof it !== 'object') return false;
      const rec = it as Record<string, unknown>;
      return Boolean(rec.label) && Boolean(safeUrl(rec.url, 300));
    })
    .slice(0, 8)
    .map((it) => ({
      label: String(it.label).trim().slice(0, 30),
      url: safeUrl(it.url, 300),
    }));
}

export async function getAllSettings(): Promise<SiteSettings> {
  if (cache && Date.now() - cacheAt < CACHE_TTL) return cache;
  const db = getDb();
  const rows = await db.select().from(schema.settings);
  const map: SiteSettings = { ...DEFAULT_SETTINGS };
  for (const r of rows) {
    if (!ALLOWED_KEYS.has(r.key)) continue;
    try {
      let v: unknown = r.value == null ? '' : JSON.parse(r.value);
      if (BOOL_KEYS.has(r.key)) {
        v = v === true || v === 'true' || v === 1 || v === '1';
      } else if (JSON_ARRAY_KEYS.has(r.key)) {
        v = parseExtraLinks(v);
      } else if (typeof v !== 'string') {
        v = String(v ?? '').slice(0, 5000);
      }
      map[r.key] = v;
    } catch {
      map[r.key] = BOOL_KEYS.has(r.key)
        ? false
        : JSON_ARRAY_KEYS.has(r.key)
          ? parseExtraLinks(r.value)
          : String(r.value ?? '').slice(0, 5000);
    }
  }
  cache = map;
  cacheAt = Date.now();
  return map;
}

export interface SaveSettingsResult {
  saved: string[];
  rejected: Array<{ key: string; reason: string }>;
}

/**
 * 保存设置并返回 `{ saved, rejected }`：杜绝旧版非法值 `continue` 静默丢弃却返回「已保存」
 */
export async function saveSettings(input: Record<string, unknown>): Promise<SaveSettingsResult> {
  const db = getDb();
  const saved: string[] = [];
  const rejected: Array<{ key: string; reason: string }> = [];

  for (const [key, raw] of Object.entries(input || {})) {
    if (!ALLOWED_KEYS.has(key)) {
      rejected.push({ key, reason: '未知设置项' });
      continue;
    }
    let serialized: string;
    if (BOOL_KEYS.has(key)) {
      serialized = JSON.stringify(Boolean(raw));
    } else if (JSON_ARRAY_KEYS.has(key)) {
      serialized = JSON.stringify(parseExtraLinks(raw));
    } else {
      let val = typeof raw === 'string' ? raw.trim().slice(0, 10_000) : String(raw ?? '').trim().slice(0, 10_000);
      if ((key === 'avatar' || key === 'og_image' || key === 'home_hero_image') && val) {
        const clean = safeCover(val);
        if (!clean) {
          rejected.push({ key, reason: '图片路径不合法' });
          continue;
        }
        val = clean;
      } else if ((key === 'site_url' || key === 'home_site_url' || key === 'social_github' || key === 'social_weibo') && val) {
        const clean = safeUrl(val, 300);
        if (!clean) {
          rejected.push({ key, reason: 'URL 格式不合法或指向保留地址' });
          continue;
        }
        val = clean;
      } else if ((key === 'ai_base_url' || key === 'websearch_base_url') && val) {
        const isLocalDev = process.env.NODE_ENV !== 'production' && /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?(\/|$)/i.test(val);
        if (!isLocalDev && (isPrivateUrl(val) || !/^https:\/\//i.test(val))) {
          rejected.push({ key, reason: '必须为公网 https 地址' });
          continue;
        }
      } else if (key === 'home_status' && !['online', 'busy', 'away', 'offline'].includes(val)) {
        rejected.push({ key, reason: '在线状态值非法' });
        continue;
      } else if (key === 'home_since_date' && val && !/^\d{4}-\d{2}-\d{2}$/.test(val)) {
        rejected.push({ key, reason: '日期格式须为 YYYY-MM-DD' });
        continue;
      } else if (SECRET_KEY_RE.test(key) && val === '********') {
        // 脱敏占位回传：保持原值不覆盖
        continue;
      }
      serialized = JSON.stringify(val);
    }

    await db
      .insert(schema.settings)
      .values({ key, value: serialized })
      .onDuplicateKeyUpdate({ set: { value: serialized } });
    saved.push(key);
  }

  invalidateSettingsCache();
  logger.info({ savedCount: saved.length, rejectedCount: rejected.length }, 'Settings updated');
  return { saved, rejected };
}
