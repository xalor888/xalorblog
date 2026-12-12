/**
 * 可插拔网页搜索适配器（Tavily / Brave Search / Exa / 自建 SearXNG）
 *
 * 设计要点：
 *   - 统一返回契约：{ ok, results: Array<{ title, url, snippet }>, error?, cached?, provider? }
 *   - 两类后端并存：
 *       1. 通用搜索 API：tavily / brave / exa（后台填 websearch_api_key，留空回落 env WEBSEARCH_API_KEY）
 *       2. 自托管搜索：searxng（后台填 websearch_base_url，无需注册第三方账号，可选 Bearer Token）
 *   - 9 秒超时 + 60 秒同词同后端缓存（按 provider+baseUrl+query 隔离，上限 200 条 FIFO 淘汰）；
 *   - 结果截断与清洗（title≤200 / url≤500 / snippet≤400），防超长内容挤爆工具消息；
 *   - SSRF 防线：SearXNG 自定义地址走 aiClient.isUsableBase（生产仅 https + netGuard 私有 IP 拦截），
 *     全部出站请求显式 redirect: 'error'。
 */

'use strict';

const config = require('../config');
const { isUsableBase } = require('./aiClient');

const WEBSEARCH_PROVIDERS = Object.freeze(['tavily', 'brave', 'exa', 'searxng']);
const TIMEOUT_MS = 9000;
const CACHE_TTL = 60 * 1000;
const CACHE_MAX = 200;

/** cacheKey -> { at, results } */
const cache = new Map();

function normalizeProvider(raw) {
  const p = String(raw || '').trim().toLowerCase();
  return WEBSEARCH_PROVIDERS.includes(p) ? p : 'tavily';
}

/** 规范化 SearXNG 地址：去首尾空白、去末尾 /search 与多余斜杠 */
function normalizeSearxngBase(raw) {
  return String(raw || '')
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/search$/i, '');
}

/**
 * 解析当前生效的网页搜索配置（后台设置 > 服务器 env）。
 * configured = 该后端所需的凭据/地址已就绪；
 * ready = websearch_enabled === true && configured（决定是否把 search_web 暴露给模型）。
 */
function resolveWebSearchConfig(settings = {}) {
  const s = settings && typeof settings === 'object' ? settings : {};
  const provider = normalizeProvider(s.websearch_provider || config.websearch?.provider || 'tavily');
  const apiKey = String(s.websearch_api_key || config.websearch?.apiKey || '').trim();
  const baseUrl = normalizeSearxngBase(s.websearch_base_url || config.websearch?.baseUrl || '');
  const enabled = s.websearch_enabled === true;
  const configured = provider === 'searxng' ? isUsableBase(baseUrl) : !!apiKey;
  return {
    provider,
    apiKey,
    baseUrl,
    enabled,
    configured,
    ready: enabled && configured,
  };
}

/** 工具清单门控：未启用或未配置有效后端时返回 false，模型看不到 search_web */
function isWebSearchReady(settings = {}) {
  return resolveWebSearchConfig(settings).ready;
}

/** 统一结果归一化：只保留 { title, url, snippet } 三个字段 */
function normalizeResults(rows, limit, pickSnippet) {
  return (Array.isArray(rows) ? rows : [])
    .slice(0, limit)
    .map((r) => ({
      title: String(r?.title || '').trim().slice(0, 200),
      url: String(r?.url || '').trim().slice(0, 500),
      snippet: String(pickSnippet(r) || '').replace(/\s+/g, ' ').trim().slice(0, 400),
    }))
    .filter((r) => r.title && r.url);
}

/** 上游 HTTP 错误转可读中文提示（不透传密钥） */
async function mapHttpError(res, provider) {
  const detail = await res.text().catch(() => '');
  if (provider === 'searxng') {
    if (res.status === 401 || res.status === 403) return 'SearXNG 拒绝访问（请检查鉴权或是否开启 format=json）';
    if (res.status === 429) return 'SearXNG 请求过于频繁';
  } else {
    if (res.status === 401 || res.status === 403) return '搜索 API Key 无效或已过期';
    if (res.status === 429 || res.status === 432) return '搜索配额已用尽';
  }
  return `搜索接口返回 ${res.status}${detail ? `：${detail.slice(0, 120)}` : ''}`;
}

async function queryTavily({ q, n, apiKey, signal }) {
  const res = await fetch('https://api.tavily.com/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    // api_key 走 body（Tavily 官方参数）
    body: JSON.stringify({
      api_key: apiKey,
      query: q,
      max_results: n,
      search_depth: 'basic',
      include_answer: false,
      include_images: false,
    }),
    signal,
    redirect: 'error',
  });
  if (!res.ok) return { ok: false, error: await mapHttpError(res, 'tavily'), results: [] };
  const data = await res.json().catch(() => null);
  return { ok: true, results: normalizeResults(data?.results, n, (r) => r?.content) };
}

