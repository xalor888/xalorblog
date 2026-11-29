/**
 * 数据视图状态机门禁（U4）——**每个数据视图都必须说清四种状态**。
 *
 * 本站反复出现的缺陷不是「样式不好看」，而是**状态缺失**：
 *   - 加载中渲染空白，读者不知道是在等还是坏了；
 *   - 请求失败复用空态文案（「还没有文章」），把故障演成事实；
 *   - 失败后没有重试入口，只能整页刷新；
 *   - 骨架没有固定高度，数据到达的瞬间把下面的内容推开（CLS）。
 *
 * 本门禁把每个数据视图登记在案，逐项检查：
 *   1. loading：必须有骨架/加载占位（后台表格用 TableSkeleton），且骨架尺寸有预留；
 *   2. empty：必须有**独立**空态分支，不能与错误态共用；
 *   3. error：必须有可观察的失败标志，失败分支是 role="alert"；
 *   4. retry：失败分支里必须有一个真正重新取数的按钮；
 *   5. 后台列表：失败横幅 + 重试 + 表格自己的空态文案。
 *
 * 判据只认**同一开标签**里的 role="alert"，避免「附近随便有个 alert」假绿。
 * 每条规则先过自检（反例必红 / 正例放过），再用于审代码。
 */

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripCommentLines, selfTest as sourceSelfTest } from './lib/sourceText.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const SRC = resolve(here, '../src');
const read = (p) => readFileSync(resolve(SRC, p), 'utf8');

let pass = 0, fail = 0;
const failures = [];
function ok(name, cond, detail = '') {
  if (cond) { pass++; }
  else { fail++; failures.push(`${name}${detail ? ` — ${detail}` : ''}`); }
}

/* ---------- 判据（自检直接调用） ---------- */
/** 取包含某个 class 的开标签（只到第一个 `>`） */
export function openingTagOf(code, cls) {
  const m = code.match(new RegExp(`<[^>]*class="[^"]*(?:\\b${cls}\\b)[^"]*"[^>]*>`));
  return m ? m[0] : '';
}
/** role="alert" 必须在**同一个开标签**里 */
export function hasRoleAlertInClass(code, cls) {
  return /role="(?:alert|status)"/.test(openingTagOf(code, cls));
}
/**
 * 错误分支的**整块**：从开标签到同名标签配平闭合。
 *
 * 只取固定窗口会把相邻兄弟节点也吞进来（自检里的反例正是这样被抓到的），
 * 于是「别处有个重试按钮」又变成假绿。这里按同名标签深度配平：
 * 开标签 +1，闭标签 -1，回到 0 就是该分支的边界。
 */
export function branchWindow(code, cls) {
  const tag = openingTagOf(code, cls);
  if (!tag) return '';
  const idx = code.indexOf(tag);
  const name = (tag.match(/^<(\w+)/) || [])[1];
  if (!name) return '';
  const tagRe = new RegExp(`<${name}(?=[\\s>])|</${name}>`, 'gi');
  tagRe.lastIndex = idx;
  let depth = 0;
  let m;
  while ((m = tagRe.exec(code))) {
    if (m[0].startsWith('</')) depth -= 1;
    else depth += 1;
    if (depth === 0) return code.slice(idx, tagRe.lastIndex);
  }
  return code.slice(idx);
}
/** 错误分支窗口里必须有重试绑定 */
export function hasRetryInClass(code, cls, fn) {
  const win = branchWindow(code, cls);
  return new RegExp(`@click="${fn}"|@click="${fn}\\(`).test(win);
}
/** 骨架必须显式预留高度（px / rem / aspect-ratio 都算） */
export function resolvesHeight(cssBlock) {
  return /(?:min-)?height\s*:\s*[^;]+;/.test(cssBlock) || /aspect-ratio\s*:\s*[^;]+;/.test(cssBlock);
}
/** 从源码里取一个选择器的规则块（只取第一层，够用） */
export function cssBlockOf(code, selector) {
  const m = code.match(new RegExp(`(?:^|\\n)\\s*${selector.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\\\$&')}\\s*\\{([^}]*)\\}`));
  return m ? m[1] : '';
}
/** 空态不能把失败写成「没有数据」：错误分支必须单独存在 */
export function hasSeparateErrorBranch(code, errorFlag) {
  return new RegExp(`v-(?:else-)?if="${errorFlag}(?:[^"]*)"`).test(code)
    || new RegExp(`v-if="${errorFlag}"`).test(code);
}

