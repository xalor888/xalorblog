/**
 * 搜索引擎爬虫 FCrDNS 双向核验（fail-closed）
 */
import dns from 'node:dns/promises';

const BOT_DOMAINS: Array<{ re: RegExp; suffixes: string[] }> = [
  { re: /googlebot/i, suffixes: ['.googlebot.com', '.google.com'] },
  { re: /bingbot/i, suffixes: ['.search.msn.com'] },
  { re: /baiduspider/i, suffixes: ['.crawl.baidu.com', '.crawl.baidu.jp'] },
  { re: /yandexbot/i, suffixes: ['.yandex.ru', '.yandex.net', '.yandex.com'] },
  { re: /duckduckbot/i, suffixes: ['.duckduckgo.com'] },
];

const cache = new Map<string, { ok: boolean; at: number }>();
const CACHE_TTL = 6 * 3600 * 1000;

export function isSearchBot(ua: unknown): boolean {
  const s = String(ua || '');
  return BOT_DOMAINS.some((b) => b.re.test(s));
}

export async function verifyCrawlerIp(ip: string, ua: unknown): Promise<{ ok: boolean }> {
  const s = String(ua || '');
  const spec = BOT_DOMAINS.find((b) => b.re.test(s));
  if (!spec || !ip) return { ok: false };
  const cleanIp = ip.replace(/^::ffff:/, '');
  const cached = cache.get(`${cleanIp}|${spec.re.source}`);
  if (cached && Date.now() - cached.at < CACHE_TTL) return { ok: cached.ok };

  try {
    const hosts = await dns.reverse(cleanIp);
    const matched = hosts.find((h) => spec.suffixes.some((sf) => h.toLowerCase().endsWith(sf)));
    if (!matched) {
      cache.set(`${cleanIp}|${spec.re.source}`, { ok: false, at: Date.now() });
      return { ok: false };
    }
    const resolved = await dns.lookup(matched, { all: true });
    const ok = resolved.some((r) => r.address === cleanIp);
    cache.set(`${cleanIp}|${spec.re.source}`, { ok, at: Date.now() });
    return { ok };
  } catch {
    cache.set(`${cleanIp}|${spec.re.source}`, { ok: false, at: Date.now() });
    return { ok: false };
  }
}
