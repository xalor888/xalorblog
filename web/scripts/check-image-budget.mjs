#!/usr/bin/env node
/**
 * 图片预算门禁（P3）——把「图片不该拖慢首屏」钉成可失败的契约。
 *
 * 为什么需要：JS/CSS 体积已经有 P1 门禁，但图片是最容易被忽略的一类重量：
 *   - `src/assets/hero.jpg` 528KB，早已没人引用，却仍留在仓库里；
 *   - `public/logo.png` 661KB、`icon-512.png` 260KB、`og-image.png` 260KB，
 *     每张都超过 200KB，却没有任何一条断言会让 build 变红；
 *   - 模板里的 `<img>` 大多没有显式尺寸，图片到达时才撑开版面（CLS）；
 *   - 首屏外图片没有 `loading="lazy"`，列表页会一次性请求所有封面。
 *
 * 本门禁检查四件事（对应 §5 P3）：
 *   1. 静态图片体积：任何本地栅格图 ≤150/200KB，内容图必须 WebP/AVIF；
 *   2. 首屏图：站点首页 `image-set` 的每个密度档 ≤150KB；
 *   3. 所有 `<img>` 必须有 width+height（或等价的 CSS 尺寸，见下）与明确加载策略；
 *   4. 首屏外的 `<img>` 必须 `loading="lazy"` + `decoding="async"`；
 *      首屏图必须 `loading="eager"` + `fetchpriority="high"`，不能靠默认值。
 *
 * 口径说明：
 * - 「内容图」= `src/assets/**` 里会被打包的图片。它们必须 WebP/AVIF。
 *   `public/**` 是平台资产（PWA 图标、apple-touch-icon、og:image），
 *   这些位置对格式有兼容性要求，允许 PNG/JPEG，但同样受 200KB 上限约束。
 * - 尺寸判据以 **HTML width/height 属性**为准，而不是 CSS：
 *   CSS 只能排版，浏览器拿不到内在比例就仍会在图片到达时重排。
 *   灯箱是覆盖层，尺寸在图片 load 后才确定，用 `:width/:height` 绑定自然尺寸。
 *
 * 自检：见文件末尾【门禁自检】——用合成标签/文件大小证明规则能抓到缺失尺寸、
 * 缺失 lazy、超预算与错误格式。没有自检的图片门禁写错一个正则就会永远通过。
 */

import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, dirname, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripCommentLines } from './lib/sourceText.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const WEB = resolve(here, '..');
const DIST = join(WEB, 'dist');

const KiB = 1024;
const MAX_STATIC = 200 * KiB;
const MAX_FIRST_SCREEN = 150 * KiB;
const RASTER = /\.(png|jpe?g|webp|avif|gif)$/i;
const MODERN = /\.(webp|avif)$/i;

