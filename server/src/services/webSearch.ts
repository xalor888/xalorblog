/**
 * SSRF 防护联网搜索（Tavily / SearXNG），供公开阅读 Agent 只读工具按需调用
 */
import { env } from '../env.js';
import { assertPublicUrl, isUsableHttpsBase } from './netGuard.js';
import type { SiteSettings } from './settings.js';

export interface WebSearchResult {
  title: string;
  url: string;
  snippet: string;
}

export function resolveWebSearchReady(settings: SiteSettings): boolean {
  if (!settings.websearch_enabled) return false;
  const provider = String(settings.websearch_provider || env.webSearch.provider || 'tavily').toLowerCase();
  if (provider === 'searxng') {
    return isUsableHttpsBase(String(settings.websearch_base_url || env.webSearch.baseUrl || ''));
  }
  return Boolean(String(settings.websearch_api_key || env.webSearch.apiKey || '').trim());
}

export async function searchWeb(
  query: string,
  settings: SiteSettings,
  opts: { limit?: number; signal?: AbortSignal } = {},
): Promise<WebSearchResult[]> {
  const q = String(query || '').trim().slice(0, 120);
  if (!q || !resolveWebSearchReady(settings)) return [];

  const limit = Math.min(5, Math.max(1, Number(opts.limit) || 5));
  const provider = String(settings.websearch_provider || env.webSearch.provider || 'tavily').toLowerCase();
  const ctrl = new AbortController();
  const onAbort = () => ctrl.abort();
  opts.signal?.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(() => ctrl.abort(), 9_000);

  try {
    if (provider === 'searxng') {
      const base = String(settings.websearch_base_url || env.webSearch.baseUrl || '').trim().replace(/\/+$/, '');
      await assertPublicUrl(base);
      const url = `${base}/search?q=${encodeURIComponent(q)}&format=json`;
      const res = await fetch(url, { redirect: 'error', signal: ctrl.signal });
      if (!res.ok) return [];
      const data = (await res.json()) as { results?: Array<{ title?: string; url?: string; content?: string }> };
      return (data.results || [])
        .filter((r) => r.url && /^https?:\/\//i.test(r.url))
        .slice(0, limit)
        .map((r) => ({
          title: String(r.title || r.url).slice(0, 100),
          url: String(r.url).slice(0, 300),
          snippet: String(r.content || '').replace(/\s+/g, ' ').slice(0, 220),
        }));
    }

    const apiKey = String(settings.websearch_api_key || env.webSearch.apiKey || '').trim();
    const res = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ api_key: apiKey, query: q, max_results: limit, search_depth: 'basic' }),
      redirect: 'error',
      signal: ctrl.signal,
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { results?: Array<{ title?: string; url?: string; content?: string }> };
    return (data.results || [])
      .filter((r) => r.url && /^https?:\/\//i.test(r.url))
      .slice(0, limit)
      .map((r) => ({
        title: String(r.title || r.url).slice(0, 100),
        url: String(r.url).slice(0, 300),
        snippet: String(r.content || '').replace(/\s+/g, ' ').slice(0, 220),
      }));
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener('abort', onAbort);
  }
}
