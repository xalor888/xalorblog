/**
 * 编辑器草稿的纯函数部分（D4，无 DB / 无网络，可离线测试）
 *
 * 编辑器此前只有 `sessionStorage` 自动保存：关掉标签页、换设备、清缓存都会丢稿，
 * 而「保存草稿」按钮是**显式**动作 —— 写作过程中没人会每两分钟点一次。
 *
 * 服务端草稿要解决的是三件事，这里各自用纯函数锁住：
 *   1. **幂等合并**：自动保存是「每 N 秒一次」的，网络慢时两个请求会乱序到达。
 *      用单调递增的 `rev` 做乐观并发控制 —— 旧版本不许覆盖新版本。
 *   2. **归属隔离**：草稿按 `article_id` 唯一（新文章用 `0`），并且必须带
 *      `updated_by`，否则多管理员环境下会互相覆盖。
 *   3. **体积上限**：草稿正文与正式文章同一口径（100k 字符），超出直接拒绝，
 *      而不是悄悄截断 —— 截断后再保存等于丢稿，且用户不会收到任何提示。
 */

'use strict';

/** 草稿正文上限：与 admin.js 里 cleanMarkdown(content, 100000) 保持一致 */
const MAX_DRAFT_CONTENT = 100000;
/** 草稿标题上限：与 articles.title 的 200 一致 */
const MAX_DRAFT_TITLE = 200;
/** 未保存到任何文章的新稿，统一挂在 article_id = 0 上 */
const NEW_ARTICLE_ID = 0;

/**
 * 草稿主键。`article_id` 为 0 表示「还没保存过的新文章」。
 * 返回 null 表示参数非法（调用方必须 400，而不是静默落到 0 —— 那会让
 * 所有「加载失败」的文章共用同一份草稿，互相覆盖）。
 */
function draftKey(articleId) {
  if (articleId === undefined || articleId === null || articleId === '') return NEW_ARTICLE_ID;
  const n = Number(articleId);
  if (!Number.isInteger(n) || n < 0) return null;
  return n;
}

function clip(text, max) {
  return String(text == null ? '' : text).slice(0, max);
}

/**
 * 规范化一份草稿载荷。
 *
 * 只收白名单字段：草稿不是「随便存个 JSON」的袋子，否则它会变成绕过文章字段校验的
 * 第二条写入路径（例如把 status 改成 published、把 cover 写成 javascript: URL）。
 * 返回值里 `error` 非空表示应拒绝。
 */
function normalizeDraft(input) {
  const src = input && typeof input === 'object' ? input : {};
  const articleId = draftKey(src.article_id);
  if (articleId === null) return { error: '文章 ID 不合法' };

  const title = clip(src.title, MAX_DRAFT_TITLE);
  const content = String(src.content == null ? '' : src.content);
  if (content.length > MAX_DRAFT_CONTENT) {
    return { error: `草稿正文超过 ${MAX_DRAFT_CONTENT} 字符上限` };
  }

  const rev = Number(src.rev);
  if (!Number.isInteger(rev) || rev < 0) return { error: '版本号不合法' };

  return {
    article_id: articleId,
    title,
    content,
    // slug / cover / category_id / tags 等只作为「恢复时回填表单」用，
    // 保存正式文章时仍走 PUT /articles/:id 的完整校验。
    slug: clip(src.slug, 220),
    cover: clip(src.cover, 500),
    summary: clip(src.summary, 500),
    category_id: src.category_id === undefined || src.category_id === null || src.category_id === ''
      ? null
      : (Number.isInteger(Number(src.category_id)) && Number(src.category_id) > 0 ? Number(src.category_id) : null),
    tags: Array.isArray(src.tags) ? src.tags.slice(0, 20).map((t) => clip(t, 50)).filter(Boolean) : [],
    published_at: clip(src.published_at, 32),
    rev,
  };
}

/**
 * 乐观并发判定。
 *
 * `storedRev` 是库里当前的版本；`incomingRev` 是客户端这次提交的版本。
 * 规则：只接受 **严格更大** 的版本。相等也不行 —— 相等意味着同一个版本被重复提交，
 * 再写一次只会白增一次写放大，还会把 `updated_at` 刷新成「刚刚」，
 * 让「草稿多久没动过」这个信息失真。
 */
function shouldApplyDraft(storedRev, incomingRev) {
  const stored = Number.isInteger(storedRev) ? storedRev : -1;
  const incoming = Number(incomingRev);
  if (!Number.isInteger(incoming) || incoming < 0) return false;
  return incoming > stored;
}

/**
 * 恢复草稿时的「新鲜度」判定：库里的草稿比文章本体还旧，就没有恢复价值。
 * 返回 true 表示应该提示恢复。
 *
 * 注意 `articleUpdatedAt` 为空（文章还没保存过）时**永远**提示恢复 ——
 * 新文章没有「本体时间」可比，草稿就是唯一内容。
 */
function draftIsNewer(draftUpdatedAt, articleUpdatedAt) {
  const d = Date.parse(String(draftUpdatedAt || ''));
  if (!Number.isFinite(d)) return false;
  const a = Date.parse(String(articleUpdatedAt || ''));
  if (!Number.isFinite(a)) return true;
  return d > a;
}

module.exports = {
  MAX_DRAFT_CONTENT,
  MAX_DRAFT_TITLE,
  NEW_ARTICLE_ID,
  draftKey,
  normalizeDraft,
  shouldApplyDraft,
  draftIsNewer,
};
