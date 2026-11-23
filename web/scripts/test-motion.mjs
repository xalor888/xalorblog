/**
 * U5：动效时长契约 + prefers-reduced-motion 分支 + 深浅主题令牌对齐。
 *
 * 为什么单独一道门禁：
 *   动效散落在 60 多个 CSS 声明里，靠人眼审「是不是 150–300ms」必然会漂。
 *   本文件把「交互动效只允许取 tokens.css 的时长刻度」变成可失败判据，
 *   并把「减少动态偏好」与「暗色/亮色令牌一一对齐」一起钉住。
 *
 * 口径（写进文档，避免下一个人猜）：
 *   - **交互/状态过渡**（transition、transition-duration）：必须取
 *     `var(--dur-fast|--dur-base|--dur-slow)`（或它们的别名 `--dur`），
 *     解析后 150–300ms。过渡时长不允许裸 `0.2s`。
 *   - **一次性动画**（animation 不带 infinite）：同样必须取时长令牌，
 *     保证打开弹层/入场/反馈不会比 300ms 更拖。
 *   - **环境动画**（`infinite` 的微光/旋转/呼吸/轨道）：不属交互反馈，
 *     保留自身节奏（0.8s–28s），但必须被全局 reduced-motion 兜底；
 *     本门禁只要求它们不打 `!important`、不覆盖 reduced-motion。
 *   - **autofill 抑制**：`-webkit-autofill` 的 `background-color 9999s`
 *     是浏览器填充色的延迟技巧，不是动效；按选择器上下文放行。
 *   - reduced-motion：全局 `*` 兜底必须同时压 animation/transition 时长、
 *     迭代次数、延迟与 scroll-behavior，并单独覆盖 `::view-transition`
 *     （`*` 选不中视图过渡伪元素，漏了就会在「减少动态」下仍整页淡入）。
 *   - 令牌对齐：动效刻度只在 `:root` 定义一次、暗色块不得重定义；
 *     深色材质与语义色必须在 `[data-theme='dark']` 有映射，`--*-dark`
 *     不得有定义却没人引用（死令牌会让下一轮误以为主题已对齐）。
 *
 * 自检组在文件末尾：每条判据都先喂坏输入证明它会红。
 */

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripCommentLines } from './lib/sourceText.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const WEB = resolve(here, '..');
const TOKENS = join(WEB, 'src/styles/tokens.css');