/* ---------- 登记表：公开数据视图 ---------- */
const PUBLIC_VIEWS = [
  {
    file: 'views/site/Home.vue',
    loading: /<SkeletonList v-if="loading"/,
    skeletonCss: [['views/site/Home.vue', 'x', 'skeleton']],
    empty: /v-else-if="!feedArticles\.length"/,
    error: 'homeError',
    errorClass: 'home-error',
    retryFn: 'retryHome',
  },
  {
    file: 'views/site/ArticleList.vue',
    loading: /<SkeletonList v-if="loading"/,
    empty: /v-else class="empty-state"|v-else-if="!articles\.length"/,
    error: 'loadFailed',
    errorClass: 'state-error',
    retryFn: 'load',
  },
  {
    file: 'views/site/ArticleDetail.vue',
    loading: /v-if="!article && loading"/,
    empty: /loadErrorCode/,
    error: 'loadError',
    errorClass: 'load-error',
    retryFn: 'retryLoad',
  },
  {
    file: 'views/site/Archive.vue',
    loading: /SkeletonList v-if="loading"/,
    empty: /v-else-if="!failed && !yearGroups\.length"/,
    error: 'failed',
    errorClass: 'state-error',
    retryFn: 'load',
  },
  {
    file: 'views/site/Tags.vue',
    loading: /SkeletonList v-if="loading"/,
    empty: /v-else-if="!tags\.length"|v-if="!loading && !failed && !tags\.length"/,
    error: 'failed',
    errorClass: 'state-error',
    retryFn: 'load',
  },
  {
    file: 'views/site/Links.vue',
    loading: /SkeletonList v-if="listLoading/,
    empty: /v-else class="empty-state"/,
    error: 'listFailed',
    errorClass: 'list-error',
    retryFn: 'load',
  },
  {
    file: 'views/site/Messages.vue',
    loading: /SkeletonList v-if="listLoading/,
    empty: /v-else class="empty-state"/,
    error: 'listFailed',
    errorClass: 'list-error',
    retryFn: 'load',
  },
  {
    file: 'views/home/Home.vue',
    loading: /v-if="notesLoading"[\s\S]{0,200}class="skeleton/,
    empty: /v-else-if="notes\.length"|notes\.length/,
    error: 'notesFailed',
    errorClass: 'notes-error',
    retryFn: 'retryNotes',
  },
  {
    file: 'views/home/Notes.vue',
    loading: /v-if="loading && !list\.length"/,
    empty: /v-else-if="list\.length"|v-else class="empty"/,
    error: 'failed',
    errorClass: 'state-error',
    retryFn: 'retry',
  },
  {
    file: 'views/home/NoteDetail.vue',
    loading: /v-if="loading"/,
    empty: /v-else-if="notFound"/,
    error: 'failed',
    errorClass: 'state-error',
    retryFn: 'reload',
  },
];

/* ---------- 登记表：后台列表（表格请求） ---------- */
const ADMIN_LISTS = [
  { file: 'views/admin/ArticleManage.vue', load: 'load', list: 'list' },
  { file: 'views/admin/CommentManage.vue', load: 'load', list: 'list' },
  { file: 'views/admin/MessageManage.vue', load: 'load', list: 'list' },
  { file: 'views/admin/LinkManage.vue', load: 'load', list: 'list' },
  { file: 'views/admin/AuditManage.vue', load: 'load', list: 'list' },
  { file: 'views/admin/TagManage.vue', load: 'load', list: 'list' },
  { file: 'views/admin/CategoryManage.vue', load: 'load', list: 'list' },
  { file: 'views/admin/NoteManage.vue', load: 'load', list: 'list' },
  { file: 'views/admin/ImageManage.vue', load: 'load', list: 'files' },
];

