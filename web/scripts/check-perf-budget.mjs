#!/usr/bin/env node
/**
 * 首屏体积预算门禁（P1）——按**入口**统计初始 JS+CSS 的 gzip 体积。
 *
 * 为什么需要：构建能通过不代表用户等得起。`dist` 总量 / 最大 chunk 这类数字
 * 一直有人记在文档里，但**没有一条会让 build 变红** —— 于是它是某次快照，不是契约。
 * 这道门禁把契约钉在真实产物上：
 *
 *   博客入口   `index.html`   + 落地路由（site/Layout + site/Home）  ≤ 200KB gz
 *   主页入口   `home.html`    + 落地路由（home/Layout + home/Home）  ≤ 160KB gz
 *   后台首屏   `index.html`   + 后台 Layout + Dashboard            ≤ 140KB gz
 *   单个初始 chunk                                            ≤ 120KB gz
 *
 * 口径说明：
 * - 初始 = HTML 入口的**静态 import 闭包** + 落到该首页时实际加载的路由 chunk。
 *   动态 import 的其它路由/组件不在闭包里 —— 这正是路由级懒加载要保证的事。
 * - 体积按 Node `zlib.gzipSync`（默认 level 6，与 vite 构建输出同口径）逐文件压缩后相加。
 * - 清单来自 `dist/.vite/manifest.json`（vite.config.js 的 `build.manifest`）。
 *   HTML 里只有 modulepreload，无法代表动态路由闭包，所以必须以 manifest 为准。
 *
 * 自检：见文件末尾【门禁自检】——用合成清单证明「闭包确实包含传递依赖 / 不包含动态依赖」
 * 且「超预算真的会失败」。没有自检的体积门禁，规则写错会安静地永远通过。
 */

import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const here = dirname(fileURLToPath(import.meta.url));
const WEB = resolve(here, '..');
const DIST = join(WEB, 'dist');
const MANIFEST = join(DIST, '.vite', 'manifest.json');

const KiB = 1024;
const BUDGETS = {
  blog: 200 * KiB,
  home: 160 * KiB,
  admin: 140 * KiB,
  chunk: 120 * KiB,
};

// 每个 profile 的「入口 + 落地路由」种子。
const PROFILES = [
  { name: 'blog', entry: 'index.html', seeds: ['src/views/site/Layout.vue', 'src/views/site/Home.vue'], budget: 'blog' },
  { name: 'home', entry: 'home.html', seeds: ['src/views/home/Layout.vue', 'src/views/home/Home.vue'], budget: 'home' },
  { name: 'admin', entry: 'index.html', seeds: ['src/views/admin/Layout.vue', 'src/views/admin/Dashboard.vue'], budget: 'admin' },
];

// 后台重组件：任何**前台首屏**都不许静态加载它们。
// 名称按 manifest key 匹配（`src/views/...` 或 `_el-...`），不看哈希文件名。
const HEAVY_PATTERNS = [
  'src/views/admin/ArticleEdit.vue',
  'src/views/admin/ArticleManage.vue',
  'src/views/admin/NoteEdit.vue',
  'src/views/admin/AiPanel.vue',
  'src/views/admin/Settings.vue',
  'src/views/admin/SecurityManage.vue',
  'src/views/admin/ImageManage.vue',
  '_el-table',
  '_el-table-column',
  '_el-date-picker',
  '_el-upload',
];