let pass = 0;
let fail = 0;
const failures = [];
function ok(name, cond, detail = '') {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; failures.push(`${name}${detail ? ` — ${detail}` : ''}`); console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`); }
}

/* ============================================================
   一、纯判据（自检直接调用，不读磁盘）
   ============================================================ */

const TIME_RE = /(\d+(?:\.\d+)?)(ms|s)\b/g;
const DUR_TOKENS = ['--dur-fast', '--dur-base', '--dur-slow'];

/** 秒/毫秒 → 毫秒。 */
function toMs(num, unit) {
  const n = Number(num);
  return unit === 's' ? Math.round(n * 1000) : Math.round(n);
}

/** 把 `var(--x, fallback)` 从文本里遮掉：fallback 里的数字不是生效时长。 */
function maskVarFallbacks(text) {
  return String(text || '').replace(/var\(\s*--[a-z0-9-]+\s*,[^)]*\)/gi, 'var(--masked)');
}

/** 一行里的所有时间字面量。 */
function timesIn(line) {
  const out = [];
  for (const m of maskVarFallbacks(line).matchAll(TIME_RE)) {
    out.push({ raw: m[0], ms: toMs(m[1], m[2]), index: m.index });
  }
  return out;
}

/** 解析时长令牌（只接受 s/ms 字面量或 var 别名链）。 */
function parseDurationScale(tokenCss) {
  const clean = stripCommentLines(tokenCss);
  const defs = new Map();
  for (const m of clean.matchAll(/--(dur(?:-fast|-base|-slow)?)\s*:\s*([^;{}]+);/g)) {
    defs.set(`--${m[1]}`, m[2].trim());
  }
  const resolved = new Map();
  for (const [name, value] of defs) {
    const direct = value.match(/^(\d+(?:\.\d+)?)(ms|s)$/);
    if (direct) { resolved.set(name, toMs(direct[1], direct[2])); continue; }
    const alias = value.match(/^var\((--[a-z0-9-]+)\)$/);
    if (alias) resolved.set(name, defs.has(alias[1]) ? parseDurationScale(`${alias[1]}: ${defs.get(alias[1])};`).resolved.get(alias[1]) : NaN);
    else resolved.set(name, NaN);
  }
  return { defs, resolved };
}

/** 判定 transition/animation 声明行；返回问题数组。 */
function motionProblems(line, { autofill = false, reducedMotion = false } = {}) {
  const problems = [];
  const isTransition = /transition\s*:/.test(line) && !/transition-delay\s*:/.test(line);
  const isTransitionDuration = /transition-duration\s*:/.test(line);
  const isAnimation = /animation\s*:/.test(line) && !/animation-delay\s*:/.test(line);
  const isAnimationDuration = /animation-duration\s*:/.test(line);
  if (!isTransition && !isTransitionDuration && !isAnimation && !isAnimationDuration) return problems;

  // 显式关闭动效不是「漏写时长」。
  if (/animation\s*:\s*none/.test(line) || /transition\s*:\s*none/.test(line)) return problems;

  // 环境动画（infinite）：保留自身节奏，但不得用 !important 抢回被 reduced-motion 压掉的时长。
  if ((isAnimation || isAnimationDuration) && /infinite/.test(line)) {
    if (/!important/.test(line)) problems.push(`环境动画不得 !important：${line.trim()}`);
    return problems;
  }

  const times = timesIn(line);

  // 整条声明至少要取一个时长令牌；不能因为同一行里别的属性用了令牌，
  // 就把另一个属性的裸 `0.5s` 放过去（自检里有这个混排行反例）。
  const hasDurationToken = /var\(\s*--dur(?:-fast|-base|-slow)?\s*[,)]/.test(line);

  // 例外：reduced-motion 的 0.01ms!important / autofill 的 9999s。
  // 如果这一行的时间值全部是例外，就不该再要求令牌（它们本来就不走动效刻度）。
  const isException = (t) => (reducedMotion && /!important/.test(line) && t.ms <= 20)
    || (autofill && t.raw === '9999s');
  const nakedTimes = times.filter((t) => !isException(t));

  if (!nakedTimes.length) {
    // 没有时间字面量也没有例外值：transition 必须有时长令牌（或它本来就是 none）。
    if (isTransition || isTransitionDuration) {
      if (!hasDurationToken && !times.length) problems.push(`transition 没有时长令牌：${line.trim()}`);
    }
    return problems;
  }

  if (!hasDurationToken) problems.push(`声明没有取时长令牌：${line.trim()}`);
  for (const t of nakedTimes) {
    problems.push(`裸时长 ${t.raw}（应取 ${DUR_TOKENS.join(' / ')}）：${line.trim()}`);
  }
  return problems;
}

/** 从 CSS 文本收集声明行（保留行号与「是否在 reduced-motion 块内」）。 */
function collectDeclarations(css) {
  const clean = stripCommentLines(css);
  const out = [];
  let reducedDepth = 0;
  let braceDepth = 0;
  for (const [i, line] of clean.split('\n').entries()) {
    const trimmed = line.trim();
    if (/@media\s*\(prefers-reduced-motion:\s*reduce\)/.test(trimmed)) reducedDepth = braceDepth + 1;
    const opens = (line.match(/\{/g) || []).length;
    const closes = (line.match(/\}/g) || []).length;
    braceDepth += opens - closes;
    if (reducedDepth && braceDepth < reducedDepth) reducedDepth = 0;
    out.push({ line: i + 1, text: line, reducedMotion: !!reducedDepth });
  }
  return out;
}

/** 深色语义块映射。 */
function darkMappings(tokenCss) {
  const clean = stripCommentLines(tokenCss);
  const blocks = [...clean.matchAll(/\[data-theme='dark'\]\s*\{([\s\S]*?)\}/g)].map((m) => m[1]);
  const map = new Map();
  for (const block of blocks) {
    // 暗色覆盖可以是 var(--x-dark)，也可以是有意保留的字面量（如 --accent-fill）。
    for (const m of block.matchAll(/--([a-z0-9-]+)\s*:\s*([^;]+);/g)) {
      map.set(`--${m[1]}`, m[2].trim());
    }
  }
  return map;
}

/* ============================================================
   二、读源文件
   ============================================================ */

function read(p) { return readFileSync(p, 'utf8'); }

function listCssSources() {
  const files = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir)) {
      const p = join(dir, entry);
      if (statSync(p).isDirectory()) { walk(p); continue; }
      if (p.endsWith('.css') || p.endsWith('.vue')) files.push(p);
    }
  };
  walk(join(WEB, 'src'));
  return files;
}

function styleText(file, raw) {
  if (file.endsWith('.css')) return raw;
  return [...raw.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n');
}

const tokenCss = read(TOKENS);
const sources = listCssSources().map((file) => {
  const raw = read(file);
  return { file, rel: file.slice(WEB.length + 1), css: styleText(file, raw), raw };
});

/* ============================================================
   三、断言
   ============================================================ */

console.log('\n【A 时长刻度：150–300ms，且只在 :root 定义一次】');
{
  const { defs, resolved } = parseDurationScale(tokenCss);
  for (const t of DUR_TOKENS) ok(`定义了 ${t}`, defs.has(t), defs.get(t) || 'missing');
  for (const t of DUR_TOKENS) {
    const ms = resolved.get(t);
    ok(`${t} 落在 150–300ms`, Number.isFinite(ms) && ms >= 150 && ms <= 300, `${ms}ms`);
  }
  ok('刻度单调：fast ≤ base ≤ slow',
    resolved.get('--dur-fast') <= resolved.get('--dur-base') && resolved.get('--dur-base') <= resolved.get('--dur-slow'),
    `${resolved.get('--dur-fast')}/${resolved.get('--dur-base')}/${resolved.get('--dur-slow')}`);
  const alias = defs.get('--dur');
  ok('--dur 只能是 --dur-base 的别名（不能另写一份字面量）',
    !alias || alias === 'var(--dur-base)', alias || '(未定义)');
  ok('定义了缓动曲线 --ease 与 --ease-out',
    /--ease\s*:/.test(stripCommentLines(tokenCss)) && /--ease-out\s*:/.test(stripCommentLines(tokenCss)));

  const darkBlock = [...stripCommentLines(tokenCss).matchAll(/\[data-theme='dark'\]\s*\{([\s\S]*?)\}/g)]
    .map((m) => m[1]).find((b) => b.includes('--bg-dark')) || '';
  const redefined = ['--dur', ...DUR_TOKENS, '--ease', '--ease-out']
    .filter((t) => new RegExp(`${t}\\s*:`).test(darkBlock));
  ok('暗色块不重定义动效刻度（动效与主题无关）', redefined.length === 0, redefined.join(', '));
}

console.log('\n【B 交互过渡：不出现裸时长】');
{
  const offenders = [];
  let count = 0;
  for (const src of sources) {
    const lines = collectDeclarations(src.css);
    for (const d of lines) {
      if (!/transition\s*:/.test(d.text) && !/transition-duration\s*:/.test(d.text)) continue;
      if (/transition-delay\s*:/.test(d.text)) continue;
      count++;
      // autofill 抑制上下文：同一文件往上 14 行内出现 -webkit-autofill
      const before = stripCommentLines(src.css).split('\n').slice(Math.max(0, d.line - 14), d.line).join('\n');
      const autofill = /-webkit-autofill/.test(before);
      const problems = motionProblems(d.text, { autofill, reducedMotion: d.reducedMotion });
      for (const p of problems) offenders.push(`${src.rel}:${d.line} ${p}`);
    }
  }
  ok(`扫描到 ${count} 条 transition 声明`, count >= 50, String(count));
  ok('所有 transition 时长都取自定义令牌（无裸 0.xs）', offenders.length === 0, offenders.slice(0, 6).join(' | '));

  // Element Plus 在 node_modules 里写死 `.el-button { transition: all .1s }`，
  // 扫描不到；必须有一条特指度更高的覆盖，否则后台按钮仍是 100ms。
  const main = stripCommentLines(read(join(WEB, 'src/styles/main.css')));
  ok('Element Plus 写死的 .1s 按钮过渡被时长令牌覆盖',
    /:root\s+\.el-button\s*\{[^}]*transition-duration\s*:\s*var\(--dur-base\)/.test(main));
}

console.log('\n【C 一次性动画：不得超过 300ms，且取令牌】');
{
  const offenders = [];
  let count = 0;
  for (const src of sources) {
    for (const d of collectDeclarations(src.css)) {
      if (!/animation\s*:/.test(d.text) && !/animation-duration\s*:/.test(d.text)) continue;
      if (/animation-delay\s*:/.test(d.text)) continue;
      if (/infinite/.test(d.text)) continue;
      count++;
      for (const p of motionProblems(d.text, { reducedMotion: d.reducedMotion })) offenders.push(`${src.rel}:${d.line} ${p}`);
    }
  }
  ok(`扫描到 ${count} 条一次性动画`, count >= 8, String(count));
  ok('所有一次性动画时长都取自定义令牌', offenders.length === 0, offenders.slice(0, 6).join(' | '));
}

console.log('\n【D reduced-motion：全局兜底覆盖时长/迭代/延迟/滚动与视图过渡】');
{
  const mainCss = stripCommentLines(read(join(WEB, 'src/styles/main.css')));
  const blocks = [...mainCss.matchAll(/@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{([\s\S]*?)\n\}/g)].map((m) => m[1]);
  const all = blocks.join('\n');
  ok('存在 prefers-reduced-motion 块', blocks.length >= 1, `${blocks.length} 个`);
  const required = [
    ['animation-duration', /animation-duration\s*:\s*0\.01ms\s*!important/],
    ['animation-iteration-count', /animation-iteration-count\s*:\s*1\s*!important/],
    ['animation-delay', /animation-delay\s*:\s*0s\s*!important/],
    ['transition-duration', /transition-duration\s*:\s*0\.01ms\s*!important/],
    ['transition-delay', /transition-delay\s*:\s*0s\s*!important/],
    ['scroll-behavior', /scroll-behavior\s*:\s*auto\s*!important/],
  ];
  for (const [name, re] of required) ok(`全局兜底含 ${name}`, re.test(all));
  ok('显式覆盖 ::view-transition（`*` 选不中视图过渡伪元素）',
    /::view-transition-(?:old|new|group)[\s\S]{0,160}animation-duration\s*:\s*0\.01ms\s*!important/.test(mainCss));

  // 组件里为 reduced-motion 写的短过渡，也必须取令牌（不能又写裸 0.12s）。
  const offenders = [];
  for (const src of sources) {
    for (const d of collectDeclarations(src.css)) {
      if (!d.reducedMotion) continue;
      if (!/transition\s*:/.test(d.text) && !/transition-duration\s*:/.test(d.text)) continue;
      for (const p of motionProblems(d.text, { reducedMotion: true })) offenders.push(`${src.rel}:${d.line} ${p}`);
    }
  }
  ok('reduced-motion 分支内的过渡同样走令牌', offenders.length === 0, offenders.slice(0, 5).join(' | '));
}

console.log('\n【E 暗色/亮色令牌对齐】');
{
  const cleanTokens = stripCommentLines(tokenCss);
  const dark = darkMappings(tokenCss);
  const pairs = ['bg', 'bg-soft', 'card', 'card-trans', 'glass', 'glass-border', 'text', 'text-2', 'text-3',
    'border', 'line', 'accent', 'accent-soft', 'accent-deep', 'accent-text', 'accent-fill'];
  const missing = pairs.filter((n) => !dark.has(`--${n}`));
  ok(`核心语义色 ${pairs.length} 组都有暗色映射`, missing.length === 0, missing.join(', '));

  const darkDefs = [...cleanTokens.matchAll(/--([a-z0-9-]+-dark)\s*:/g)].map((m) => `--${m[1]}`);
  // overlay-dark 是「深色遮罩」这个静态色名，不是 --overlay 的暗色变体。
  const allowedUnmapped = new Set(['--overlay-dark']);
  const darkValues = [...dark.values()].join('\n');
  const unmapped = darkDefs.filter((n) => !darkValues.includes(`var(${n})`) && !allowedUnmapped.has(n));
  ok('没有「定义了却无暗色映射」的 --*-dark 死令牌', unmapped.length === 0, unmapped.join(', '));

  // 材质 token：组件引用到的 --lg-*/--sg-* 必须在 :root 有定义，且暗色有覆盖。
  const rootBlock = (cleanTokens.match(/:root\s*\{([\s\S]*?)\}/) || ['', ''])[1];
  const used = new Set();
  for (const src of sources) for (const m of src.css.matchAll(/var\((--(?:lg|sg)-[a-z0-9-]+)\)/g)) used.add(m[1]);
  const undefinedMat = [...used].filter((n) => !new RegExp(`${n}\\s*:`).test(rootBlock));
  ok(`组件引用的 ${used.size} 个 --lg/--sg 材质令牌都在 :root 定义`, undefinedMat.length === 0, undefinedMat.join(', '));

  const mustOverride = ['--lg-surface', '--lg-surface-pop', '--lg-edge', '--lg-sheen', '--lg-inner',
    '--lg-shadow', '--lg-shadow-pop', '--lg-scrim', '--sg-surface', '--sg-sheen', '--sg-edge',
    '--sg-inner', '--sg-shadow', '--sg-tint'];
  const noDark = mustOverride.filter((n) => !new RegExp(`${n}\\s*:`).test(cleanTokens.slice(cleanTokens.indexOf("[data-theme='dark']"))));
  ok('暗色材质覆盖完整（玻璃面/高光/边/阴影/染色）', noDark.length === 0, noDark.join(', '));
}

/* ============================================================
   四、自检：喂坏输入，证明判据会红
   ============================================================ */
console.log('\n【自检：判据能抓到真问题】');
{
  ok('裸 transition 时长被判红',
    motionProblems('  transition: opacity 0.4s var(--ease);').length > 0);
  ok('取令牌的 transition 被放行',
    motionProblems('  transition: opacity var(--dur-base) var(--ease);').length === 0);
  ok('混排行：一个属性取令牌、另一个仍裸 0.5s 必须判红',
    motionProblems('  transition: opacity var(--dur-base), transform 0.5s;').length > 0);
  ok('完全没有时长的 transition 被判红',
    motionProblems('  transition: opacity ease;').length > 0);
  ok('令牌别名 var(--dur) 被放行',
    motionProblems('  transition: opacity var(--dur) var(--ease);').length === 0);
  ok('var() fallback 里的数字不误判',
    motionProblems('  transition: opacity var(--dur, 0.2s) var(--ease, ease);').length === 0);
  ok('autofill 9999s 仅在 autofill 上下文放行',
    motionProblems('  transition: background-color 9999s ease-out;', { autofill: true }).length === 0
    && motionProblems('  transition: background-color 9999s ease-out;', { autofill: false }).length > 0);
  ok('一次性动画裸 0.8s 被判红',
    motionProblems('  animation: coverFadeIn 0.8s var(--ease-out) both;').length > 0);
  ok('环境动画 infinite 被放行',
    motionProblems('  animation: shimmer 1.4s linear infinite;').length === 0);
  ok('环境动画抢 !important 被判红',
    motionProblems('  animation: shimmer 1.4s linear infinite !important;').length > 0);
  ok('reduced-motion 里的 0.01ms 被放行',
    motionProblems('  transition-duration: 0.01ms !important;', { reducedMotion: true }).length === 0);
  ok('非 reduced-motion 的 0.01ms 不被放行',
    motionProblems('  transition-duration: 0.01ms !important;', { reducedMotion: false }).length > 0);

  const scaleGood = parseDurationScale(':root { --dur-fast: 0.15s; --dur-base: 0.22s; --dur-slow: 0.3s; --dur: var(--dur-base); }');
  ok('自检：合法刻度解析为 150/220/300',
    scaleGood.resolved.get('--dur-fast') === 150 && scaleGood.resolved.get('--dur-base') === 220 && scaleGood.resolved.get('--dur-slow') === 300);
  const scaleBad = parseDurationScale(':root { --dur-fast: 0.1s; --dur-base: 0.5s; --dur-slow: 0.8s; }');
  ok('自检：超范围刻度能被识别', scaleBad.resolved.get('--dur-fast') < 150 && scaleBad.resolved.get('--dur-base') > 300);

  const darkGood = darkMappings("[data-theme='dark'] { --bg: var(--bg-dark); }");
  ok('自检：暗色映射可解析', darkGood.get('--bg') === 'var(--bg-dark)');
  ok('自检：缺失暗色映射会被判红', !darkGood.has('--text'));
  ok('自检：--*-dark 无映射会被判红',
    ['--bg-dark', '--foo-dark'].filter((n) => !darkGood.has(n) && n !== '--overlay-dark').length === 2);
}

console.log(`\n结果：${fail ? 'FAIL' : 'PASS'}（${pass} 通过 / ${fail} 失败）`);
if (fail) {
  console.log('\n失败项：');
  for (const f of failures) console.log('  - ' + f);
  process.exit(1);
}
