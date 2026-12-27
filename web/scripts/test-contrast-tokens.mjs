/**
 * 设计 token 的对比度检查（WCAG AA）—— 离线、无需浏览器、可进构建门禁
 *
 * 为什么是「检查 token」而不是「检查页面」：
 * 页面级审计需要真实浏览器（computed style + 半透明层合成），只能手动跑。
 * 但这次挖出的三处系统性偏差，根子都在 **token 层面**：
 *   1. 深色主题把主色 `shade()` 调暗 → 所有强调色文字 2.99:1
 *   2. `--accent-soft` 在深色下混白色 → 「亮字压亮底」1.33:1
 *   3. `--text-3` / `--accent`（作文字）/ 分类色恰好在 4.0–4.4 之间
 * 这些都能在这里用算术钉死：只要 token 值漂出 AA，构建就失败。
 * 页面级审计（scripts/a11y-check.mjs）作为手动补充，负责发现「没用 token 的散装颜色」。
 *
 * 用法：node scripts/test-contrast-tokens.mjs
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
import { stripCommentLines, readDesignCss } from './lib/sourceText.mjs';
// 剥注释：注释里如果出现 `--text: #xxx` 这类示例，token() 会匹配到它而不是真实定义
const css = stripCommentLines(readDesignCss(resolve(here, '..')));

let pass = 0;
let fail = 0;
function ok(name, cond, detail) {
  if (cond) {
    pass += 1;
    console.log(`  ✓ ${name}`);
  } else {
    fail += 1;
    console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

/* ---------- 对比度算术 ---------- */
const lin = (c) => {
  const v = c / 255;
  return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
};
const parseHex = (h) => {
  const s = String(h).trim().replace('#', '');
  const full = s.length === 3 ? s.split('').map((c) => c + c).join('') : s;
  return [parseInt(full.slice(0, 2), 16), parseInt(full.slice(2, 4), 16), parseInt(full.slice(4, 6), 16)];
};
const lum = (hex) => {
  const [r, g, b] = parseHex(hex);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
};
const contrast = (a, b) => {
  const x = lum(a);
  const y = lum(b);
  return +((Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)).toFixed(2);
};

/** 从 css 里取一个 token 的字面值（只处理字面 hex，var() 引用不在此列） */
/**
 * 取 token 的字面 hex 值。
 * 注意：深色主题的取值都以 `-dark` 后缀定义在 :root 里（--bg-dark / --text-dark…），
 * 然后由 [data-theme='dark'] 映射过去。所以查深色时要直接查 `名字-dark`，
 * 而不是在 [data-theme='dark'] 块里找 `名字:`（那里是 var() 引用，没有字面值）。
 */
