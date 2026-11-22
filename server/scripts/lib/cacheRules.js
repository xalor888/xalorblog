/**
 * 缓存响应头的纯判据（零网络、零 DB），供离线测试与生产采样脚本共用。
 */

'use strict';

/** `/assets/*` 必须是 public + 1 年 + immutable。 */
function isImmutableAsset(cacheControl) {
  const cc = String(cacheControl || '').toLowerCase();
  return cc.includes('public')
    && /max-age=31536000/.test(cc)
    && cc.includes('immutable');
}

/** HTML 与 API 必须 no-store（不允许任何中间层缓存）。 */
function isNoStore(cacheControl) {
  return /no-store/i.test(String(cacheControl || ''));
}

/**
 * ESA/Edge 的重复请求命中率。
 * @param {string[]} states 每次请求的 x-site-cache-status（HIT/MISS/…）
 */
function hitRatio(states) {
  const list = Array.isArray(states) ? states : [];
  if (!list.length) return 0;
  const hits = list.filter((s) => String(s || '').toUpperCase() === 'HIT').length;
  return hits / list.length;
}

module.exports = { isImmutableAsset, isNoStore, hitRatio };
