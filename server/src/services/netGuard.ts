/**
 * 出站 URL SSRF 防线（拒绝内网 / 回环 / 链路本地 / 元数据 / IPv4-mapped IPv6 / DNS 重绑定）
 */
import dns from 'node:dns/promises';
import net from 'node:net';

function parseMappedIpv4(tail: string): string | null {
  if (net.isIPv4(tail)) return tail;
  const hexPair = tail.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i);
  if (!hexPair) return null;
  const hi = parseInt(hexPair[1], 16);
  const lo = parseInt(hexPair[2], 16);
  return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
}

export function isPrivateIp(ip: string): boolean {
  const s = String(ip || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!s) return true;
  if (s === '::1' || s === '::') return true;
  if (s.startsWith('::ffff:')) {
    const mapped = parseMappedIpv4(s.slice(7));
    return mapped ? isPrivateIp(mapped) : true;
  }
  if (s.startsWith('0:0:0:0:0:ffff:')) {
    const mapped = parseMappedIpv4(s.slice('0:0:0:0:0:ffff:'.length));
    return mapped ? isPrivateIp(mapped) : true;
  }
  if (net.isIPv6(s)) {
    return /^(fe[89ab]|fc|fd|ff)/.test(s) || /^::0*$/i.test(s);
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

/** DNS 解析 + 全量 IP 复核，防止域名 A/AAAA 记录指向内网或 DNS 重绑定 */
export async function assertPublicUrl(rawUrl: string, allowLocalInDev = true): Promise<void> {
  const u = String(rawUrl || '').trim();
  if (!u) throw new Error('目标地址为空');
  if (allowLocalInDev && process.env.NODE_ENV !== 'production') {
    if (/^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?(\/|$)/i.test(u)) return;
  }
  if (isPrivateUrl(u) || !/^https:\/\//i.test(u)) {
    throw new Error('目标地址不安全或不是公网 HTTPS');
  }
  const host = new URL(u).hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  if (net.isIP(host)) {
    if (isPrivateIp(host)) throw new Error('禁止访问内网 IP');
    return;
  }
  const records = await dns.lookup(host, { all: true, verbatim: true });
  if (!records.length) throw new Error('无法解析目标主机');
  for (const r of records) {
    if (isPrivateIp(r.address)) throw new Error('目标域名解析到内网地址，已拒绝');
  }
}
