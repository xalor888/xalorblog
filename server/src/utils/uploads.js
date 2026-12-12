/**
 * 上传目录的文件系统工具（不碰 DB，便于单测）。
 *
 * 目录约定：顶层是历史上传，`ai/` 是 AI 写作助手转存的外链图。
 * 只支持一层子目录 —— 与 `utils/sanitize.js` 的 `safeUploadRel` 同一套规则，
 * 两处必须一致：白名单接受而这里列不出来（或反之），就会出现
 * 「能设成封面但图片管理里看不到」「孤儿清理扫不到」这类只增不减的泄漏。
 *
 * 为什么不用递归：递归会把 `node_modules` 式的意外目录也扫进来，
 * 而删除/引用判定每多一层就要多一套边界。当前只有 ai/ 一层生产者。
 */

const fs = require('fs');
const path = require('path');

/**
 * 派生缩略图目录（相对 uploadDir）。
 *
 * 这是**服务端自己生成**的派生文件，不是用户上传的原图：
 *   - 图片管理页不该把每张缩略图列成一个「可删的上传文件」；
 *   - 孤儿清理按「有没有被正文/设置引用」判定，缩略图永远不被引用，
 *     不排除的话上线 24 小时后会被整批删掉，主页封面又退回原图。
 * 所以列表/清理/配额统计都要显式跳过它。
 */
const THUMB_DIR = 'thumbs';

/**
 * 生成单张缩略图（`<uploadDir>/thumbs/<rel>.webp`，最长边 160px）。
 *
 * 用 ImageMagick 的 `convert`：服务器上没有 sharp，也不想为一次上传引入
 * 原生编译依赖。同步执行在这个已经写完盘的请求里，几百毫秒可接受；
 * 任何失败都静默返回 null —— 缩略图是优化项，不能让它把上传变成失败。
 *
 * @param {string} uploadDir 上传根目录
 * @param {string} rel 相对 uploadDir 的路径（可含一层子目录，如 `ai/x.png`）
 * @returns {string|null} 生成的相对路径（`thumbs/ai/x.webp`），失败为 null
 */
function makeThumb(uploadDir, rel) {
  if (!rel || !/\.(jpe?g|png|webp)$/i.test(rel)) return null;
  const src = path.join(uploadDir, rel);
  const destRel = `${THUMB_DIR}/${rel.replace(/\.[^.]+$/, '')}.webp`;
  const dest = path.join(uploadDir, destRel);
  try {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    require('child_process').execFileSync('convert', [
      src,
      '-auto-orient',
      '-strip',
      '-resize', '160x160>',
      '-quality', '78',
      dest,
    ], { stdio: 'pipe', timeout: 15000 });
    return fs.existsSync(dest) ? destRel : null;
  } catch (e) {
    return null;
  }
}
/**
 * 校验上传的 SVG 字节内容是否安全（纯函数，便于离线单测）。
 *
 * 相比旧版只枚举 5 个事件（onload/onerror/onbegin/onend/onrepeat），收紧为：
 *   1. 解码常见数字实体（&#x6a; / &#106;）后再扫，防 `jav&#x61;script:` 绕过；
 *   2. 拦截全部 `on*` 事件属性（含属性名与 `=` 间的空白，如 `onclick =`、`onfocus=`、`onmouseover=`）；
 *   3. 拦截可执行/嵌入标签（script/iframe/embed/object/foreignobject）、XXE/HTML 双解析、
 *      xml-stylesheet、SMIL `attributeName="on..."` / `href`、以及 `javascript:`/`vbscript:`/`data:text/html`；
 *   4. 正常矢量图标（含 `<svg>`/`<path>`/`version=`/`font-size=` 等）全部放行。
 */
function decodeBasicEntities(s) {
  return s
    .replace(/&#x([0-9a-f]+);?/gi, (_, hex) => {
      const cp = parseInt(hex, 16);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    })
    .replace(/&#(\d+);?/g, (_, dec) => {
      const cp = parseInt(dec, 10);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    });
}

const SVG_DANGER_RE = new RegExp(
  [
    '<script',
    '<iframe',
    '<embed',
    '<object',
    '<foreignobject',
    '(?:[\\s/<])on[a-z]{2,}\\s*=',
    'attributename\\s*=\\s*["\']\\s*(?:on[a-z]+|(?:xlink:)?href)',
    'javascript\\s*:',
    'vbscript\\s*:',
    'data\\s*:\\s*(?:text\\/html|image\\/svg\\+xml)',
    '<!entity',
    '<!doctype\\s+html',
    '<\\?xml-stylesheet',
    '(?:xlink:)?href\\s*=\\s*["\']\\s*(?:javascript|vbscript|data\\s*:)',
  ].join('|'),
  'i'
);