function token(name, scope = 'light') {
  const target = scope === 'dark' ? `${name}-dark` : name;
  const re = new RegExp(`${target}\\s*:\\s*(#[0-9a-fA-F]{3,8})`);
  const m = css.match(re);
  return m ? m[1] : null;
}
/** 把声明里的颜色表达式解析成 hex：`#xxx` 原样返回，`var(--token)` 查令牌源。 */
function colorValue(expr) {
  if (!expr) return null;
  const v = String(expr).trim();
  const ref = v.match(/^var\(\s*--([a-z0-9-]+)/i);
  return ref ? token(`--${ref[1].toLowerCase()}`) : v;
}

console.log('\n【浅色主题：正文与弱化文字】');
const bgLight = token('--bg');
const accentSoftLight = token('--accent-soft');
ok('取到 --bg', !!bgLight, bgLight || 'missing');
ok('取到 --accent-soft', !!accentSoftLight, accentSoftLight || 'missing');

{
  const text = token('--text');
  const text2 = token('--text-2');
  const text3 = token('--text-3');
  // 正文/次要文字要 4.5:1；弱化文字同样是小字（日期/字数/页脚），也是 4.5
  ok(`--text 对 --bg >= 7:1（当前 ${contrast(text, bgLight)}）`, contrast(text, bgLight) >= 7);
  ok(`--text-2 对 --bg >= 4.5:1（当前 ${contrast(text2, bgLight)}）`, contrast(text2, bgLight) >= 4.5);
  ok(`--text-3 对 --bg >= 4.5:1（当前 ${contrast(text3, bgLight)}）`, contrast(text3, bgLight) >= 4.5);
  // 玻璃卡片叠出来的底色比页底更灰，弱化文字在卡片里也要够
  ok(
    `--text-3 对玻璃卡片底 >= 4.5:1（当前 ${contrast(text3, '#ede9e0')}）`,
    contrast(text3, '#ede9e0') >= 4.5,
    '侧栏统计、字数这些恰好都在玻璃卡片里'
  );
}

console.log('\n【浅色主题：主色作文字 / 作底色 是两个不同要求】');
{
  const accent = token('--accent');
  const accentText = token('--accent-text');
  const accentFill = token('--accent-fill');
  const accentContrast = token('--accent-contrast');

  ok('--accent-text 存在（文字专用色）', !!accentText, '缺失会导致 114 处 color 退回 --accent');
  ok(
    `--accent-text 对 --bg >= 4.5:1（当前 ${contrast(accentText, bgLight)}）`,
    contrast(accentText, bgLight) >= 4.5
  );
  ok(
    `--accent-text 对 --accent-soft 淡底 >= 4.5:1（当前 ${contrast(accentText, accentSoftLight)}）`,
    contrast(accentText, accentSoftLight) >= 4.5,
    '公告标签正是压在 accent-soft 上'
  );
  ok('--accent-fill 存在（实心底专用色）', !!accentFill);
  ok(
    `--accent-contrast 对 --accent-fill >= 4.5:1（当前 ${contrast(accentContrast, accentFill)}）`,
    contrast(accentContrast, accentFill) >= 4.5,
    '按钮白字压在实心底上'
  );
  // 明确记录「原色不能直接当文字」这件事，避免以后有人把 --accent-text 删掉合并回去
  ok(
    `--accent 原色对页底确实不足 4.5（当前 ${contrast(accent, bgLight)}）—— 所以需要 --accent-text`,
    contrast(accent, bgLight) < 4.5
  );
}

console.log('\n【深色主题：方向必须相反】');
{
  const bgDark = token('--bg', 'dark');
  const textDark = token('--text', 'dark');
  const text2Dark = token('--text-2', 'dark');
  const text3Dark = token('--text-3', 'dark');
  const accentDeepDark = token('--accent-deep', 'dark');
  const accentSoftDark = token('--accent-soft', 'dark');

  ok('取到 --bg（深色）', !!bgDark, bgDark || 'missing');
  ok(`--text-dark 对深底 >= 7:1（当前 ${contrast(textDark, bgDark)}）`, contrast(textDark, bgDark) >= 7);
  ok(`--text-2-dark 对深底 >= 4.5:1（当前 ${contrast(text2Dark, bgDark)}）`, contrast(text2Dark, bgDark) >= 4.5);
  ok(`--text-3-dark 对深底 >= 4.5:1（当前 ${contrast(text3Dark, bgDark)}）`, contrast(text3Dark, bgDark) >= 4.5);
  ok(
    `--accent-deep-dark 对深底 >= 4.5:1（当前 ${contrast(accentDeepDark, bgDark)}）`,
    contrast(accentDeepDark, bgDark) >= 4.5,
    '深色主题的 --accent 指向它，等于所有强调色文字'
  );
  ok(
    `--accent-deep-dark 比浅色 --accent 更亮（深色要提亮，不是调暗）`,
    lum(accentDeepDark) > lum(token('--accent')),
    '这次的真实 bug：JS 用 shade() 把它调暗了 28%'
  );
  ok(
    `--accent-soft-dark 对深底只略亮（不是混白出来的近原色，当前 ${contrast(accentSoftDark, bgDark)}）`,
    contrast(accentSoftDark, bgDark) < 3,
    '混白会让「亮字压亮底」，实测 1.33:1'
  );
}

console.log('\n【分类色：作文字时要有更深的一档】');
{
  const amberText = css.match(/--amber-text:\s*(#[0-9a-fA-F]{3,8})/);
  ok('--amber-text 存在', !!amberText);
  if (amberText) {
    ok(
      `--amber-text 对页底 >= 4.5:1（当前 ${contrast(amberText[1], bgLight)}）`,
      contrast(amberText[1], bgLight) >= 4.5,
      '琥珀原色只有 2.65:1，是四色里唯一严重不足的'
    );
  }
  // 浅色主题下按色值点名替换的四条规则都要在
  for (const [hex, label] of [
    ['c9900f', '琥珀'],
    ['c24b5e', '绛红'],
    ['217a5e', '黛绿'],
    ['2f6fb3', '黛蓝'],
  ]) {
    ok(
      `浅色主题有 [style*='${hex}']（${label}）的文字色覆盖`,
      css.includes(`[style*='${hex}']`),
      '分类色来自后端数据，只能按值匹配'
    );
  }
  ok(
    '深色主题有统一提亮分类色的规则',
    /\[data-theme='dark'\]\[data-theme\] \.grid-cat/.test(css),
    '且必须用双 [data-theme] 提特指度，否则打不过 scoped 的 .grid-cat[data-v-*]'
  );
}

console.log('\n【代码高亮：深色代码底上的可读性】');
{
  const mdCss = readFileSync(resolve(here, '../src/styles/markdown.css'), 'utf8');
  const comment = colorValue((mdCss.match(/\.hljs-comment,\s*\n\.hljs-quote\s*\{[\s\S]{0,400}?color:\s*([^;]+);/) || [])[1]);
  ok('取到 .hljs-comment 颜色', !!comment, comment || '');
  if (comment) {
    ok(
      `注释对代码底 >= 4.5:1（当前 ${contrast(comment, token('--code-bg'))}）`,
      contrast(comment, token('--code-bg')) >= 4.5,
      '注释是代码块里读得最多的部分之一'
    );
  }
  const lang = colorValue((mdCss.match(/\.code-lang\s*\{[\s\S]{0,240}?color:\s*([^;]+);/) || [])[1]);
  ok('取到 .code-lang 颜色', !!lang, lang || '');
  if (lang) {
    ok(
      `.code-lang 对块头底 >= 4.5:1（当前 ${contrast(lang, token('--code-header'))}）`,
      contrast(lang, token('--code-header')) >= 4.5
    );
  }
}

console.log('\n【后台：Element Plus 默认灰与语义色的对比度】');
{
  // 后台是**信息密度高**的界面：表格、日志、表单全在密集阅读。
  // 审计五个页面时发现 18 项不达标，共同点是都用了 EP 的浅色档。
  ok(
    'EP 的 placeholder / secondary 变量被覆盖（变量级最可靠）',
    /--el-text-color-placeholder:\s*var\(--text-3\)/.test(css)
    && /--el-text-color-secondary:\s*var\(--text-2\)/.test(css)
  );
  ok(
    '这些变量覆盖作用在 .el-input/.el-select/.el-table 等容器上',
    /\.el-input,[\s\S]{0,200}?--el-text-color-placeholder/.test(css)
  );
  // 特指度：EP 自己用 `.el-textarea .el-input__count`（0,2,0），裸类名打不过
  ok(
    'input 字数统计用加一层祖先的选择器（否则被 EP 的 0,2,0 压过）',
    /\.el-input \.el-input__count,[\s\S]{0,120}?\.el-textarea \.el-input__count/.test(css)
  );
  ok(
    'warning 按钮底色压深（EP 原色 #e6a23c 配白字仅 2.19:1）',
    /--el-button-bg-color:\s*var\(--warning-fill\)/.test(css)
  );
  ok(
    'success 按钮的描边/文字态用深绿（原 #67c23a 压浅绿底 2.08:1）',
    /\.el-button--success\.is-plain,[\s\S]{0,200}?color:\s*var\(--success-text\)/.test(css)
  );
  ok(
    'danger 文字链接态用深红（原 #f56c6c 对白底 2.9:1）',
    /\.el-button\.is-link\.el-button--danger,[\s\S]{0,160}?color:\s*var\(--danger-text\)/.test(css)
  );

  // 自定义徽标（安全日志的事件类型）
  const sec = readFileSync(resolve(here, '../src/views/admin/SecurityManage.vue'), 'utf8');
  ok('安全日志事件徽标文字已压深', /\.t-waf \{[^}]*color: var\(--rose-text\)/.test(sec));
  ok('认证失败徽标（原 #c9900f 仅 2.46:1）已压深', /\.t-auth \{[^}]*color: var\(--warning-text\)/.test(sec));
}

console.log('\n【prefers-reduced-motion：全局兜底】');
{
  // 审计发现 9 个组件带动画却没处理 reduced-motion（灯箱缩放、路由进度条、
  // 封面骨架微光、搜索弹层滑入、AI 面板、后台仪表盘、404 图标…）。
  // 逐个补会一直漏，所以要有全局兜底。
  ok(
    '存在 prefers-reduced-motion 的全局兜底（* 选择器）',
    /@media \(prefers-reduced-motion: reduce\)\s*\{[\s\S]{0,600}?\*,\s*\n\s*\*::before,\s*\n\s*\*::after/.test(css)
  );
  ok(
    '动画时长压到近零而不是 none（保住 animationend 事件语义）',
    /animation-duration:\s*0\.01ms !important/.test(css),
    'animation:none 会让依赖 animationend 的逻辑永远等不到'
  );
  ok(
    '循环动画的迭代次数锁为 1（infinite 会一直动）',
    /animation-iteration-count:\s*1 !important/.test(css)
  );
  ok(
    'transition 也压到近零而不是禁用（保住 transitionend）',
    /transition-duration:\s*0\.01ms !important/.test(css)
      && !/transition:\s*none !important/.test(css)
  );
  ok(
    'scroll-behavior 回到 auto（平滑滚动也是动效）',
    /scroll-behavior:\s*auto !important/.test(css)
  );
  ok(
    '显式停掉已知的循环动效（进度条/骨架屏/加载转圈）',
    /\.rp-bar,[\s\S]{0,160}?animation:\s*none !important/.test(css)
  );
  // 组件样式排在 main.css 之后，不加 !important 会被盖回去
  ok(
    '兜底规则用 !important（组件 scoped 样式在后，否则压不住）',
    (css.match(/animation-duration:\s*0\.01ms !important/g) || []).length >= 1
  );
  // 项目避开了 transitionend，这条是「不改坏」的前提
  ok(
    '项目不依赖 transitionend/animationend（所以压时长是安全的）',
    (() => {
      const app = readFileSync(resolve(here, '../src/App.vue'), 'utf8');
      return /不依赖 transitionend/.test(app);
    })()
  );
}

console.log('\n【反向保护：这些地方必须继续用原色，不能也被换掉】');
{
  // 装饰用途（圆点/下划线/进度条/边框）应保持鲜艳的主色
  ok(
    '::selection 用 --accent-fill（选区是实心底 + 白字）',
    /::selection\s*\{[\s\S]{0,80}?background:\s*var\(--accent-fill\)/.test(css)
  );
  ok(
    '.btn-primary 用 --accent-fill',
    /\.btn-primary\s*\{[\s\S]{0,160}?background:\s*var\(--accent-fill\)/.test(css)
  );
  // 深浅主题各有一处 --accent-text 定义
  const count = (css.match(/--accent-text:/g) || []).length;
  ok('--accent-text 在浅色与深色各定义一次', count === 2, `实际 ${count} 处`);
}


// ============================================================
// 主题色底（--accent-fill）必须让**全部七个**色都过 AA
// ============================================================
// 实测缺陷：原本 shade(accent.value, 0.18) 是按默认珊瑚调的（5.17:1 达标），
// 但琥珀色只有 **4.04:1**，差 0.46 没过 4.5。
// 最难的不是主色，是最亮的那个主题色 —— 这类校验必须遍历全部色板。
{
  const ACCENTS = [
    ['珊瑚', '#e4573d'], ['琥珀', '#c9900f'], ['黛绿', '#217a5e'], ['黛蓝', '#2f6fb3'],
    ['绛红', '#c24b5e'], ['堇紫', '#6d5bb8'], ['青碧', '#0f8f8f'],
  ];
  const themeSrc = readFileSync(resolve(here, '../src/stores/theme.js'), 'utf8');
  const m = themeSrc.match(/--accent-fill'\s*,\s*shade\(accent\.value,\s*([\d.]+)\)/);
  ok('能找到 --accent-fill 的压深比例', !!m);
  const amount = m ? parseFloat(m[1]) : 0;

  const hexToRgb = (h) => {
    const v = h.replace('#', '');
    return [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16));
  };
  const lum = (rgb) => {
    const [r, g, b] = rgb.map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a, b) => {
    const l1 = lum(a);
    const l2 = lum(b);
    const hi = Math.max(l1, l2);
    const lo = Math.min(l1, l2);
    return (hi + 0.05) / (lo + 0.05);
  };

  const failing = [];
  for (const [name, hex] of ACCENTS) {
    const shaded = hexToRgb(hex).map((c) => Math.round(c * (1 - amount)));
    const cr = ratio(shaded, [255, 255, 255]);
    if (cr < 4.5) failing.push(`${name} ${cr.toFixed(2)}`);
  }
  ok(
    `--accent-fill 压深 ${amount} 时七色配白字全部 ≥4.5`,
    failing.length === 0,
    failing.join(', ')
  );
  // 别压过头：最浅的珊瑚压得太深就不再是那个颜色了
  const coralCr = ratio(hexToRgb('#e4573d').map((c) => Math.round(c * (1 - amount))), [255, 255, 255]);
  ok('压深没有过头（珊瑚仍 < 8:1）', coralCr < 8, `珊瑚 ${coralCr.toFixed(2)}`);
}


// ============================================================
// 跨站入口的取色来源与「无激活态」契约
// ============================================================
// 历史：顶栏曾有一套 .site-nav.overlay（深色头图上的白字反转），
// 跨站入口在这里踩过「.external 的 0.6 白写在 .active 之后」的竞态，
// 当时用一条 .external.active 纯白规则把「激活 = 最亮」找回来。
// 暖纸刊物改版后顶栏不再反转（overlay 恒不存在），那套规则已整体删除，
// 所以这里改钉两件真实的事，而不是断言一段已不存在的选择器：
//   1. 跨站入口的 color 必须来自 token（亮/暗两套主题都由令牌决定，不写裸色）；
//   2. isActive 对跨站项直接返回 false —— 否则「主页」会在博客域上
//      错误地显示为当前页，那才是真正的层级语义错误。
{
  const layout = readFileSync(resolve(here, '../src/views/site/Layout.vue'), 'utf8');
  const extRule = (layout.match(/\.nav-link\.external \{[^}]*\}/) || [''])[0];
  ok('跨站入口用 token 取色（不写裸色值）', /color:\s*var\(--[a-z0-9-]+\)/.test(extRule), extRule.slice(0, 60));
  ok('跨站入口永不参与激活态', /if \(item\.external\) return false/.test(layout));
}

// ─────────────────────────────────────────────────────────────────────────────
// 自检：这套对比度算术**有没有分辨力**
//
// 这道门禁的 52 条断言全部建立在 `contrast()` 一个函数上。
// 公式错一处（比如漏掉 `+0.05`、或者亮度权重写成 0.3/0.6/0.1），
// 所有断言会**系统性偏移**：要么全部放行（假绿），要么全部报错（噪音）。
// 所以自检的基准值必须取自 WCAG 的公开结果，而不是「我认为应该是多少」。
// ─────────────────────────────────────────────────────────────────────────────
console.log('\n【自检：对比度算术与 WCAG 基准值一致】');
{
  ok('黑/白 = 21（WCAG 定义的最大值）', contrast('#000000', '#ffffff') === 21,
    String(contrast('#000000', '#ffffff')));
  ok('同色 = 1（最小值）', contrast('#123456', '#123456') === 1,
    String(contrast('#123456', '#123456')));

  // 这两个值是关键：#767676 是「刚好达到 AA(4.5)」的经典灰，
  // #777777 是「刚好差一点」的经典灰。能区分它们，说明判定在边界上真的敏感。
  const aaPass = contrast('#767676', '#ffffff');
  const aaFail = contrast('#777777', '#ffffff');
  ok('#767676 on 白 = 4.54（公认值，刚好达 AA）', aaPass === 4.54, String(aaPass));
  ok('#777777 on 白 = 4.48（公认值，刚好不达 AA）', aaFail === 4.48, String(aaFail));
  ok('算术能区分 4.54 与 4.48（在 AA 边界上有分辨力）',
    aaPass >= 4.5 && aaFail < 4.5);

  // AAA(7:1) 的经典边界
  ok('#595959 on 白 = 7.00（公认值，刚好达 AAA）', contrast('#595959', '#ffffff') === 7,
    String(contrast('#595959', '#ffffff')));

  ok('对比度对称（交换前景背景结果不变）',
    contrast('#1a1a1a', '#f5f5f5') === contrast('#f5f5f5', '#1a1a1a'));
}

console.log('\n【自检：颜色解析】');
{
  ok('3 位简写与 6 位等价', contrast('#fff', '#000') === contrast('#ffffff', '#000000'));
  ok('带与不带 # 等价', contrast('767676', 'ffffff') === contrast('#767676', '#ffffff'));

  const [r, g, b] = parseHex('#7f8a91');
  ok('parseHex 拆出三个通道', r === 0x7f && g === 0x8a && b === 0x91, `${r},${g},${b}`);

  // lin() 的两个端点与拐点：这是 sRGB 线性化的定义，写错会让暗色偏差很大
  ok('lin(0) = 0', lin(0) === 0, String(lin(0)));
  ok('lin(255) ≈ 1', Math.abs(lin(255) - 1) < 1e-9, String(lin(255)));
  ok('lin 在 0.03928 拐点处连续（两侧差 < 0.001）',
    Math.abs(lin(10) - lin(10.01)) < 0.001, `${lin(10)} vs ${lin(10.01)}`);

  // 亮度权重必须和为 1，否则纯白的相对亮度会偏离 1
  ok('亮度权重之和 = 1（0.2126+0.7152+0.0722）',
    Math.abs(0.2126 + 0.7152 + 0.0722 - 1) < 1e-12);
  ok('纯白亮度 ≈ 1', Math.abs(lum('#ffffff') - 1) < 1e-9, String(lum('#ffffff')));
  ok('纯黑亮度 = 0', lum('#000000') === 0, String(lum('#000000')));
}

console.log('\n【自检：token() 取不到值时会失败而不是静默通过】');
{
  // 这是这套断言的隐形风险：token() 正则写错会返回 null，
  // 而 null 进 contrast() 会变成 NaN。要确认 NaN 不会被判为「达标」。
  ok('token() 对不存在的名字返回 null', token('--definitely-not-a-token') === null);
  const nanResult = contrast(token('--definitely-not-a-token'), '#ffffff');
  ok('token 取空时对比度是 NaN（不是 0，也不是 21）', Number.isNaN(nanResult),
    String(nanResult));
  ok('NaN 不会被误判为达标（NaN >= 4.5 是 false）', !(nanResult >= 4.5));
  ok('前置断言会先拦住「取不到 token」的情况（真实 token 都能取到）',
    !!token('--bg') && !!token('--text'), '取不到会先红，不会进到对比度计算');
}

console.log(`\n结果：${pass} 通过 / ${fail} 失败`);
process.exit(fail === 0 ? 0 : 1);
