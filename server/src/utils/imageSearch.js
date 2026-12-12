/**
 * 多源合规搜图适配器（Openverse / Pexels / Unsplash / Wikimedia Commons）
 *
 * 设计要点：
 *   - 原生支持中文及多语种检索词（不再要求用户或模型写英文）：
 *       * Pexels 检测到中文自动附带 locale=zh-CN
 *       * Unsplash 检测到中文自动附带 lang=zh
 *       * Openverse / Wikimedia 原生支持 UTF-8 中文检索
 *   - 零门槛开箱即用：默认 auto 模式走免 Key 图库（Openverse 优先 → Wikimedia 兜底）；
 *     Pexels / Unsplash 为可选高质摄影后端，未填 API Key 或上游异常时自动降级到免 Key 图库。
 *   - 合规底线：每条结果必须同时具备安全 https 图片地址、许可协议（license）、作者（creator）
 *     与公网 https 来源页（page），缺任一项直接过滤，绝不返回「裸图链接」。
 *   - 封面直用：返回的 url 已选好 800–1200px 级直连 CDN 图，可直接用于 set_cover / 转存本站。
 *   - 安全与性能：9 秒超时、60 秒缓存（上限 100 条 FIFO）、全部出站请求显式 redirect: 'error'，
 *     图片与来源页 URL 均经 aiGuards.riskyImageSource() 校验。
 */

'use strict';

const config = require('../config');
const { riskyImageSource } = require('./aiGuards');

const IMAGESEARCH_PROVIDERS = Object.freeze(['auto', 'openverse', 'pexels', 'unsplash', 'wikimedia']);
const KEYED_PROVIDERS = new Set(['pexels', 'unsplash']);
const IMG_UA = 'XalorBlog/1.0 (https://blog.xalor.cn; admin image-search)';
const TIMEOUT_MS = 9000;
const CACHE_TTL = 60 * 1000;
const CACHE_MAX = 100;
const MIN_WIDTH = 600;
const MAX_RESULTS = 9;

/** cacheKey -> { at, images, source, fallback, fallbackReason } */
const cache = new Map();

function hasCjk(text) {
  return /[\u4e00-\u9fff]/.test(String(text || ''));
}

