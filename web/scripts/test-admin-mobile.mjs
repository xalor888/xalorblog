/**
 * 后台窄屏可用性门禁（D5）。
 *
 * 为什么需要单独一道：后台的响应式退化是**没有症状**的 —— 在 1440px 上开发、
 * 在 1440px 上验收，表格转卡片这段分支可能从来没被走到。等到有人真在手机上
 * 打开，看到的是「内容被横向滚动藏起来」，而不是一个报错。
 *
 * 检查三件事：
 *   A. 窄屏断点只有一个来源（`composables/useMedia.js` 的 820），
 *      且各列表页的媒体查询与它一致 —— 两处断点不一致时，表格已经切成卡片、
 *      而卡片样式还按桌面排，或者反过来。
 *   B. 后台所有列表页在窄屏走卡片分支，且**表格与卡片读同一份 list**：
 *      分成两套数据源必然出现「切窄屏后列表变空」。
 *   C. 卡片上的操作与表格一致（发布/通过/删除），不是功能阉割版。
 *   D. 勾选态按 id 比对（selection 里存的是行对象，直接 includes(item.id) 永远 false）。
 *
 * 自检：合成源码证明「缺卡片分支 / 断点不一致 / 动作缺失 / 勾选态传错」都会变红。
 */

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripCommentLines } from './lib/sourceText.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const SRC = resolve(here, '../src');
const read = (p) => stripCommentLines(readFileSync(resolve(SRC, p), 'utf8'));