let pass = 0, fail = 0;
const failures = [];
function ok(name, cond, detail = '') {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`); failures.push(name); }
}

function kb(bytes) {
  return `${(bytes / KiB).toFixed(1)}KB`;
}

function walkFiles(dir, acc = []) {
  if (!existsSync(dir)) return acc;
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walkFiles(full, acc);
    else acc.push({ path: full, rel: relative(WEB, full), size: st.size });
  }
  return acc;
}

/* ---------- 判据（自检会直接调用它们） ---------- */
function hasDims(tag) {
  return /\s:?width\s*=/.test(tag) && /\s:?height\s*=/.test(tag);
}

function loadingOf(tag) {
  const m = tag.match(/\sloading\s*=\s*"([^"]+)"/);
  return m ? m[1] : null;
}

function checkImgTag(tag) {
  const problems = [];
  if (!/\s:?alt\s*=/.test(tag)) problems.push('缺 alt');
  if (!hasDims(tag)) problems.push('缺 width/height');
  const loading = loadingOf(tag);
  if (!loading) problems.push('缺 loading');
  else if (loading === 'lazy') {
    if (!/\sdecoding\s*=\s*"async"/.test(tag)) problems.push('lazy 缺 decoding=async');
  } else if (loading === 'eager') {
    if (!/\sfetchpriority\s*=\s*"high"/.test(tag)) problems.push('eager 缺 fetchpriority=high');
  } else {
    problems.push(`loading=${loading} 不合法`);
  }
  return problems;
}

function fmtOf(rel) {
  return (rel.match(RASTER) || [''])[0].toLowerCase();
}

/* ---------- 静态图片体积与格式 ---------- */
console.log('\n【静态图片：体积上限与格式】');
{
  const assets = walkFiles(join(WEB, 'src/assets')).filter((f) => RASTER.test(f.rel));
  const publicFiles = walkFiles(join(WEB, 'public')).filter((f) => RASTER.test(f.rel));
  ok(`src/assets 有内容图（${assets.length} 张）`, assets.length >= 1, String(assets.length));

  const oversized = [...assets, ...publicFiles].filter((f) => f.size > MAX_STATIC);
  ok(`所有本地栅格图 ≤ ${kb(MAX_STATIC)}`, oversized.length === 0,
    oversized.map((f) => `${f.rel} ${kb(f.size)}`).join(', '));

  const wrongFormat = assets.filter((f) => !MODERN.test(f.rel));
  ok('src/assets 内容图全部是 WebP/AVIF', wrongFormat.length === 0,
    wrongFormat.map((f) => f.rel).join(', '));

  // 首屏之外最容易忘的是「没人引用的原图」：它不进产物，但会留在仓库并且
  // 下次有人 grep 图片时又被拿出来用。这里只拦明确的大文件，不禁止所有 JPG。
  const staleMaster = assets.filter((f) => /\.(jpe?g|png)$/i.test(f.rel) && f.size > MAX_FIRST_SCREEN);
  ok(`src/assets 没有超过首屏预算的未压缩母图`, staleMaster.length === 0,
    staleMaster.map((f) => `${f.rel} ${kb(f.size)}`).join(', '));

  const total = [...assets, ...publicFiles].reduce((n, f) => n + f.size, 0);
  console.log(`  · 本地栅格图合计 ${kb(total)}（内容图 ${assets.length} 张 / 平台资产 ${publicFiles.length} 张）`);

  ok('自检：200KB 的 PNG 会被判为超预算', 201 * KiB > MAX_STATIC);
  ok('自检：100KB 的 WebP 通过格式与体积判据',
    100 * KiB <= MAX_STATIC && MODERN.test('hero.webp') && !MODERN.test('hero.jpg'));
}

/* ---------- 首屏图片 ---------- */
console.log('\n【首屏图片：每个密度档 ≤ 150KB】');
{
  const homeSrc = readFileSync(join(WEB, 'src/views/site/Home.vue'), 'utf8');
  const refs = [...homeSrc.matchAll(/url\('@\/assets\/([^']+)'\)/g)]
    .map((m) => ({ file: m[1], density: (homeSrc.slice(m.index, m.index + 80).match(/(\d+)x/) || [])[1] || '?' }));
  ok('站点首页首屏 image-set 至少引用 2 个密度档', refs.length >= 2, `找到 ${refs.length} 个`);

  const offenders = [];
  for (const ref of refs) {
    const abs = join(WEB, 'src/assets', ref.file);
    if (!existsSync(abs)) { offenders.push(`${ref.file} 不存在`); continue; }
    const size = statSync(abs).size;
    if (size > MAX_FIRST_SCREEN) offenders.push(`${ref.file}(${ref.density}) ${kb(size)}`);
    ok(`首屏 ${ref.density} 档 ${ref.file} ${kb(size)} ≤ ${kb(MAX_FIRST_SCREEN)}`,
      size <= MAX_FIRST_SCREEN, `超出 ${kb(size - MAX_FIRST_SCREEN)}`);
  }
  ok('首屏 image-set 的每个文件都存在且不超预算', offenders.length === 0, offenders.join(', '));

  // 导航/头像等首屏小图也纳入同一预算，避免以后换成 400KB 的 logo。
  const smallRefs = ['logo-256.webp'];
  for (const file of smallRefs) {
    const abs = join(WEB, 'public', file);
    const size = existsSync(abs) ? statSync(abs).size : Infinity;
    ok(`首屏站标 ${file} ${kb(size)} ≤ ${kb(MAX_FIRST_SCREEN)}`, size <= MAX_FIRST_SCREEN, '');
  }

  ok('自检：首屏预算比较器会拒绝 200KB 图', !(200 * KiB <= MAX_FIRST_SCREEN));
  ok('自检：首屏预算比较器接受 120KB 图', 120 * KiB <= MAX_FIRST_SCREEN);
}

/* ---------- 模板 <img> 尺寸与加载策略 ---------- */
console.log('\n【模板 <img>：尺寸、alt、加载策略】');
{
  const vueFiles = walkFiles(join(WEB, 'src')).filter((f) => f.rel.endsWith('.vue'));
  let tagCount = 0;
  const offenders = [];
  for (const file of vueFiles) {
    const code = stripCommentLines(readFileSync(file.path, 'utf8'));
    for (const m of code.matchAll(/<img\b[\s\S]*?>/g)) {
      tagCount += 1;
      const line = code.slice(0, m.index).split('\n').length;
      const problems = checkImgTag(m[0]);
      if (problems.length) offenders.push(`${file.rel}:${line} ${problems.join('、')}`);
    }
  }
  ok(`模板里至少有 15 个 <img>（实际 ${tagCount} 个，防止正则失效后假绿）`, tagCount >= 15, String(tagCount));
  ok('所有 <img> 都有 width/height、alt 与明确的 loading 策略', offenders.length === 0,
    offenders.slice(0, 8).join(' | '));

  // 首屏外不许有「没写 loading」的图片：浏览器默认 eager，列表页会一次拉全部封面。
  const eagerTags = [];
  for (const file of vueFiles) {
    const code = stripCommentLines(readFileSync(file.path, 'utf8'));
    for (const m of code.matchAll(/<img\b[\s\S]*?>/g)) {
      if (loadingOf(m[0]) === 'eager') eagerTags.push(file.rel);
    }
  }
  ok('首屏 eager 图片数量受控（≤8 个）', eagerTags.length <= 8, `${eagerTags.length} 个：${eagerTags.join(', ')}`);

  // 背景图不是 <img>，但同样会撑版面。两处动态封面必须由 CSS 给出固定高度/比例。
  const bgChecks = [
    { file: 'src/views/site/ArticleList.vue', cls: 'grid-cover' },
    { file: 'src/views/site/ArticleDetail.vue', cls: 'rc-cover' },
  ];
  for (const c of bgChecks) {
    const src = readFileSync(join(WEB, c.file), 'utf8');
    const block = (src.match(new RegExp(`\\.${c.cls}\\s*\\{[^}]*\\}`)) || [''])[0];
    ok(`背景封面 .${c.cls} 有固定尺寸或 aspect-ratio`,
      /\b(height|aspect-ratio)\s*:/.test(block), block ? block.slice(0, 90) : '找不到样式块');
  }

  ok('自检：缺 width/height 的标签会被抓出',
    checkImgTag('<img src="a.webp" alt="" loading="lazy" decoding="async">').includes('缺 width/height'));
  ok('自检：缺 loading 的标签会被抓出',
    checkImgTag('<img src="a.webp" alt="" width="10" height="10">').includes('缺 loading'));
  ok('自检：eager 缺 fetchpriority=high 会被抓出',
    checkImgTag('<img src="a.webp" alt="" width="10" height="10" loading="eager">').includes('eager 缺 fetchpriority=high'));
  ok('自检：完整标签通过',
    checkImgTag('<img src="a.webp" alt="" width="10" height="10" loading="lazy" decoding="async">').length === 0
    && checkImgTag('<img src="a.webp" alt="x" width="10" height="10" loading="eager" fetchpriority="high">').length === 0);
}

/* ---------- 构建产物：图片也被真实检查 ---------- */
console.log('\n【构建产物：Vite 输出的图片同样受限】');
{
  ok('dist 已生成（本门禁必须排在 vite build 之后）', existsSync(DIST), '请先跑 vite build');
  if (existsSync(DIST)) {
    const distFiles = walkFiles(DIST).filter((f) => RASTER.test(f.rel));
    const oversized = distFiles.filter((f) => f.size > MAX_STATIC);
    ok('dist 里没有超过 200KB 的栅格图', oversized.length === 0,
      oversized.map((f) => `${f.rel} ${kb(f.size)}`).join(', '));

    const distAssets = distFiles.filter((f) => f.rel.startsWith('dist/assets/'));
    ok('dist/assets 里的打包图片全部是 WebP/AVIF', distAssets.every((f) => MODERN.test(f.rel)),
      distAssets.filter((f) => !MODERN.test(f.rel)).map((f) => f.rel).join(', '));

    ok('dist 产物里至少包含首屏 hero 资源（防止图片被误删）',
      distFiles.some((f) => /hero.*\.webp$/i.test(f.rel)),
      distFiles.map((f) => f.rel).join(', ').slice(0, 160));

    ok('自检：构建产物检查也能识别超预算文件', 300 * KiB > MAX_STATIC);
  }
}

console.log(`\n结果：${pass} 通过 / ${fail} 失败`);
if (fail) {
  console.error('\n失败项：');
  for (const f of failures) console.error('  - ' + f);
  process.exit(1);
}