function validateSvgBuffer(buffer) {
  if (!Buffer.isBuffer(buffer) || !buffer.length) return false;
  const raw = buffer.toString('utf8');
  if (!raw.toLowerCase().includes('<svg')) return false;
  const normalized = decodeBasicEntities(raw);
  return !SVG_DANGER_RE.test(raw) && !SVG_DANGER_RE.test(normalized);
}

/** 派生缩略图的相对路径（如 `ai/x.png` → `thumbs/ai/x.webp`）；不支持缩略图或非法路径返回 '' */
function thumbRelFor(rel) {
  const safe = safeUploadRel(rel);
  if (!safe || !/\.(jpe?g|png|webp)$/i.test(safe)) return '';
  return `${THUMB_DIR}/${safe.replace(/\.[^.]+$/, '')}.webp`;
}

/** 删除某张原图对应的派生缩略图（不存在或失败返回 false，不抛错） */
function removeThumb(uploadDir, rel) {
  const destRel = thumbRelFor(rel);
  if (!destRel) return false;
  const root = path.resolve(uploadDir);
  const full = path.resolve(root, destRel);
  if (!full.startsWith(path.join(root, THUMB_DIR) + path.sep)) return false;
  try {
    if (!fs.existsSync(full)) return false;
    fs.unlinkSync(full);
    return true;
  } catch (e) {
    return false;
  }
}

/**
 * 清理 `thumbs/` 下原图已不存在的孤儿缩略图（顶层 + 一层子目录）。
 * 返回删除的缩略图相对路径列表。
 */
function cleanupOrphanThumbs(uploadDir) {
  const root = path.resolve(uploadDir);
  const thumbRoot = path.join(root, THUMB_DIR);
  if (!fs.existsSync(thumbRoot)) return [];
  const validThumbs = new Set();
  for (const f of listUploadFiles(root)) {
    const tr = thumbRelFor(f.rel);
    if (tr) validThumbs.add(tr);
  }
  const removed = [];
  const sweepDir = (dir, prefix) => {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      const rel = prefix ? `${prefix}/${e.name}` : e.name;
      if (e.isFile() && e.name.endsWith('.webp')) {
        const thumbRel = `${THUMB_DIR}/${rel}`;
        if (!validThumbs.has(thumbRel)) {
          try {
            fs.unlinkSync(full);
            removed.push(thumbRel);
          } catch (_) { /* 跳过 */ }
        }
      } else if (e.isDirectory() && !prefix && safeUploadRel(e.name) === e.name) {
        sweepDir(full, e.name);
      }
    }
  };
  sweepDir(thumbRoot, '');
  return removed;
}

const { safeUploadRel } = require('./sanitize');

/** 相对路径（`x.png` / `ai/x.png`）→ 绝对路径；非法或越界返回 '' */
function resolveUploadPath(uploadDir, rel) {
  const safe = safeUploadRel(rel);
  if (!safe) return '';
  const root = path.resolve(uploadDir);
  const full = path.resolve(root, safe);
  // 段校验已排除 .. 与多余层级；这里再确认最终路径确实落在根内。
  // 双重校验不是冗余：Windows 分隔符、符号链接、平台大小写差异都可能让
  // "看起来安全"的拼接跑出根目录。
  if (full !== path.join(root, safe) || !full.startsWith(root + path.sep)) return '';
  return full;
}

/**
 * 列出上传目录中的文件（顶层 + 一层子目录），返回 `{ rel, size, mtime }`。
 * `rel` 是相对 `uploadDir` 的路径，直接用于引用比对与删除。
 */
function listUploadFiles(uploadDir) {
  const root = path.resolve(uploadDir);
  if (!fs.existsSync(root)) return [];
  const out = [];
  const pushFile = (rel) => {
    try {
      const st = fs.statSync(path.join(root, rel));
      if (st.isFile()) out.push({ rel, size: st.size, mtime: st.mtimeMs });
    } catch (e) {
      // 与清理/上传并发：文件刚被删掉，跳过而不是让整个列表 500
    }
  };
  for (const entry of fs.readdirSync(root)) {
    const full = path.join(root, entry);
    let st;
    try {
      st = fs.statSync(full);
    } catch (e) {
      continue;
    }
    if (st.isFile()) {
      // 顶层文件也要过白名单 —— 与子目录名、子文件路径同一套规则。
      //
      // 这里曾经漏了校验：子目录名查了、`ai/x.png` 查了，唯独顶层文件直接 push。
      // 后果是 `uploads/.hidden.png`（或含非法字符的名字）会出现在图片管理页里，
      // 而引用提取（`extractUploadRefs` 的字符类）根本认不出它 ——
      // 于是它永远被判定为「未引用」→ 孤儿清理会删掉它，
      // 但它的引用方（如果存在）又找不到它。**两条规则不一致就出这种事。**
      //
      // 当前顶层文件都由服务端用随机名生成（`[A-Za-z0-9_-]` 开头），
      // 所以这条实际上什么都没挡住；它的价值在于**规则一致**本身 ——
      // 将来若允许用户自定义文件名，这里是唯一的关口。
      if (safeUploadRel(entry) === entry) pushFile(entry);
      continue;
    }
    if (!st.isDirectory()) continue;
    // 派生缩略图不算「上传文件」：见 THUMB_DIR 的说明。
    if (entry === THUMB_DIR) continue;
    // 子目录名同样要过白名单：否则 `list` 会列出 `.git` 之类的内容
    if (safeUploadRel(entry) !== entry) continue;
    for (const sub of fs.readdirSync(full)) {
      if (safeUploadRel(`${entry}/${sub}`) === `${entry}/${sub}`) pushFile(`${entry}/${sub}`);
    }
  }
  return out;
}

