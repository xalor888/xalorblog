/**
 * 安全字符串、URL、上传路径与 API 前缀校验（前后端共用）
 */

/** 按 UTF-16 码元截断且不劈开 emoji 代理对 */
export function sliceSafe(s: string, maxLen: number): string {
  if (s.length <= maxLen) return s;
  let cut = s.slice(0, maxLen);
  if (/[\uD800-\uDBFF]$/.test(cut)) cut = cut.slice(0, -1);
  return cut;
}

/** MySQL LIKE 通配符转义 */
export function escapeLike(input: string): string {
  return String(input).replace(/[\\%_]/g, (m) => `\\${m}`);
}

/** 校验邮箱格式 */
export function safeEmail(input: unknown, maxLen = 100): string {
  if (typeof input !== 'string' || !input) return '';
  const trimmed = sliceSafe(input.trim(), maxLen);
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed) ? trimmed : '';
}

/**
 * 校验外部 URL：仅允许 http/https，拒绝内嵌凭据、IPv4/IPv6 字面量与本地域名（防 SSRF/钓鱼）
 */
export function safeUrl(input: unknown, maxLen = 500): string {
  if (typeof input !== 'string') return '';
  const trimmed = input.trim().slice(0, maxLen);
  if (!trimmed) return '';
  try {
    const url = new URL(trimmed);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
    if (url.username || url.password) return '';
    const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
    if (!host || host === 'localhost') return '';
    const privateSuffixes = ['.local', '.localhost', '.localdomain', '.internal', '.lan', '.home'];
    if (privateSuffixes.some((s) => host.endsWith(s))) return '';
    const rebindDomains = ['localtest.me', 'lvh.me', 'nip.io', 'sslip.io'];
    if (rebindDomains.some((d) => host === d || host.endsWith('.' + d))) return '';
    if (host.includes(':') || host.includes('%')) return '';
    if (/^[\d.]+$/.test(host) || /^0x[0-9a-f]+$/i.test(host)) return '';
    return trimmed;
  } catch {
    return '';
  }
}

/**
 * 上传目录相对路径白名单：允许单段 `abc.webp` 或两段 `ai/abc.webp`，严格拒绝 `.` 与 `..`
 */
export function safeUploadRel(input: unknown): string {
  if (typeof input !== 'string') return '';
  const rel = input.replace(/^\/+/, '').replace(/\/+$/, '');
  if (!rel) return '';
  const segs = rel.split('/');
  if (segs.length > 2) return '';
  for (const seg of segs) {
    if (seg === '.' || seg === '..') return '';
    if (!/^[A-Za-z0-9_-][A-Za-z0-9._-]{0,200}$/.test(seg)) return '';
  }
  return segs.join('/');
}

/**
 * 封面 / 头像路径白名单：内置站点图或 /uploads/ 下的安全相对路径（含 /uploads/ai/）或安全外链
 */
export function safeCover(input: unknown): string {
  if (typeof input !== 'string') return '';
  const v = input.trim().replace(/[\r\n]+/g, '').slice(0, 500);
  if (!v) return '';
  if (v === '/logo.png' || v === '/logo-256.webp' || v === '/og-image.png') return v;
  if (v.startsWith('/uploads/')) {
    const rel = safeUploadRel(v.slice('/uploads/'.length));
    return rel ? `/uploads/${rel}` : '';
  }
  return safeUrl(v, 500);
}

/** 归一化同源 API 前缀 */
export function normalizeApiPrefix(raw?: unknown): string {
  const value = String(raw ?? '').trim();
  if (!value) return '/api';
  if (!value.startsWith('/') || value.startsWith('//') || /\s/.test(value)) return '/api';
  return value.replace(/\/+$/, '') || '/api';
}
