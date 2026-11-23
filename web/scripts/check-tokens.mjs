/**
 * 设计令牌单一来源门禁（U1）。
 *
 * 目标不是「检查有没有 var()」——那太弱；而是证明三件事：
 *   A. 颜色字面量只存在于 `src/styles/tokens.css`；
 *   B. 拿不到 CSS 变量的镜像（首帧脚本 / 安全盾 / PWA 清单 / favicon）里，
 *      每一个颜色都**已经存在于令牌源**，不存在第二套色板；
 *   C. 所有 `var(--token)` 都能解析到令牌或组件局部变量，拼错就红。
 *
 * 为什么镜像可以存在：`public/theme-init.js` 在 CSS 之前运行，`anti-debug.js`
 * 在安全遮罩里画内联样式，PWA manifest / favicon 是静态文件 —— 它们读不到
 * `:root`。把它们全部改成生成物会引入构建顺序与缓存问题；这里采用更硬的约束：
 * **镜像值必须逐字节存在于令牌源**，由本门禁校验。这样仍然只有一个色板来源。
 *
 * 自检见本文件末尾：每一类判据都先用手造坏输入证明它会红。
 */

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const WEB = resolve(here, '..');
const TOKENS = join(WEB, 'src/styles/tokens.css');

let pass = 0;
let fail = 0;
const failures = [];
function ok(name, cond, detail = '') {
  if (cond) {
    pass++;
    console.log(`  ✓ ${name}`);
  } else {
    fail++;
    failures.push(`${name}${detail ? ` — ${detail}` : ''}`);
    console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

/* ============================================================
   一、判据（纯函数，便于自检；不读磁盘也能喂坏输入）
   ============================================================ */

/** 去掉注释，并保持长度/行号不变（把注释字符换成空格，换行保留）。 */
function stripComments(src) {
  let out = String(src || '');
  out = out.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
  out = out.replace(/(^|\n)\s*\/\/[^\n]*/g, (m) => m.replace(/[^\n]/g, ' '));
  return out;
}

/** 把 CSS 属性选择器里的「数据色值」遮掉：`[style*='c9900f']` 不是涂色，是匹配后端数据。 */
function maskAttributeSelectors(src) {
  return src.replace(/\[\s*style\*=[^\]]+\]/g, (m) => m.replace(/[^\n]/g, ' '));
}

/** 归一化 hex：`#fff` / `#FFFF` / `#ffffff` / `#ffffff80` 都落到 6 位小写。 */
function normHex(hex) {
  let h = String(hex || '').replace(/^#/, '').toLowerCase();
  if (h.length === 3 || h.length === 4) h = h.slice(0, 3).split('').map((c) => c + c).join('');
  if (h.length === 8) h = h.slice(0, 6);
  if (h.length !== 6 || !/^[0-9a-f]{6}$/.test(h)) return null;
  return `#${h}`;
}

const HEX_RE = /#[0-9a-fA-F]{3,8}\b/g;

/** 提取文本里所有 hex（调用方负责先剥注释/遮属性选择器）。 */
function hexesIn(src) {
  return [...String(src || '').matchAll(HEX_RE)].map((m) => ({
    raw: m[0],
    norm: normHex(m[0]),
    index: m.index,
  }));
}

/** 行号：按 \n 计数（1-based）。 */
function lineAt(src, index) {
  let line = 1;
  for (let i = 0; i < index; i++) if (src.charCodeAt(i) === 10) line++;
  return line;
}

/** 解析令牌文件：name → { value, index }（同一文件里允许 dark 覆盖重复）。 */
function parseTokens(src) {
  const clean = stripComments(src);
  const defs = [];
  const re = /--([a-z0-9-]+)\s*:\s*([^;{}]+);/gi;
  for (const m of clean.matchAll(re)) {
    const name = `--${m[1].toLowerCase()}`;
    defs.push({ name, value: m[2].trim(), index: m.index, line: lineAt(clean, m.index) });
  }
  const colorSet = new Set();
  for (const d of defs) {
    for (const h of hexesIn(d.value)) if (h.norm) colorSet.add(h.norm);
    for (const m of d.value.matchAll(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*(\d*\.?\d+))?\s*\)/gi)) {
      const alpha = m[4] === undefined ? 1 : Number(m[4]);
      if (alpha >= 0.999) {
        const h = '#' + [m[1], m[2], m[3]].map((v) => Number(v).toString(16).padStart(2, '0')).join('');
        colorSet.add(h);
      }
    }
  }
  return { defs, colorSet, names: new Set(defs.map((d) => d.name)) };
}