/**
 * 从任意文本里提取全部 `/uploads/<rel>` 引用（可含**一层子目录**）。
 *
 * 为什么必须认一层子目录：AI 写作助手转存的图在 `/uploads/ai/<name>`。
 * 旧正则只捕获第一段，于是 ai/ 里的图永远被判定为「未引用」——
 * 图片管理页显示可删、孤儿清理会真的删掉仍在正文里使用的图（破图），
 * 而 `/uploads/list` 又只列顶层，这些文件对站长完全不可见。
 *
 * 这个函数是纯的（不做 IO），所以能离线测；引用收集的 SQL 部分在
 * `routes/admin.js` 的 `collectReferencedUploads` 里。
 */
const UPLOAD_REF_RE = /\/uploads\/([A-Za-z0-9_-][A-Za-z0-9._-]*(?:\/[A-Za-z0-9_-][A-Za-z0-9._-]*)?)/g;

function extractUploadRefs(text, into) {
  const out = into || new Set();
  if (typeof text !== 'string' || !text) return out;
  // 必须重置 lastIndex：正则带 g 且有状态，复用时会从上一次位置继续
  UPLOAD_REF_RE.lastIndex = 0;
  for (const m of text.matchAll(UPLOAD_REF_RE)) {
    out.add(m[1]);
  }
  return out;
}

/**
 * 这个 SQL 条件与 `extractUploadRefs` 的**必要条件**关系：
 * 任何能被提取出引用的文本，一定包含字面量 `/uploads/`。
 * 所以用它做预过滤不会漏行，但能把「读全部文章全文」降到「读有图文章的全文」。
 * 两处必须同步改 —— 有断言钉着（test/uploadRefs.test.js）。
 */
const UPLOAD_REF_SQL_LIKE = '%/uploads/%';

/**
 * 域名配额判定（纯函数，不读盘）：`used` 是目录当前占用，`quota` 是上限（字节）。
 *
 * 为什么需要：上传是唯一「用户能把磁盘写满」的入口 —— 单文件 5MB 上限只管单次，
 * 管不了总量。磁盘写满之后：备份脚本失败、数据库无法写入、整个站点 500，
 * 而现象（「备份失败：请检查凭据」）会把人引到完全错误的方向。
 *
 * 返回 { allowed, used, quota, remaining } —— `allowed` false 时调用方应删掉刚写入的文件。
 * 边界：配额 0 或负数视为「未设置」（不限制）；刚好等于配额允许（不因为多一个字节就全拒）。
 */
function checkUploadQuota(used, quota, incoming = 0) {
  const q = Number(quota) || 0;
  const u = Number(used) || 0;
  const inc = Number(incoming) || 0;
  if (q <= 0) return { allowed: true, used: u, quota: 0, remaining: Infinity };
  const remaining = q - u - inc;
  return { allowed: remaining >= 0, used: u, quota: q, remaining };
}

/** 目录占用（字节，只统计顶层与一层子目录里的普通文件；不跟随符号链接） */
function dirSizeBytes(dir, maxEntries = 20000) {
  let total = 0;
  let entries = 0;
  const statSafe = (p) => {
    try {
      const st = fs.lstatSync(p);
      return st.isFile() ? st.size : 0;
    } catch (e) {
      return 0;
    }
  };
  let top;
  try {
    top = fs.readdirSync(dir, { withFileTypes: true });
  } catch (e) {
    return 0;
  }
  for (const e of top) {
    if (++entries > maxEntries) break;
    if (e.name === THUMB_DIR) continue; // 派生缩略图不计入用户上传配额（见 THUMB_DIR 注释）
    const p = path.join(dir, e.name);
    if (e.isFile()) { total += statSafe(p); continue; }
    if (!e.isDirectory()) continue;
    let sub;
    try {
      sub = fs.readdirSync(p, { withFileTypes: true });
    } catch (err) { continue; }
    for (const s of sub) {
      if (++entries > maxEntries) break;
      if (s.isFile()) total += statSafe(path.join(p, s.name));
    }
  }
  return total;
}

module.exports = {
  resolveUploadPath, listUploadFiles, extractUploadRefs, UPLOAD_REF_SQL_LIKE,
  checkUploadQuota, dirSizeBytes, makeThumb, removeThumb, cleanupOrphanThumbs,
  validateSvgBuffer,
};