let pass = 0;
let fail = 0;
const failures = [];
function ok(name, cond, detail = '') {
  if (cond) {
    pass++;
    console.log(`  ✓ ${name}`);
  } else {
    fail++;
    console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`);
    failures.push(name);
  }
}

const BREAKPOINT = 820;
const media = read('composables/useMedia.js');
const cardList = read('components/admin/MobileCardList.vue');

// 列表页：窄屏必须能从「表格」切到「卡片」。
const LIST_VIEWS = [
  'views/admin/ArticleManage.vue',
  'views/admin/CommentManage.vue',
  'views/admin/LinkManage.vue',
  'views/admin/MessageManage.vue',
  'views/admin/NoteManage.vue',
  'views/admin/TagManage.vue',
  'views/admin/CategoryManage.vue',
  'views/admin/AuditManage.vue',
];

// 带批量选择的列表：勾选态必须按 id 比对。
const SELECTABLE_VIEWS = [
  'views/admin/ArticleManage.vue',
  'views/admin/CommentManage.vue',
  'views/admin/LinkManage.vue',
  'views/admin/MessageManage.vue',
  'views/admin/NoteManage.vue',
];

/** 判定：页面在窄屏走卡片、且卡片与表格共用同一数据源 */
function hasMobileBranch(source) {
  return /v-else-if="(?:!loadFailed && )?isMobile"/.test(source)
    && /<MobileCardList/.test(source)
    && /:items="mobileItems"/.test(source);
}

function itemsFromSameList(source) {
  if (/const mobileItems = computed\(\(\) => list\.value\.map/.test(source)) return true;
  // 带搜索框的页面从 filteredList 取：只要它本身是从 list 派生的，仍是同一份数据。
  return /const mobileItems = computed\(\(\) => filteredList\.value\.map/.test(source)
    && /const filteredList = computed\(\(\) => \{[\s\S]{0,400}?list\.value/.test(source);
}

/** 勾选态必须传 id 数组；直接传 selection（行对象）会让勾选态永远不显示 */
function selectedIdsAreIds(source) {
  return /:selected-ids="selectedIds"/.test(source)
    && /const selectedIds = computed\(\(\) => selection\.value\.map\(\(r\) => r\.id\)\)/.test(source);
}

/**
 * 卡片勾选切换 toggleOne(id)：selection 存的是行对象，
 * 不能用 `selection.value.includes(id)` —— 它永远返回 false，导致取消勾选彻底失效且越点越多。
 */
function toggleOneMatchesById(source) {
  const fn = source.match(/function toggleOne\(id\)[\s\S]*?\n\}/)?.[0] || '';
  if (!fn) return false;
  if (/selection\.value\.includes\(id\)/.test(fn)) return false;
  return /selection\.value\.some\(\(\w+\)\s*=>\s*\w+\.id === id\)/.test(fn)
    && /selection\.value\.filter\(\(\w+\)\s*=>\s*\w+\.id !== id\)/.test(fn);
}

function hasAction(source, key) {
  return new RegExp(`key: '${key}'`).test(source);
}

/**
 * 卡片动作 key 是 UI 语义（approve/reject），接口状态值是 approved/rejected。
 * 直接把 key 透传给 setStatus 会发出 {status:'approve'}，被服务端 REVIEW_STATUS 校验
 * 拒成「非法状态」——而「全部通过」走独立接口，所以表现为「单条失败、全部成功」。
 */
function mapsActionKeyToStatus(source) {
  const fn = source.match(/function onMobileAction\([\s\S]*?\n\}/)?.[0] || '';
  if (!fn) return false;
  if (/setStatus\(row,\s*key\)/.test(fn)) return false;
  return /key === 'approve'[\s\S]{0,40}setStatus\(row, 'approved'\)/.test(fn)
    && /key === 'reject'[\s\S]{0,40}setStatus\(row, 'rejected'\)/.test(fn);
}

function breakpointMatches(mediaSrc) {
  const m = mediaSrc.match(/BREAKPOINT_ADMIN\s*=\s*(\d+)/);
  return m ? Number(m[1]) === BREAKPOINT : false;
}

/* ---------- 自检 ---------- */
console.log('\n【自检：判据能抓到真问题】');
{
  const good = '<MobileCardList v-else-if="!loadFailed && isMobile" :items="mobileItems" /><script>const mobileItems = computed(() => list.value.map(x=>x))</script>';
  ok('正例：窄屏卡片 + 同一数据源通过', hasMobileBranch(good) && itemsFromSameList(good));
  ok('反例：没有卡片分支被判红', !hasMobileBranch('<el-table :data="list" />'));
  ok('反例：卡片用了另一套数据源被判红', !itemsFromSameList('const mobileItems = computed(() => rows.value.map(x=>x))'));
  ok(
    '正例：卡片从 filteredList 取且它派生自 list 通过',
    itemsFromSameList('const mobileItems = computed(() => filteredList.value.map(x=>x))\nconst filteredList = computed(() => { return list.value.filter(Boolean) })')
  );
  ok('反例：selected-ids 直接传行对象被判红', !selectedIdsAreIds('<MobileCardList :selected-ids="selection" />'));
  ok(
    '正例：selected-ids 传 id 数组通过',
    selectedIdsAreIds('<MobileCardList :selected-ids="selectedIds" /><script>const selectedIds = computed(() => selection.value.map((r) => r.id))</script>')
  );
  ok('反例：断点写成 768 被判红', !breakpointMatches('export const BREAKPOINT_ADMIN = 768;'));
  ok('正例：断点 820 通过', breakpointMatches('export const BREAKPOINT_ADMIN = 820;'));
  const badMap = "function onMobileAction({ key, item }) {\n  setStatus(row, key);\n}";
  const goodMap = "function onMobileAction({ key, item }) {\n  if (key === 'approve') setStatus(row, 'approved');\n  else if (key === 'reject') setStatus(row, 'rejected');\n}";
  ok('反例：动作 key 直接当状态传被判红', !mapsActionKeyToStatus(badMap));
  ok('正例：动作 key 显式映射为 approved/rejected 通过', mapsActionKeyToStatus(goodMap));
  const badToggle = 'function toggleOne(id) {\n  if (selection.value.includes(id)) selection.value = selection.value.filter((x) => x !== id);\n}';
  const goodToggle = 'function toggleOne(id) {\n  if (selection.value.some((r) => r.id === id)) selection.value = selection.value.filter((r) => r.id !== id);\n}';
  ok('反例：toggleOne 用 includes(id) 比对行对象被判红', !toggleOneMatchesById(badToggle));
  ok('正例：toggleOne 按 r.id === id 比对通过', toggleOneMatchesById(goodToggle));
}

console.log('\n【A. 断点单一来源】');
{
  ok('useMedia 的断点是 820', breakpointMatches(media), media.match(/BREAKPOINT_ADMIN\s*=\s*\d+/)?.[0] || '');
  for (const view of LIST_VIEWS) {
    const src = read(view);
    ok(`${view} 使用 useIsMobile 而不是自己写 matchMedia`, /useIsMobile\(\)/.test(src) && !/matchMedia\(/.test(src));
  }
}

console.log('\n【B. 列表页窄屏走卡片】');
{
  for (const view of LIST_VIEWS) {
    const src = read(view);
    ok(`${view} 有窄屏卡片分支`, hasMobileBranch(src));
    ok(`${view} 卡片与表格共用 list`, itemsFromSameList(src));
    ok(`${view} 表格在窄屏隐藏（v-else-if 链）`, /<el-table[^>]*v-else-if="!loadFailed"/.test(src));
  }
}

console.log('\n【B2. 勾选态按 id 比对】');
{
  for (const view of SELECTABLE_VIEWS) {
    const src = read(view);
    ok(`${view} 卡片按 id 显示勾选态`, selectedIdsAreIds(src));
    ok(`${view} toggleOne 按 r.id 切换（避免无法取消勾选与重复入列）`, toggleOneMatchesById(src));
  }
}

console.log('\n【C. 卡片动作不缩水】');
{
  const art = read('views/admin/ArticleManage.vue');
  ok('文章卡片有「编辑」', hasAction(art, 'edit'));
  ok('文章卡片有「发布」', hasAction(art, 'publish'));
  ok('文章卡片有「删除」', hasAction(art, 'delete'));
  ok('「发布」只对草稿出现（when 过滤）', /key: 'publish'[\s\S]{0,120}when:/.test(art));

  const cmt = read('views/admin/CommentManage.vue');
  ok('评论卡片有「通过」', hasAction(cmt, 'approve'));
  ok('评论卡片有「拒绝」', hasAction(cmt, 'reject'));
  ok('评论卡片有「删除」', hasAction(cmt, 'delete'));
  ok('评论卡片动作 key 映射为接口状态值', mapsActionKeyToStatus(cmt));

  for (const view of ['views/admin/LinkManage.vue', 'views/admin/MessageManage.vue']) {
    const src = read(view);
    ok(`${view} 卡片有「通过」`, hasAction(src, 'approve'));
    ok(`${view} 动作 key 映射为接口状态值`, mapsActionKeyToStatus(src));
  }
}

console.log('\n【D. 卡片组件自身的窄屏约束】');
{
  ok('动作按钮触控目标 ≥44px', /min-height:\s*44px/.test(cardList));
  ok('选择框放大到 ≥20px', /width:\s*2[0-9]px/.test(cardList));
  ok('空态由父级 slot 提供', /<slot name="empty">/.test(cardList));
  ok('卡片列表用 ul/li（读屏能念出条目数）', /<ul[\s\S]*<li/.test(cardList));
  ok('每行动作支持按行过滤（when）', /actionsFor\(item\)/.test(cardList));
}

console.log(`\n结果：${pass} 通过 / ${fail} 失败`);
if (fail) {
  console.log('\n失败项：');
  failures.forEach((f) => console.log(`  - ${f}`));
  process.exit(1);
}
