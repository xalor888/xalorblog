/**
 * 草稿新鲜度判定（前端侧，与 server/src/utils/editorDraft.js 的 `draftIsNewer` 同语义）。
 *
 * 为什么不直接 import 服务端那个文件：`web/` 与 `server/` 是两个独立的包，
 * 跨目录引用会让 Vite 把服务端 CommonJS 代码打进浏览器包，而且 `server/` 里
 * 那些 `require('crypto')` 在浏览器里根本不存在。两边各留一份、用同一组用例锁住语义，
 * 比共享模块更安全 —— 这类 5 行函数分叉的风险远低于打包进 Node 内置模块。
 */

/**
 * 草稿是否比文章本体更新。
 *
 * - 草稿时间不可解析 → false（宁可少弹一次「恢复草稿」）
 * - 文章没有更新时间（新稿还没落库）→ true（草稿就是唯一内容）
 */
export function draftIsNewer(draftUpdatedAt, articleUpdatedAt) {
  const d = Date.parse(String(draftUpdatedAt || ''));
  if (!Number.isFinite(d)) return false;
  const a = Date.parse(String(articleUpdatedAt || ''));
  if (!Number.isFinite(a)) return true;
  return d > a;
}