/** 收集所有源文件（tokens.css 除外）。 */
function listSources(root) {
  const out = [];
  const SKIP_DIRS = new Set(['node_modules', 'dist', '.git']);
  function walk(dir) {
    for (const entry of readdirSync(dir)) {
      if (SKIP_DIRS.has(entry)) continue;
      const p = join(dir, entry);
      const st = statSync(p);
      if (st.isDirectory()) { walk(p); continue; }
      const ext = p.slice(p.lastIndexOf('.'));
      if (['.vue', '.css', '.js', '.html', '.json', '.svg', '.mjs'].includes(ext)) out.push(p);
    }
  }
 walk(join(root, 'src'));
  for (const f of ['index.html', 'home.html']) {
    const p = join(root, f);
    try { if (statSync(p).isFile()) out.push(p); } catch (e) { /* 允许不存在？不，下面单独校验 */ }
  }
  walk(join(root, 'public'));
  return out;
}

/** 镜像文件：拿不到 CSS 变量的地方。每个 hex 必须存在于令牌源。 */
const MIRRORS = new Map([
  ['src/stores/theme.js', '运行时色板与混色端点（主题色 / 白 / 深底）'],
  ['src/main.js', '启动期 console 提示色（CSS 已加载但内联字符串不解析 var）'],
  ['public/theme-init.js', '首帧主题脚本，CSS 加载前运行'],
  ['public/anti-debug.js', '安全盾内联样式与 console 提示'],
  ['public/boot-guard.js', '启动失败提示（CSS 之前）'],
  ['index.html', 'theme-color meta（首帧浏览器地址栏）'],
  ['home.html', 'theme-color meta（首帧浏览器地址栏）'],
  ['public/manifest.json', 'PWA 静态清单'],
  ['public/manifest-home.json', 'PWA 静态清单'],
  ['public/favicon.svg', '静态 favicon'],
]);

/** 运行时才注入、没有静态定义的变量（白名单要说明为什么会存在）。 */
const RUNTIME_VARS = new Map([
  ['--cat', '分类色，来自后端数据，模板内联注入'],
  ['--sc', '仪表盘统计卡强调色，模板内联注入'],
  ['--rim', '液态玻璃环的局部变体，组件 CSS 内赋值'],
  ['--p', '文章阅读进度 0..100，模板内联注入'],
  ['--ask-bottom', 'AI 浮钮底部偏移，模板内联注入'],
  ['--lens-chain', '可选的链式滤镜覆盖，读取处都带 fallback'],
]);

function scanColors(files, tokenSet) {
  const offenders = [];
  const mirrors = [];
  for (const file of files) {
    const rel = file.slice(WEB.length + 1);
    const raw = readFileSync(file, 'utf8');
    const clean = maskAttributeSelectors(stripComments(raw));
    const isMirror = MIRRORS.has(rel);
    for (const h of hexesIn(clean)) {
      if (!h.norm) {
        offenders.push({ file: rel, line: lineAt(clean, h.index), color: h.raw, reason: '无法归一化的 hex' });
        continue;
      }
      if (isMirror) {
        if (!tokenSet.has(h.norm)) {
          offenders.push({ file: rel, line: lineAt(clean, h.index), color: h.raw, reason: '镜像颜色不在令牌源' });
        } else {
          mirrors.push({ file: rel, norm: h.norm });
        }
      } else {
        offenders.push({ file: rel, line: lineAt(clean, h.index), color: h.raw, reason: '令牌文件外的裸 hex' });
      }
    }
  }
  return { offenders, mirrors };
}

