/**
 * 通用格式化与 Slug 工具（前后端共用）
 */

let serverTzOffsetMin: number | null = null;

export function setServerTzOffset(offsetMin: unknown): void {
  const n = Number(offsetMin);
  serverTzOffsetMin = Number.isFinite(n) && Math.abs(n) <= 840 ? Math.trunc(n) : null;
}

/** 解析 MySQL 返回的本地无时区字符串或 ISO 字符串 */
export function parseDate(input: unknown): Date | null {
  if (!input) return null;
  if (input instanceof Date) return Number.isNaN(input.getTime()) ? null : input;
  const s = String(input).trim();
  if (!s) return null;
  // 已经是 ISO 带时区
  if (/[zZ]|[+-]\d{2}:\d{2}$/.test(s)) {
    const d = new Date(s);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  // 无时区 YYYY-MM-DD HH:mm:ss
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (m) {
    const [, y, mo, da, h = '0', mi = '0', se = '0'] = m;
    if (serverTzOffsetMin !== null) {
      const utcMs = Date.UTC(+y, +mo - 1, +da, +h, +mi, +se) - serverTzOffsetMin * 60_000;
      const d = new Date(utcMs);
      return Number.isNaN(d.getTime()) ? null : d;
    }
    const d = new Date(+y, +mo - 1, +da, +h, +mi, +se);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function formatDate(input: unknown): string {
  const d = parseDate(input);
  if (!d) return '';
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function formatDateTime(input: unknown): string {
  const d = parseDate(input);
  if (!d) return '';
  return `${formatDate(d)} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function timeAgo(input: unknown, nowMs = Date.now()): string {
  const d = parseDate(input);
  if (!d) return '';
  const diff = Math.max(0, Math.floor((nowMs - d.getTime()) / 1000));
  if (diff < 60) return '刚刚';
  if (diff < 3600) return `${Math.floor(diff / 60)} 分钟前`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} 小时前`;
  if (diff < 86400 * 30) return `${Math.floor(diff / 86400)} 天前`;
  if (diff < 86400 * 365) return `${Math.floor(diff / (86400 * 30))} 个月前`;
  return formatDate(d);
}

export function formatNumber(input: unknown): string {
  const n = Number(input);
  if (!Number.isFinite(n)) return '0';
  return Math.round(n).toLocaleString('en-US');
}

export function formatCompactNumber(input: unknown): string {
  const n = Number(input);
  if (!Number.isFinite(n)) return '0';
  if (n >= 10000) return `${(n / 1000).toFixed(1)}k`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(Math.round(n));
}

export function slugify(input: string, fallbackPrefix = 'item'): string {
  const cleaned = String(input || '')
    .toLowerCase()
    .trim()
    .replace(/[\s_]+/g, '-')
    .replace(/[^a-z0-9\u4e00-\u9fff-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 120);
  if (cleaned) return cleaned;
  return `${fallbackPrefix}-${Date.now().toString(36)}`;
}
