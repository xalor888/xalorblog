/**
 * 出站 URL SSRF 防线（拒绝内网 / 回环 / 链路本地 / 元数据 / 整数或十六进制 IP 变形）
 */
import net from 'node:net';

export function isPrivateIp(ip: string): boolean {
  const s = String(ip || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!s) return true;
  if (s === '::1' || s === '::') return true;
  if (s.startsWith('::ffff:')) return isPrivateIp(s.slice(7));
  if (net.isIPv6(s)) {
    return /^(fe80|fc|fd|ff)/.test(s);
  }
  if (net.isIPv4(s)) {
    const [a, b] = s.split('.').map(Number);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  return false;
}

export function isPrivateUrl(rawUrl: string): boolean {
  try {
    const url = new URL(String(rawUrl || '').trim());
    const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
    if (!host || host === 'localhost') return true;
    if (['.local', '.localhost', '.internal', '.lan', '.home', '.localdomain'].some((s) => host.endsWith(s))) {
      return true;
    }
    if (['localtest.me', 'lvh.me', 'nip.io', 'sslip.io'].some((d) => host === d || host.endsWith('.' + d))) {
      return true;
    }
    if (/^0x[0-9a-f]+$/i.test(host) || /^\d+$/.test(host)) return true;
    if (net.isIP(host)) return isPrivateIp(host);
    return false;
  } catch {
    return true;
  }
}

export function isUsableHttpsBase(rawUrl: string, allowLocalInDev = true): boolean {
  const u = String(rawUrl || '').trim();
  if (!u) return false;
  if (allowLocalInDev && process.env.NODE_ENV !== 'production') {
    if (/^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?(\/|$)/i.test(u)) return true;
  }
  if (isPrivateUrl(u)) return false;
  return /^https:\/\//i.test(u);
}