async function queryBrave({ q, n, apiKey, signal }) {
  const params = new URLSearchParams({ q, count: String(n) });
  const res = await fetch(`https://api.search.brave.com/res/v1/web/search?${params}`, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      'X-Subscription-Token': apiKey,
    },
    signal,
    redirect: 'error',
  });
  if (!res.ok) return { ok: false, error: await mapHttpError(res, 'brave'), results: [] };
  const data = await res.json().catch(() => null);
  return {
    ok: true,
    results: normalizeResults(data?.web?.results, n, (r) => r?.description || r?.extra_snippets?.[0]),
  };
}

async function queryExa({ q, n, apiKey, signal }) {
  const res = await fetch('https://api.exa.ai/search', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'x-api-key': apiKey,
    },
    body: JSON.stringify({
      query: q,
      numResults: n,
      contents: { text: { maxCharacters: 400 } },
    }),
    signal,
    redirect: 'error',
  });
  if (!res.ok) return { ok: false, error: await mapHttpError(res, 'exa'), results: [] };
  const data = await res.json().catch(() => null);
  return {
    ok: true,
    results: normalizeResults(data?.results, n, (r) => r?.text || r?.highlights?.[0] || r?.summary),
  };
}

async function querySearxng({ q, n, apiKey, baseUrl, signal }) {
  const params = new URLSearchParams({
    q,
    format: 'json',
    language: 'auto',
  });
  const headers = { Accept: 'application/json' };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  const res = await fetch(`${baseUrl}/search?${params}`, {
    method: 'GET',
    headers,
    signal,
    redirect: 'error',
  });
  if (!res.ok) return { ok: false, error: await mapHttpError(res, 'searxng'), results: [] };
  const data = await res.json().catch(() => null);
  return {
    ok: true,
    results: normalizeResults(data?.results, n, (r) => r?.content || r?.snippet),
  };
}

const ADAPTERS = {
  tavily: queryTavily,
  brave: queryBrave,
  exa: queryExa,
  searxng: querySearxng,
};

/**
 * 网页搜索
 * @param {string} query 搜索关键词
 * @param {object} [opts]
 * @param {string} [opts.provider] 搜索后端：tavily | brave | exa | searxng
 * @param {string} [opts.apiKey] API Key（后台设置优先，留空回落 env；SearXNG 可留空）
 * @param {string} [opts.baseUrl] SearXNG 实例地址（后台设置优先，留空回落 env）
 * @param {number} [opts.maxResults] 返回条数（默认 5，上限 10）
 * @returns {Promise<{ok: boolean, results: Array<{title,url,snippet}>, error?: string, cached?: boolean, provider?: string}>}
 */
async function searchWeb(query, { provider = '', apiKey = '', baseUrl = '', maxResults = 5 } = {}) {
  const q = String(query || '').trim().slice(0, 400);
  if (!q) return { ok: false, error: '搜索词为空', results: [] };

  const activeProvider = normalizeProvider(provider || config.websearch?.provider || 'tavily');
  const key = String(apiKey || '').trim() || String(config.websearch?.apiKey || '').trim();
  const searxBase = normalizeSearxngBase(baseUrl || config.websearch?.baseUrl || '');

  if (activeProvider === 'searxng') {
    if (!isUsableBase(searxBase)) {
      return { ok: false, error: '未配置 SearXNG 地址或地址不合法（需公网 https 地址）', results: [] };
    }
  } else if (!key) {
    return { ok: false, error: '未配置网页搜索 API Key', results: [] };
  }

  const n = Math.min(Math.max(Number(maxResults) || 5, 1), 10);
  const cacheKey = `${activeProvider}:${activeProvider === 'searxng' ? searxBase : ''}:${n}:${q}`;
  const hit = cache.get(cacheKey);
  if (hit && Date.now() - hit.at < CACHE_TTL) {
    return { ok: true, results: hit.results, cached: true, provider: activeProvider };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const adapter = ADAPTERS[activeProvider];
    const out = await adapter({ q, n, apiKey: key, baseUrl: searxBase, signal: controller.signal });
    if (!out.ok) return out;
    cache.set(cacheKey, { at: Date.now(), results: out.results });
    if (cache.size > CACHE_MAX) {
      cache.delete(cache.keys().next().value);
    }
    return { ok: true, results: out.results, provider: activeProvider };
  } catch (e) {
    return { ok: false, error: e.name === 'AbortError' ? '搜索超时' : '搜索请求失败', results: [] };
  } finally {
    clearTimeout(timer);
  }
}

module.exports = {
  WEBSEARCH_PROVIDERS,
  normalizeSearxngBase,
  resolveWebSearchConfig,
  isWebSearchReady,
  searchWeb,
};