function scanVars(files, tokenNames) {
  const localNames = new Set(tokenNames);
  const defs = [];
  for (const file of files) {
    const clean = stripComments(readFileSync(file, 'utf8'));
    for (const m of clean.matchAll(/--([a-z0-9-]+)\s*:/gi)) localNames.add(`--${m[1].toLowerCase()}`);
  }
  const offenders = [];
  for (const file of files) {
    const rel = file.slice(WEB.length + 1);
    const clean = stripComments(readFileSync(file, 'utf8'));
    for (const m of clean.matchAll(/var\(\s*--([a-z0-9-]+)/gi)) {
      const name = `--${m[1].toLowerCase()}`;
      const known = localNames.has(name) || name.startsWith('--el-') || RUNTIME_VARS.has(name);
      if (!known) offenders.push({ file: rel, line: lineAt(clean, m.index), name });
      else defs.push(name);
    }
  }
  return { offenders, defs };
}

/** 必填令牌族：颜色/间距/字号/圆角/阴影/动效。 */
function missingFamilies(tokenNames) {
  const need = [
    ['颜色', (n) => n === '--accent' || n === '--text' || n === '--bg'],
    ['间距', (n) => /^--space-\d+$/.test(n)],
    ['字号', (n) => n.startsWith('--fs-')],
    ['圆角', (n) => n.startsWith('--radius')],
    ['阴影', (n) => n.startsWith('--shadow-')],
    ['动效', (n) => n === '--dur' || n.startsWith('--dur-') || n.startsWith('--ease')],
  ];
  return need.filter(([, test]) => ![...tokenNames].some(test)).map(([label]) => label);
}

/* ============================================================
   二、真实文件检查
   ============================================================ */

const tokenSrc = readFileSync(TOKENS, 'utf8');
const { defs, colorSet, names } = parseTokens(tokenSrc);
const files = listSources(WEB).filter((f) => f !== TOKENS);

console.log('\n【A. 令牌源完整性】');
ok(`令牌源存在且非空（${defs.length} 条声明）`, defs.length > 150, `实际 ${defs.length}`);
ok(`颜色令牌足够覆盖全站（${colorSet.size} 个唯一色值）`, colorSet.size >= 60, `实际 ${colorSet.size}`);
ok('令牌值没有 undefined / NaN / null', !defs.some((d) => /undefined|NaN|null/i.test(d.value)),
  defs.filter((d) => /undefined|NaN|null/i.test(d.value)).slice(0, 5).map((d) => `${d.name}=${d.value}`).join(' | '));
{
  const families = missingFamilies(names);
  ok('六类令牌族齐全（颜色 / 间距 / 字号 / 圆角 / 阴影 / 动效）', families.length === 0,
    families.length ? `缺：${families.join(', ')}` : '');
}
{
  const accent = defs.find((d) => d.name === '--accent');
  const bgDark = defs.find((d) => d.name === '--bg-dark');
  ok('默认强调色 token = #e4573d（与 theme.js / theme-init.js 的镜像同源）',
    normHex(accent && accent.value) === '#e4573d', accent ? accent.value : '未找到 --accent');
  ok('深色页底 token = #12110f（首帧 PAGE 数组的镜像源）',
    normHex(bgDark && bgDark.value) === '#12110f', bgDark ? bgDark.value : '未找到 --bg-dark');
  ok('--accent-contrast 是纯白（实心主色按钮的前景）',
    normHex(defs.find((d) => d.name === '--accent-contrast')?.value) === '#ffffff');
}

console.log('\n【B. 颜色字面量只允许出现在令牌源 / 已登记的镜像】');
{
  const { offenders, mirrors } = scanColors(files, colorSet);
  const byFile = offenders.reduce((acc, o) => { acc[o.file] = (acc[o.file] || 0) + 1; return acc; }, {});
  ok(`令牌文件外没有裸 hex（扫描 ${files.length} 个源文件）`, offenders.length === 0,
    offenders.slice(0, 12).map((o) => `${o.file}:${o.line} ${o.color}（${o.reason}）`).join(' | '));
  ok(`镜像颜色全部命中令牌源（${mirrors.length} 处）`, mirrors.length > 0);
  if (offenders.length) {
    console.log(`    违规文件分布：${Object.entries(byFile).slice(0, 8).map(([f, n]) => `${f}×${n}`).join(', ')}`);
  }
  ok('CSS 属性选择器里的数据色值不被误判为裸 hex',
    hexesIn(maskAttributeSelectors(stripComments("[data-theme='light'] .cat[style*='c9900f'] { color: var(--amber-text); }"))).length === 0);
}

console.log('\n【C. var(--token) 引用必须可解析】');
{
  const { offenders, defs: used } = scanVars(files, names);
  const byName = offenders.reduce((acc, o) => { acc[o.name] = (acc[o.name] || 0) + 1; return acc; }, {});
  ok(`所有 var() 引用都能解析（${used.length} 处引用）`, offenders.length === 0,
    offenders.slice(0, 10).map((o) => `${o.file}:${o.line} ${o.name}`).join(' | '));
  ok('运行时注入变量全部有白名单理由', [...RUNTIME_VARS.keys()].every((n) => RUNTIME_VARS.get(n)), 
    [...RUNTIME_VARS.keys()].filter((n) => !RUNTIME_VARS.get(n)).join(', '));
  ok(`真实源文件数量足够（扫描 ${files.length} 个，防止目录扫空假绿）`, files.length >= 80, `实际 ${files.length}`);
  if (offenders.length) console.log(`    未解析变量：${Object.entries(byName).slice(0, 8).map(([n, c]) => `${n}×${c}`).join(', ')}`);
}

console.log('\n【D. 首帧 / 静态镜像与令牌源一致】');
{
  const init = stripComments(readFileSync(join(WEB, 'public/theme-init.js'), 'utf8'));
  const accentMatch = init.match(/DEFAULT_ACCENT\s*=\s*'(#[0-9a-f]{6})'/i);
  ok('theme-init.js 的 DEFAULT_ACCENT 等于 --accent',
    !!accentMatch && normHex(accentMatch[1]) === '#e4573d', accentMatch ? accentMatch[1] : '未解析到');
  const pageMatch = init.match(/PAGE\s*=\s*\[\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\]/);
  const pageHex = pageMatch ? '#' + [1, 2, 3].map((i) => Number(pageMatch[i]).toString(16).padStart(2, '0')).join('') : null;
  ok('theme-init.js 的 PAGE 数组等于 --bg-dark', pageHex === '#12110f', pageHex || '未解析到');
  for (const f of ['index.html', 'home.html']) {
    const html = readFileSync(join(WEB, f), 'utf8');
    const m = html.match(/<meta\s+name="theme-color"\s+content="(#[0-9a-f]{6})"/i);
    ok(`${f} 的 theme-color = --accent`, !!m && normHex(m[1]) === '#e4573d', m ? m[1] : '未找到 theme-color');
  }
  const manifest = JSON.parse(readFileSync(join(WEB, 'public/manifest.json'), 'utf8'));
  ok('manifest.json 的 theme_color = --accent', normHex(manifest.theme_color) === '#e4573d', manifest.theme_color);
  ok('manifest.json 的 background_color 存在于令牌源', colorSet.has(normHex(manifest.background_color)),
    manifest.background_color);
}

console.log('\n【E. 判据自检：坏输入必须变红】');
{
  const syntheticTokens = parseTokens(`
    :root { --accent: #e4573d; --text: #1a1814; --bg: #f6f4f1; --space-1: 4px; --fs-xs: .72rem;
      --radius-sm: 10px; --shadow-1: 0 1px 2px rgba(0,0,0,.04); --dur: .22s; }
  `);

  const bare = scanColorsFromText('a { color: #fff; background: #123456; }', syntheticTokens.colorSet, false);
  ok('自检：令牌外裸 hex 会被抓到（2 处）', bare.length === 2, `实际 ${bare.length}`);

  const commented = scanColorsFromText('/* #123456 */\na { color: var(--accent); }', syntheticTokens.colorSet, false);
  ok('自检：注释里的 hex 不算违规', commented.length === 0, `实际 ${commented.length}`);

  const selector = scanColorsFromText("[style*='#123456'] { color: red; }", syntheticTokens.colorSet, false);
  ok('自检：属性选择器里的数据值不算违规', selector.length === 0, `实际 ${selector.length}`);

  const badMirror = scanColorsFromText("var x = '#abcdef';", syntheticTokens.colorSet, true);
  ok('自检：镜像里出现令牌源没有的颜色会被抓到', badMirror.length === 1, `实际 ${badMirror.length}`);

  const goodMirror = scanColorsFromText("var x = '#e4573d';", syntheticTokens.colorSet, true);
  ok('自检：镜像是令牌源已有颜色时放行', goodMirror.length === 0, `实际 ${goodMirror.length}`);

  ok('自检：hex 归一化 #fff == #ffffff', normHex('#fff') === normHex('#ffffff'));
  ok('自检：非法 hex 返回 null', normHex('#12') === null && normHex('#zzzzzz') === null);

  ok('自检：缺「间距」族会被判红', missingFamilies(new Set(['--accent', '--text', '--bg', '--fs-xs', '--radius-sm', '--shadow-1', '--dur'])).includes('间距'));
  ok('自检：六族齐全时通过', missingFamilies(syntheticTokens.names).length === 0,
    missingFamilies(syntheticTokens.names).join(', '));

  const unresolved = scanVarsFromText('a { color: var(--acident); }', syntheticTokens.names);
  ok('自检：拼错的 var() 会被抓到', unresolved.length === 1 && unresolved[0] === '--acident', unresolved.join(','));

  const knownRuntime = scanVarsFromText('a { background: var(--cat); }', syntheticTokens.names);
  ok('自检：白名单内的运行时变量放行', knownRuntime.length === 0, knownRuntime.join(','));
}

/* ============================================================
   三、给自检用的纯文本封装（与真实扫描共用同一套判据）
   ============================================================ */
function scanColorsFromText(text, tokenSet, isMirror) {
  const clean = maskAttributeSelectors(stripComments(text));
  const out = [];
  for (const h of hexesIn(clean)) {
    if (!h.norm || (isMirror ? !tokenSet.has(h.norm) : true)) out.push(h.raw);
  }
  return out;
}

function scanVarsFromText(text, tokenNames) {
  const clean = stripComments(text);
  const local = new Set(tokenNames);
  for (const m of clean.matchAll(/--([a-z0-9-]+)\s*:/gi)) local.add(`--${m[1].toLowerCase()}`);
  const out = [];
  for (const m of clean.matchAll(/var\(\s*--([a-z0-9-]+)/gi)) {
    const name = `--${m[1].toLowerCase()}`;
    if (!local.has(name) && !name.startsWith('--el-') && !RUNTIME_VARS.has(name)) out.push(name);
  }
  return out;
}

console.log(`\n结果：${fail ? 'FAIL' : 'PASS'}（${pass} 通过 / ${fail} 失败）`);
if (fail) {
  console.log('失败项：');
  for (const f of failures) console.log(`  - ${f}`);
}
process.exit(fail === 0 ? 0 : 1);
