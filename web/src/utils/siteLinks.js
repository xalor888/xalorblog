/**
 * 双站互链基址 + 站点级公开链接（RSS）的唯一生成处。
 *
 * 两个入口部署在不同域名（hash 路由）：
 *   - 博客：blog.xalor.cn（index.html 入口）
 *   - 个人主页：xalor.cn（home.html 入口）
 * 导航里的跨站项必须走这里，避免把域名散落在组件里（换域名只改 .env）。
 *
 * 另有 RSS：Layout / home Layout / index.html / home.html 曾各自硬编码
 * `/api/rss.xml`。一旦把 `VITE_API_PREFIX` 改成 `/api-v2`（生产推荐随机前缀），
 * 页面上的 RSS 链接全部落到不存在的路径，而构建不会报错 —— 典型的
 * 「配置改了、链接死了」。因此 RSS 也必须从这里生成。
 */
function trim(url) {
  return String(url || '').replace(/\/+$/, '');
}

// `import.meta.env` 由 Vite/构建期注入；直接 import 时（构建门禁、其他 Node
// 消费方）它是 undefined。这里统一兜底为空对象，链接函数仍可离线验证。
const ENV = (import.meta && import.meta.env) || {};

export const BLOG_URL = trim(ENV.VITE_BLOG_URL || 'https://blog.xalor.cn');
export const HOME_URL = trim(ENV.VITE_HOME_URL || 'https://xalor.cn');

/** 拼博客站的 hash 路由地址：#/articles → https://blog.xalor.cn/#/articles */
export function blogUrl(hashPath = '') {
  const p = String(hashPath || '').replace(/^\/+/, '');
  return p ? `${BLOG_URL}/#/${p}` : `${BLOG_URL}/`;
}

/** 拼个人主页的 hash 路由地址 */
export function homeUrl(hashPath = '') {
  const p = String(hashPath || '').replace(/^\/+/, '');
  return p ? `${HOME_URL}/#/${p}` : `${HOME_URL}/`;
}

const DEFAULT_API_PREFIX = '/api';

/** 归一化 API 前缀：去掉尾部斜杠，空值回退默认；只允许站内绝对路径。 */
export function normalizeApiPrefix(raw) {
  const value = String(raw ?? '').trim();
  if (!value) return DEFAULT_API_PREFIX;
  if (!value.startsWith('/') || value.startsWith('//') || /\s/.test(value)) return DEFAULT_API_PREFIX;
  return value.replace(/\/+$/, '') || DEFAULT_API_PREFIX;
}

/** 拼同源 API 路径：统一走归一化后的 VITE_API_PREFIX，避免硬编码 /api */
export function apiHref(subPath = '', rawPrefix = ENV.VITE_API_PREFIX) {
  const clean = String(subPath || '').replace(/^\/+/, '');
  const prefix = normalizeApiPrefix(rawPrefix);
  return clean ? `${prefix}/${clean}` : prefix;
}

/** RSS 地址：始终与配置的 API 前缀同源。 */
export function rssHref(rawPrefix = ENV.VITE_API_PREFIX) {
  return apiHref('rss.xml', rawPrefix);
}
