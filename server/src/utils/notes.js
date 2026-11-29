/**
 * 手记（notes）共用工具
 * 供公开路由（routes/notes.js）、主页摘要（routes/home.js）、
 * 主页版 SEO（routes/feed.js）与后台（routes/admin.js）复用，
 * 避免「列表字段白名单」在多处各写一份导致漂移。
 */

const { plainText } = require('./markdownText');
const { safeCover } = require('./sanitize');

/** 单条手记最多图片数（与前端九宫格一致） */
const MAX_NOTE_IMAGES = 9;
/** 列表摘要长度 */
const EXCERPT_LEN = 200;

/**
 * 列表缩略图的派生地址。
 *
 * 列表里封面只占 38–40px，却直接引用原图 —— 实测一张手机照片 840KB，
 * 首屏六条手记就是 5MB，而且每条都要在边缘节点各走一次 450ms。
 * 服务端在 `/uploads/thumbs/<name>.webp` 预生成 160px 版本（见
 * `server/scripts/make-thumbs.js` 与 nginx 的 `/uploads/thumbs/` 直出），
 * 这里只负责把 `/uploads/x.jpg` 映射过去；没有缩略图时前端 onerror 回退原图。
 *
 * 外链封面（https://…）不动：我们无法替第三方生成缩略图。
 */
const THUMB_DIR = 'thumbs';

function thumbUrl(url) {
  if (typeof url !== 'string' || !url.startsWith('/uploads/')) return url;
  const rel = url.slice('/uploads/'.length);
  if (!rel || rel.startsWith(`${THUMB_DIR}/`)) return url;
  const dot = rel.lastIndexOf('.');
  const base = dot > 0 ? rel.slice(0, dot) : rel;
  // 只处理一层子目录（ai/xxx.jpg）：thumbs 目录结构保持一致
  return `/uploads/${THUMB_DIR}/${base}.webp`;
}

/** 图片列（JSON 字符串或已是数组）→ 数组；脏值一律降级为空数组。
 *  两条入口必须走同一套过滤：原来数组分支直接 `return raw`，于是调用方传进来的
 *  非字符串项（对象/数字）会原样进 noteSummary 的 cover 与 image_count，
 *  而字符串分支是过滤过的 —— 同一份数据两条路给出两种结果，属"看起来对称"的典型。 */
function parseImages(raw) {
  let list = [];
  if (Array.isArray(raw)) {
    list = raw;
  } else if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      list = Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      list = [];
    }
  }
  return list.filter((u) => typeof u === 'string' && u).slice(0, MAX_NOTE_IMAGES);
}

/**
 * 清洗图片列表：逐项走 safeCover（站内 /uploads 白名单或 http(s) 外链），
 * 上限 MAX_NOTE_IMAGES 张。返回可直接入库的 JSON 字符串。
 */
function serializeImages(input) {
  const list = Array.isArray(input) ? input : [];
  const cleaned = [];
  for (const item of list) {
    if (cleaned.length >= MAX_NOTE_IMAGES) break;
    const safe = safeCover(String(item ?? ''));
    if (safe) cleaned.push(safe);
  }
  return JSON.stringify(cleaned);
}

/** 从正文生成纯文本摘要 */
function buildExcerpt(content, len = EXCERPT_LEN) {
  return plainText(content).slice(0, len);
}

/**
 * 列表安全字段：**绝不含 content**。
 * 手记正文只在详情接口以 AES-GCM 密文下发。
 */
function noteSummary(row) {
  const images = parseImages(row.images);
  return {
    id: row.id,
    excerpt: row.excerpt || buildExcerpt(row.content),
    cover: images[0] || '',
    // 列表用缩略图，详情页仍用原图（灯箱要清晰度）
    cover_thumb: thumbUrl(images[0] || ''),
    image_count: images.length,
    mood: row.mood || '',
    location: row.location || '',
    likes: Number(row.likes || 0),
    is_pinned: !!row.is_pinned,
    status: row.status,
    published_at: row.published_at || row.created_at,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

module.exports = {
  MAX_NOTE_IMAGES,
  EXCERPT_LEN,
  parseImages,
  thumbUrl,
  serializeImages,
  buildExcerpt,
  noteSummary,
};