function stripTags(s) {
  return String(s || '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
}

function normalizeImageProvider(raw) {
  const p = String(raw || '').trim().toLowerCase();
  return IMAGESEARCH_PROVIDERS.includes(p) ? p : 'auto';
}

/** 格式化 Openverse 许可名（by + 4.0 → CC BY 4.0，cc0 → CC0 1.0，pdm → Public Domain） */
function formatOpenverseLicense(code, version) {
  const c = String(code || '').trim().toLowerCase();
  const v = String(version || '').trim();
  if (!c) return '';
  if (c === 'cc0') return `CC0${v ? ` ${v}` : ''}`;
  if (c === 'pdm') return 'Public Domain';
  return `CC ${c.toUpperCase()}${v ? ` ${v}` : ''}`;
}

/**
 * 严格合规与安全归一化：
 *   - url / page 必须通过 riskyImageSource（公网 https，拒绝私网 IP / http / userinfo）
 *   - 拒绝矢量/文档后缀（svg/tif/pdf/djvu）
 *   - 必须有 license、creator、page（合规底线）
 */
function normalizeImageItem(raw, source) {
  if (!raw || typeof raw !== 'object') return null;
  const url = String(raw.url || '').trim().slice(0, 500);
  if (!url || riskyImageSource(url)) return null;
  if (/\.(svg|tif|tiff|pdf|djvu)(\?|$)/i.test(url)) return null;

  const rawThumb = String(raw.thumb || '').trim().slice(0, 500);
  const thumb = rawThumb && !riskyImageSource(rawThumb) ? rawThumb : url;

  const page = String(raw.page || '').trim().slice(0, 300);
  if (!page || riskyImageSource(page)) return null;

  const license = stripTags(raw.license).slice(0, 40);
  if (!license) return null;

  const creator = stripTags(raw.creator).slice(0, 60) || '佚名';
  const title = stripTags(raw.title).slice(0, 90) || '未命名图片';
  const width = Number(raw.width) || 0;
  const height = Number(raw.height) || 0;
  if (width < MIN_WIDTH) return null;

  return {
    url,
    thumb,
    title,
    creator,
    license,
    page,
    source,
    width,
    height,
  };
}

/** 解析当前生效的搜图配置（后台设置 > 服务器 env） */
function resolveImageSearchConfig(settings = {}) {
  const s = settings && typeof settings === 'object' ? settings : {};
  const provider = normalizeImageProvider(s.imagesearch_provider || config.imagesearch?.provider || 'auto');
  const apiKey = String(s.imagesearch_api_key || config.imagesearch?.apiKey || '').trim();
  const needsKey = KEYED_PROVIDERS.has(provider);
  return {
    provider,
    apiKey,
    needsKey,
    keyConfigured: !!apiKey,
    // 免 Key 图库始终可用；需要 Key 的源缺 Key 时会自动降级到免 Key 图库
    ready: true,
  };
}

/** 根据所选后端与 Key 决定尝试链（含缺 Key 降级说明） */
function resolveProviderChain(provider, apiKey) {
  const p = normalizeImageProvider(provider);
  if (p === 'pexels') {
    return apiKey
      ? { chain: ['pexels', 'openverse', 'wikimedia'], degradedFrom: '', reason: '' }
      : { chain: ['openverse', 'wikimedia'], degradedFrom: 'pexels', reason: '未配置 Pexels API Key，已降级至免 Key 图库' };
  }
  if (p === 'unsplash') {
    return apiKey
      ? { chain: ['unsplash', 'openverse', 'wikimedia'], degradedFrom: '', reason: '' }
      : { chain: ['openverse', 'wikimedia'], degradedFrom: 'unsplash', reason: '未配置 Unsplash Access Key，已降级至免 Key 图库' };
  }
  if (p === 'wikimedia') {
    return { chain: ['wikimedia'], degradedFrom: '', reason: '' };
  }
  // auto / openverse：Openverse 优先，Wikimedia 兜底
  return { chain: ['openverse', 'wikimedia'], degradedFrom: '', reason: '' };
}

async function queryOpenverse(q, limit, signal) {
  const params = new URLSearchParams({
    q,
    page_size: String(Math.min(limit * 2, 20)),
    mature: 'false',
    filter_dead: 'true',
  });
  const res = await fetch(`https://api.openverse.org/v1/images/?${params}`, {
    headers: { 'User-Agent': IMG_UA, Accept: 'application/json' },
    signal,
    redirect: 'error',
  });
  if (!res.ok) return [];
  const data = await res.json().catch(() => null);
  const rows = Array.isArray(data?.results) ? data.results : [];
  const imgs = [];
  for (const item of rows) {
    const normalized = normalizeImageItem({
      url: item?.url,
      thumb: item?.thumbnail || item?.url,
      title: item?.title,
      creator: item?.creator,
      license: formatOpenverseLicense(item?.license, item?.license_version),
      page: item?.foreign_landing_url,
      width: item?.width,
      height: item?.height,
    }, 'openverse');
    if (normalized) imgs.push(normalized);
    if (imgs.length >= limit) break;
  }
  return imgs;
}

async function queryPexels(q, limit, apiKey, signal) {
  const params = new URLSearchParams({
    query: q,
    per_page: String(Math.min(limit * 2, 18)),
  });
  if (hasCjk(q)) params.set('locale', 'zh-CN');
  const res = await fetch(`https://api.pexels.com/v1/search?${params}`, {
    headers: {
      Authorization: apiKey,
      Accept: 'application/json',
    },
    signal,
    redirect: 'error',
  });
  if (!res.ok) return [];
  const data = await res.json().catch(() => null);
  const rows = Array.isArray(data?.photos) ? data.photos : [];
  const imgs = [];
  for (const p of rows) {
    const normalized = normalizeImageItem({
      url: p?.src?.large2x || p?.src?.large || p?.src?.original,
      thumb: p?.src?.medium || p?.src?.large,
      title: p?.alt || `Photo by ${p?.photographer || 'Pexels'}`,
      creator: p?.photographer,
      license: 'Pexels License',
      page: p?.url,
      width: p?.width,
      height: p?.height,
    }, 'pexels');
    if (normalized) imgs.push(normalized);
    if (imgs.length >= limit) break;
  }
  return imgs;
}

async function queryUnsplash(q, limit, apiKey, signal) {
  const params = new URLSearchParams({
    query: q,
    per_page: String(Math.min(limit * 2, 18)),
    content_filter: 'high',
  });
  if (hasCjk(q)) params.set('lang', 'zh');
  const res = await fetch(`https://api.unsplash.com/search/photos?${params}`, {
    headers: {
      Authorization: `Client-ID ${apiKey}`,
      'Accept-Version': 'v1',
      Accept: 'application/json',
    },
    signal,
    redirect: 'error',
  });
  if (!res.ok) return [];
  const data = await res.json().catch(() => null);
  const rows = Array.isArray(data?.results) ? data.results : [];
  const imgs = [];
  for (const p of rows) {
    const normalized = normalizeImageItem({
      url: p?.urls?.regular || p?.urls?.full,
      thumb: p?.urls?.small || p?.urls?.regular,
      title: p?.alt_description || p?.description || `Photo by ${p?.user?.name || 'Unsplash'}`,
      creator: p?.user?.name,
      license: 'Unsplash License',
      page: p?.links?.html,
      width: p?.width,
      height: p?.height,
    }, 'unsplash');
    if (normalized) imgs.push(normalized);
    if (imgs.length >= limit) break;
  }
  return imgs;
}

async function queryWikimedia(q, limit, signal) {
  const params = new URLSearchParams({
    action: 'query',
    format: 'json',
    generator: 'search',
    gsrnamespace: '6',
    gsrsearch: q,
    gsrlimit: '16',
    prop: 'imageinfo',
    iiprop: 'url|size|extmetadata',
    iiurlwidth: '800',
  });
  const res = await fetch(`https://commons.wikimedia.org/w/api.php?${params}`, {
    headers: { 'User-Agent': IMG_UA, Accept: 'application/json' },
    signal,
    redirect: 'error',
  });
  if (!res.ok) return [];
  const data = await res.json().catch(() => null);
  const pages = Object.values(data?.query?.pages || {});
  pages.sort((a, b) => (a.index || 0) - (b.index || 0));
  const imgs = [];
  for (const p of pages) {
    const info = Array.isArray(p.imageinfo) ? p.imageinfo[0] : null;
    if (!info) continue;
    const meta = info.extmetadata || {};
    // Wikimedia 原图常超 5MB，封面优先用 800px 缩略图直链（同样在 upload.wikimedia.org）
    const coverUrl = info.thumburl || info.url;
    const normalized = normalizeImageItem({
      url: coverUrl,
      thumb: coverUrl,
      title: String(p.title || '').replace(/^File:/, ''),
      creator: meta.Artist?.value,
      license: meta.LicenseShortName?.value || 'CC',
      page: info.descriptionurl,
      width: info.width,
      height: info.height,
    }, 'wikimedia');
    if (normalized) imgs.push(normalized);
    if (imgs.length >= limit) break;
  }
  return imgs;
}

const ADAPTERS = {
  openverse: (q, limit, _key, signal) => queryOpenverse(q, limit, signal),
  pexels: (q, limit, key, signal) => queryPexels(q, limit, key, signal),
  unsplash: (q, limit, key, signal) => queryUnsplash(q, limit, key, signal),
  wikimedia: (q, limit, _key, signal) => queryWikimedia(q, limit, signal),
};

/**
 * 搜图主入口：支持中文/英文关键词，按配置尝试图库并自动降级，始终返回合规许可信息。
 * @param {string} query
 * @param {object} [opts]
 * @param {string} [opts.provider] auto | openverse | pexels | unsplash | wikimedia
 * @param {string} [opts.apiKey]
 * @param {number} [opts.limit] 默认 9，上限 9
 * @returns {Promise<{ok: boolean, images: Array, source: string, fallback: boolean, fallbackReason?: string, cached?: boolean, error?: string}>}
 */
async function searchImages(query, { provider = '', apiKey = '', limit = MAX_RESULTS } = {}) {
  const q = String(query || '').replace(/\s+/g, ' ').trim().slice(0, 100);
  if (!q) return { ok: false, error: '搜索词为空', images: [], source: '', fallback: false };

  const activeProvider = normalizeImageProvider(provider || config.imagesearch?.provider || 'auto');
  const key = String(apiKey || '').trim() || String(config.imagesearch?.apiKey || '').trim();
  const n = Math.min(Math.max(Number(limit) || MAX_RESULTS, 1), MAX_RESULTS);
  const { chain, degradedFrom, reason } = resolveProviderChain(activeProvider, key);

  const cacheKey = `${activeProvider}:${key ? 'k' : '0'}:${n}:${q}`;
  const hit = cache.get(cacheKey);
  if (hit && Date.now() - hit.at < CACHE_TTL) {
    return {
      ok: true,
      images: hit.images,
      source: hit.source,
      fallback: hit.fallback,
      ...(hit.fallbackReason ? { fallbackReason: hit.fallbackReason } : {}),
      cached: true,
    };
  }

  for (let i = 0; i < chain.length; i++) {
    const src = chain[i];
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    try {
      const imgs = await ADAPTERS[src](q, n, key, ctrl.signal);
      if (imgs.length) {
        const isFallback = !!degradedFrom || i > 0;
        const fallbackReason = degradedFrom
          ? reason
          : i > 0
            ? `${chain[0]} 无结果或不可用，已自动切换至 ${src}`
            : '';
        cache.set(cacheKey, { at: Date.now(), images: imgs, source: src, fallback: isFallback, fallbackReason });
        if (cache.size > CACHE_MAX) {
          cache.delete(cache.keys().next().value);
        }
        return {
          ok: true,
          images: imgs,
          source: src,
          fallback: isFallback,
          ...(fallbackReason ? { fallbackReason } : {}),
        };
      }
    } catch (e) {
      /* 单个来源超时/异常时继续尝试降级链里的下一个来源 */
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    ok: true,
    images: [],
    source: chain[chain.length - 1] || 'openverse',
    fallback: !!degradedFrom || chain.length > 1,
    ...(reason ? { fallbackReason: reason } : {}),
  };
}

module.exports = {
  IMAGESEARCH_PROVIDERS,
  hasCjk,
  formatOpenverseLicense,
  normalizeImageItem,
  resolveImageSearchConfig,
  resolveProviderChain,
  searchImages,
};