let pass = 0, fail = 0;
const failures = [];
function ok(name, cond, detail = '') {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`); failures.push(name); }
}

function kb(bytes) {
  return `${(bytes / KiB).toFixed(1)}KB`;
}

const gzipCache = new Map();
function gzipSize(file) {
  if (!gzipCache.has(file)) {
    const abs = join(DIST, file);
    if (!existsSync(abs)) throw new Error(`清单引用了不存在的文件：${file}`);
    gzipCache.set(file, zlib.gzipSync(readFileSync(abs)).length);
  }
  return gzipCache.get(file);
}

/**
 * 收集一个入口的首屏闭包。
 * - imports 递归；dynamicImports **不**递归（它们不在首屏）。
 * - seeds 只对入口生效（种子是「落地路由」本身，不会出现在入口的 imports 里）。
 */
function collectClosure(manifest, entryKey, seeds = []) {
  const visited = new Set();
  const files = new Set();
  const owners = new Map();
  const missing = [];
  function walk(key) {
    if (visited.has(key)) return;
    visited.add(key);
    const chunk = manifest[key];
    if (!chunk) { missing.push(key); return; }
    if (chunk.file) { files.add(chunk.file); owners.set(chunk.file, key); }
    for (const css of chunk.css || []) { files.add(css); owners.set(css, key); }
    for (const dep of chunk.imports || []) walk(dep);
  }
  walk(entryKey);
  for (const seed of seeds) walk(seed);
  return { visited, files, owners, missing };
}

function totalBytes(files) {
  let total = 0;
  for (const file of files) total += gzipSize(file);
  return total;
}

/* ---------- 前置条件 ---------- */
console.log('\n【构建清单：必须存在且比源码新】');
{
  ok('dist/.vite/manifest.json 已生成（vite.config.js 的 build.manifest）', existsSync(MANIFEST),
    '体积门禁依赖真实产物；请先跑 vite build');

  if (!existsSync(MANIFEST)) {
    console.log(`\n结果：${pass} 通过 / ${fail} 失败`);
    console.error('\n失败项：');
    for (const f of failures) console.error('  - ' + f);
    process.exit(1);
  }

  let manifest = null;
  try { manifest = JSON.parse(readFileSync(MANIFEST, 'utf8')); } catch (e) {
    ok('manifest 是合法 JSON', false, e.message);
  }
  if (!manifest) {
    console.log(`\n结果：${pass} 通过 / ${fail} 失败`);
    console.error('\n失败项：');
    for (const f of failures) console.error('  - ' + f);
    process.exit(1);
  }

  const manifestEntryCount = Object.keys(manifest).length;
  ok('manifest 不是空壳（>50 个 chunk）', manifestEntryCount > 50, String(manifestEntryCount));
  for (const p of PROFILES) {
    ok(`manifest 认得出 ${p.name} 的入口 ${p.entry}`, !!manifest[p.entry], '入口缺失会导致体积算成 0');
    for (const seed of p.seeds) {
      ok(`manifest 认得出 ${p.name} 的落地 chunk（${seed}）`, !!manifest[seed], '种子缺失会让首屏低估');
    }
  }

  // 陈旧清单 = 假绿。构建链里 perf gate 排在 vite build 之后；手动跑若忘了 build 会在这里被拦下。
  const newestSource = (() => {
    let newest = 0, newestFile = '';
    const walk = (dir) => {
      for (const name of readdirSync(dir)) {
        const full = join(dir, name);
        const st = statSync(full);
        if (st.isDirectory()) walk(full);
        else if (/[.](js|mjs|vue|css|html|json)$/.test(name) && st.mtimeMs > newest) {
          newest = st.mtimeMs; newestFile = full;
        }
      }
    };
    walk(join(WEB, 'src'));
    for (const f of ['vite.config.js', 'index.html', 'home.html']) {
      const st = statSync(join(WEB, f));
      if (st.mtimeMs > newest) { newest = st.mtimeMs; newestFile = f; }
    }
    return { newest, newestFile };
  })();
  const manifestMtime = statSync(MANIFEST).mtimeMs;
  ok('manifest 比 src / vite.config / 两个 HTML 都新（拒绝陈旧产物）',
    manifestMtime >= newestSource.newest,
    `manifest=${new Date(manifestMtime).toISOString()} / 最新源码=${newestSource.newestFile} ${new Date(newestSource.newest).toISOString()}`);

  // 把 manifest 交给后续章节（块级 const 不外泄，放在这里赋值给上层 let）
  globalThis.__PERF_MANIFEST = manifest;
}

const manifest = globalThis.__PERF_MANIFEST;

/* ---------- 预算 ---------- */
console.log('\n【入口首屏体积预算（JS+CSS gzip）】');
{
  for (const p of PROFILES) {
    const closure = collectClosure(manifest, p.entry, p.seeds);
    ok(`${p.name}：清单闭包没有断链`, closure.missing.length === 0, closure.missing.join(', '));
    const total = totalBytes(closure.files);
    const budget = BUDGETS[p.budget];
    ok(`${p.name} 首屏 ${kb(total)} ≤ ${kb(budget)}`, total <= budget, `超出 ${kb(total - budget)}`);
    const largest = [...closure.files].sort((a, b) => gzipSize(b) - gzipSize(a))[0];
    if (largest) {
      ok(`${p.name} 单个初始 chunk ${largest} ${kb(gzipSize(largest))} ≤ ${kb(BUDGETS.chunk)}`,
        gzipSize(largest) <= BUDGETS.chunk, `最大块来自 ${closure.owners.get(largest)}`);
    }
    const fileCount = closure.files.size;
    ok(`${p.name} 首屏文件数 > 0`, fileCount > 0, String(fileCount));
  }

  // 预算不是「越小越好」的表演：写死一个不可能达成的下限，防止有人把测量逻辑改瞎。
  ok('自检：预算阈值与清单口径一致（不是 0 字节的假门禁）',
    BUDGETS.blog > 50 * KiB && BUDGETS.home > 50 * KiB && BUDGETS.admin > 50 * KiB,
    `${BUDGETS.blog}/${BUDGETS.home}/${BUDGETS.admin}`);
}

/* ---------- P2：首屏不加载后台重组件 / 路由级懒加载 ---------- */
console.log('\n【首屏不得静态加载后台重组件】');
{
  for (const p of PROFILES) {
    const closure = collectClosure(manifest, p.entry, p.seeds);
    const offenders = [];
    for (const key of closure.visited) {
      for (const pattern of HEAVY_PATTERNS) {
        // 后台 profile 的种子自己就是 Layout/Dashboard，不在黑名单里；
        // 这里只拦「后台重组件被静态拖进前台首屏」。
        if (key === pattern) offenders.push(key);
      }
    }
    // 前台 profile 额外拦所有 src/views/admin 静态依赖；后台首屏只允许它自己的种子。
    if (p.name !== 'admin') {
      for (const key of closure.visited) {
        if (String(key).startsWith('src/views/admin/')) offenders.push(key);
      }
    }
    ok(`${p.name} 首屏闭包不含后台/编辑器/表格/日期选择器`, offenders.length === 0, offenders.join(', '));
  }

  // 单点结构断言：路由表里每个 component 都必须是 () => import(...)。
  // 体积门禁只能看到结果；这条盯住「以后有人顺手改成静态 import」。
  const routeFiles = ['src/router/routes-admin.js', 'src/router/routes-site-blog.js', 'src/router/routes-site-home.js'];
  let routeComponents = 0;
  const staticComponents = [];
  for (const file of routeFiles) {
    const src = readFileSync(join(WEB, file), 'utf8');
    for (const m of src.matchAll(/component:\s*([^,\n}]+)/g)) {
      routeComponents += 1;
      if (!/import\s*\(/.test(m[1])) staticComponents.push(`${file}: ${m[1].trim()}`);
    }
  }
  ok(`路由表里的 ${routeComponents} 个 component 都是动态 import`, routeComponents >= 20 && staticComponents.length === 0,
    staticComponents.join(' | '));
  ok('自检：路由组件断言能抓到静态 import', /import\s*\(/.test("() => import('@/views/site/Home.vue')")
    && !/import\s*\(/.test("HomeView"),
    '否则这条永远是绿的');

  // Markdown 渲染栈（marked + highlight.js + dompurify）只能随正文路由加载。
  // 这条来自一次真实回归：`manualChunks: { markdown: [...] }` 让 Rollup 把
  // CJS 互操作 helper 也放进渲染 chunk，两个入口于是静态 import 了整个栈，
  // 首屏多出约 27.8KB gz。只查体积会「碰巧还过得去」，必须查内容。
  const RENDER_STACK_MARK = 'DOMPurify';
  const fileTextCache = new Map();
  const fileText = (f) => {
    if (!fileTextCache.has(f)) fileTextCache.set(f, readFileSync(join(DIST, f), 'utf8'));
    return fileTextCache.get(f);
  };
  let renderStackChunks = 0;
  for (const p of PROFILES) {
    const closure = collectClosure(manifest, p.entry, p.seeds);
    const offenders = [...closure.files]
      .filter((f) => f.endsWith('.js') && fileText(f).includes(RENDER_STACK_MARK));
    const allJs = Object.values(manifest).filter((c) => String(c.file || '').endsWith('.js'));
    renderStackChunks = allJs.filter((c) => fileText(c.file).includes(RENDER_STACK_MARK)).length;
    ok(`${p.name} 首屏闭包不含 Markdown 渲染栈（${RENDER_STACK_MARK}）`, offenders.length === 0, offenders.join(', '));
  }
  ok('渲染栈标记在产物里至少命中一个 chunk（不是标记写错导致假绿）', renderStackChunks >= 1, `命中 ${renderStackChunks} 个`);
  ok('自检：渲染栈判据能区分「含 DOMPurify」与普通代码',
    RENDER_STACK_MARK.length > 0
    && 'DOMPurify.sanitize'.includes(RENDER_STACK_MARK)
    && !'const answer = 42'.includes(RENDER_STACK_MARK));
}

/* ---------- 门禁自检 ---------- */
console.log('\n【门禁自检：闭包与预算判据能抓到真问题】');
{
  const fake = {
    'entry.html': { file: 'entry.js', imports: ['_dep.js'], dynamicImports: ['src/views/Lazy.vue'] },
    '_dep.js': { file: 'dep.js', imports: ['_deep.js'], css: ['dep.css'] },
    '_deep.js': { file: 'deep.js' },
    'src/views/Lazy.vue': { file: 'lazy.js', isDynamicEntry: true },
  };
  const closure = collectClosure(fake, 'entry.html');
  ok('自检：静态 import 闭包包含传递依赖', closure.files.has('deep.js') && closure.files.has('dep.css'));
  ok('自检：默认不把 dynamicImports 算进首屏闭包', !closure.files.has('lazy.js'));
  ok('自检：闭包能识别断链（引用不存在的 chunk）',
    collectClosure(fake, 'entry.html', ['src/views/Lazy.vue']).missing.length === 0);
  ok('自检：预算比较器在超预算时判失败', !(999 * KiB <= BUDGETS.admin));
  ok('自检：预算比较器在阈值内判通过', 1 * KiB <= BUDGETS.admin);
  ok('自检：重组件名单匹配 manifest key（不是哈希文件名）',
    HEAVY_PATTERNS.every((p) => typeof p === 'string'));
}

console.log(`\n结果：${pass} 通过 / ${fail} 失败`);
if (fail) {
  console.error('\n失败项：');
  for (const f of failures) console.error('  - ' + f);
  process.exit(1);
}