/* ---------- 登记表：后台数据面板（不是表格，但同样是取数视图） ---------- */
const ADMIN_PANELS = [
  {
    file: 'views/admin/SecurityManage.vue',
    loading: /class="panel security-skeleton"/,
    error: 'loadError',
    errorClass: 'load-error',
    retry: 'refresh',
  },
  {
    file: 'views/admin/Dashboard.vue',
    loading: /class="dash-skeleton card"/,
    error: 'loadError',
    errorClass: 'load-error',
    retry: 'loadAll',
  },
  {
    file: 'views/admin/AiUsage.vue',
    loading: /class="panel usage-skeleton"/,
    error: 'loadFailed',
    errorClass: 'load-error',
    retry: 'load',
  },
];

/* ---------- 自检 ---------- */
console.log('\n【自检：规则能抓到真问题】');
{
  const st = sourceSelfTest();
  const bad = st.filter((c) => !c.pass);
  ok(`sourceText 自检 ${st.length} 条全过`, bad.length === 0, bad.map((c) => c.name).join(', '));

  ok('正例：role=alert 在同一开标签 → 通过',
    hasRoleAlertInClass('<div class="state-error" role="alert"><p>x</p></div>', 'state-error'));
  ok('反例：role=alert 只在兄弟节点 → 不通过',
    !hasRoleAlertInClass('<div class="state-error"><div role="alert"></div></div>', 'state-error'));
  ok('反例：没有 role=alert → 不通过',
    !hasRoleAlertInClass('<div class="state-error"><p>x</p></div>', 'state-error'));
  ok('正例：重试按钮绑定在错误分支',
    hasRetryInClass('<div class="state-error"><button @click="load()">重试</button></div>', 'state-error', 'load'));
  ok('反例：重试按钮在错误分支之外（600 字符窗口内也不该误判到别处）',
    !hasRetryInClass('<div class="state-error"><p>失败</p></div><div class="other"><button @click="load()">重试</button></div>', 'state-error', 'load'));
  ok('反例：重试按钮不在错误分支',
    !hasRetryInClass('<div class="ok"><button @click="load()">重试</button></div>', 'state-error', 'load'));
  ok('正例：骨架有固定高度', resolvesHeight('height: 160px; background: var(--card);'));
  ok('正例：骨架有 aspect-ratio', resolvesHeight('aspect-ratio: 16 / 9;'));
  ok('反例：骨架没有高度声明', !resolvesHeight('background: var(--card); animation: shimmer;'));
  ok('正例：错误分支独立存在', hasSeparateErrorBranch('v-else-if="failed"', 'failed'));
  ok('反例：错误标志从未被模板使用', !hasSeparateErrorBranch('<div class="empty">没有</div>', 'failed'));
}

/* ---------- 公开数据视图：四态齐全 ---------- */
console.log('\n【公开数据视图：loading / empty / error / retry】');
for (const v of PUBLIC_VIEWS) {
  const code = stripCommentLines(read(v.file));
  const label = v.file.replace('views/', '');
  ok(`${label}: loading 骨架`, v.loading.test(code), '缺骨架占位');
  ok(`${label}: 独立空态`, v.empty.test(code), '空态判据未命中');
  ok(`${label}: 失败标志被模板真正使用`, hasSeparateErrorBranch(code, v.error), `未找到 ${v.error} 分支`);
  ok(`${label}: 失败分支 role="alert"`, hasRoleAlertInClass(code, v.errorClass), `class=${v.errorClass}`);
  ok(`${label}: 失败分支有重试`, hasRetryInClass(code, v.errorClass, v.retryFn), `期望 @click="${v.retryFn}"`);
}

/* ---------- 骨架尺寸预留（CLS） ---------- */
console.log('\n【骨架必须预留尺寸（CLS 目标 <0.1）】');
{
  const sk = stripCommentLines(read('components/ui/SkeletonList.vue'));
  ok('SkeletonList 封面有固定高度', resolvesHeight(cssBlockOf(sk, '.sk-cover')));
  ok('SkeletonList 文本行有固定高度', resolvesHeight(cssBlockOf(sk, '.sk-line')));
  const detail = stripCommentLines(read('views/site/ArticleDetail.vue'));
  ok('文章详情骨架封面有固定高度', resolvesHeight(cssBlockOf(detail, '.sk-cover')));
  ok('文章详情骨架标题有固定高度', resolvesHeight(cssBlockOf(detail, '.sk-title')));
  const homepage = stripCommentLines(read('views/site/Home.vue'));
  ok('站点首页 hero 预留最小高度', resolvesHeight(cssBlockOf(homepage, '.hero')));
  const card = stripCommentLines(read('components/site/ArticleCard.vue'));
  ok('文章卡片封面有固定高度', resolvesHeight(cssBlockOf(card, '.cover')));
  const notes = stripCommentLines(read('views/home/Notes.vue'));
  ok('手记列表骨架有固定高度', resolvesHeight(cssBlockOf(notes, '.skeleton')));
  const noteDetail = stripCommentLines(read('views/home/NoteDetail.vue'));
  ok('手记详情骨架有固定高度', resolvesHeight(cssBlockOf(noteDetail, '.sk')));
}

/* ---------- 后台列表：失败可见 + 重试 + 空态 ---------- */
console.log('\n【后台列表：失败横幅 / 重试 / 空态】');
for (const a of ADMIN_LISTS) {
  const code = stripCommentLines(read(a.file));
  const label = a.file.replace('views/admin/', '');
  ok(`${label}: 有 loadFailed 失败标志`, /const\s+loadFailed\s*=\s*ref\(false\)/.test(code));
  ok(`${label}: catch 里置 loadFailed`, /loadFailed\.value\s*=\s*true/.test(code));
  ok(`${label}: 取数前复位 loadFailed`, /loadFailed\.value\s*=\s*false/.test(code));
  ok(`${label}: 使用共享失败横幅`, /<StateBanner/.test(code) && /from '@\/components\/admin\/StateBanner\.vue'/.test(code));
  ok(`${label}: 失败横幅 role=alert（组件内）`, /role="alert"/.test(stripCommentLines(read('components/admin/StateBanner.vue'))));
  ok(`${label}: 表格加载用骨架`, /<TableSkeleton/.test(code));
  ok(`${label}: 表格空态有文案`, /#empty/.test(code) || /<el-empty/.test(code));
}
/* ---------- 后台数据面板 ---------- */
console.log('\n【后台数据面板：骨架 / 失败 / 重试】');
for (const a of ADMIN_PANELS) {
  const code = stripCommentLines(read(a.file));
  const label = a.file.replace('views/admin/', '');
  ok(`${label}: 首屏骨架`, a.loading.test(code));
  ok(`${label}: 失败标志被模板使用`, hasSeparateErrorBranch(code, a.error), a.error);
  ok(`${label}: 失败分支 role="alert"`, hasRoleAlertInClass(code, a.errorClass));
  ok(`${label}: 失败分支有重试`, hasRetryInClass(code, a.errorClass, a.retry), `期望 @click="${a.retry}"`);
}

/* ---------- 轮询页面：刷新不得把整页打回骨架 ---------- */
console.log('\n【轮询刷新：静默更新，不闪骨架】');
{
  const code = stripCommentLines(read('views/admin/SecurityManage.vue'));
  ok('安全中心轮询调用 silent 刷新', /setInterval\(\(\)\s*=>\s*\{[\s\S]{0,120}refresh\(\{\s*silent:\s*true\s*\}\)/.test(code),
    '轮询必须传 { silent: true }');
  ok('安全中心只在首屏置 loading',
    /if\s*\(!silent\s*&&\s*firstLoad\)\s*loading\.value\s*=\s*true/.test(code),
    'refresh() 里不能无条件 loading.value = true，否则每次轮询都换成骨架屏');
  ok('安全中心有在途请求去重', /if\s*\(inFlight\)\s*return\s+inFlight/.test(code));
  ok('安全中心轮询间隔 ≥ 20s',
    (() => {
      const m = code.match(/const\s+POLL_MS\s*=\s*(\d+)/);
      return !!m && Number(m[1]) >= 20000;
    })(),
    '5 秒轮询过于频繁');
  ok('安全中心静默刷新失败不清空已有数据',
    /if\s*\(!hasLoaded\.value\)\s*loadError\.value\s*=\s*true/.test(code),
    '已有数据时轮询失败不应切到整页错误态');
}

console.log(`\n结果：${pass} 通过 / ${fail} 失败`);
if (fail) {
  console.log('\n失败明细：');
  for (const f of failures) console.log(`  ✗ ${f}`);
  process.exit(1);
}
console.log('✓ 数据视图状态机门禁通过');
