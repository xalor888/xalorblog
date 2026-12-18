/**
 * readingPrefs 的行为回归
 *
 * 重点不是「能存能取」，而是**坏输入不得污染样式**：
 * localStorage 里出现 ''、'abc'、'NaN'、越界值、旧版本写错的大小写时，
 * 必须安静地回落到默认值，而不是把 `font-size: NaNpx` 灌进 DOM。
 *
 * 用法：node scripts/test-reading-prefs.mjs
 */
import { readDesignCss } from './lib/sourceText.mjs';
import {
  FONT_SIZE,
  LINE_HEIGHT,
  READ_WIDTH,
  STORAGE_KEYS,
  loadFontSize,
  loadLineHeight,
  loadReadWidth,
  loadFontStyle,
  loadFocusMode,
  stepFontSize,
  stepLineHeight,
  stepReadWidth,
  saveFontSize,
  saveLineHeight,
  saveReadWidth,
  saveFontStyle,
  saveFocusMode,
  charsPerLine,
} from '../src/utils/readingPrefs.js';

let pass = 0;
let fail = 0;
/** 真值断言（用于「满足条件」而不是「等于某值」的场景） */
function ok(name, cond, detail) {
  if (cond) {
    pass += 1;
    console.log(`  ✓ ${name}`);
  } else {
    fail += 1;
    console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

function eq(name, got, want) {
  if (Object.is(got, want)) {
    pass += 1;
    console.log(`  ✓ ${name}`);
  } else {
    fail += 1;
    console.log(`  ✗ ${name} — 期望 ${JSON.stringify(want)}，实际 ${JSON.stringify(got)}`);
  }
}

/** 最小 localStorage 桩：可预置坏值、可断言写回了什么 */
function storageOf(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    _dump: () => Object.fromEntries(map),
  };
}

console.log('\n【读取：坏值必须回落默认值】');
eq('空字符串 → 默认字号（Number("")===0 是个坑）', loadFontSize(storageOf({ [STORAGE_KEYS.fontSize]: '' })), FONT_SIZE.def);
eq('非数字 → 默认字号', loadFontSize(storageOf({ [STORAGE_KEYS.fontSize]: 'abc' })), FONT_SIZE.def);
eq('NaN 字面量 → 默认字号', loadFontSize(storageOf({ [STORAGE_KEYS.fontSize]: 'NaN' })), FONT_SIZE.def);
eq('Infinity → 默认字号', loadFontSize(storageOf({ [STORAGE_KEYS.fontSize]: 'Infinity' })), FONT_SIZE.def);
eq('越界偏大 → 夹到上界', loadFontSize(storageOf({ [STORAGE_KEYS.fontSize]: '999' })), FONT_SIZE.max);
eq('越界偏小 → 夹到下界', loadFontSize(storageOf({ [STORAGE_KEYS.fontSize]: '2' })), FONT_SIZE.min);
eq('合法值原样返回', loadFontSize(storageOf({ [STORAGE_KEYS.fontSize]: '18' })), 18);
eq('无记录 → 默认字号', loadFontSize(storageOf()), FONT_SIZE.def);

eq('行距坏值 → 默认', loadLineHeight(storageOf({ [STORAGE_KEYS.lineHeight]: 'wide' })), LINE_HEIGHT.def);
eq('行距越界 → 夹住', loadLineHeight(storageOf({ [STORAGE_KEYS.lineHeight]: '9' })), LINE_HEIGHT.max);
eq('行距浮点误差 → 2 位小数', loadLineHeight(storageOf({ [STORAGE_KEYS.lineHeight]: '1.9000000000000001' })), 1.9);

eq('版心坏值 → 默认', loadReadWidth(storageOf({ [STORAGE_KEYS.readWidth]: 'x' })), READ_WIDTH.def);
eq('版心越界 → 夹住', loadReadWidth(storageOf({ [STORAGE_KEYS.readWidth]: '3000' })), READ_WIDTH.max);

eq('字体风格大小写写错 → 回落 sans', loadFontStyle(storageOf({ [STORAGE_KEYS.fontStyle]: 'Serif' })), 'sans');
eq('字体风格 serif 生效', loadFontStyle(storageOf({ [STORAGE_KEYS.fontStyle]: 'serif' })), 'serif');

eq('沉浸模式只认 1', loadFocusMode(storageOf({ [STORAGE_KEYS.focusMode]: 'true' })), false);
eq('沉浸模式 1 生效', loadFocusMode(storageOf({ [STORAGE_KEYS.focusMode]: '1' })), true);

console.log('\n【storage 抛异常（隐私模式）不得炸】');
const throwing = {
  getItem() { throw new Error('SecurityError'); },
  setItem() { throw new Error('QuotaExceededError'); },
};
eq('读取异常 → 默认字号', loadFontSize(throwing), FONT_SIZE.def);
eq('写入异常不抛（本次会话内仍生效）', (() => {
  try {
    saveFontSize(throwing, 18);
    return 'ok';
  } catch (e) {
    return 'threw';
  }
})(), 'ok');

console.log('\n【步进：到边界停住，不回绕】');
eq('字号 +1', stepFontSize(16, 1), 17);
eq('字号到上界停住', stepFontSize(FONT_SIZE.max, 1), FONT_SIZE.max);
eq('字号到下界停住', stepFontSize(FONT_SIZE.min, -1), FONT_SIZE.min);
eq('步进时坏输入按默认值起算', stepFontSize('oops', 1), FONT_SIZE.def + 1);
eq('行距 +1 步', stepLineHeight(1.9, 1), 2.05);
eq('行距到上界停住', stepLineHeight(LINE_HEIGHT.max, 1), LINE_HEIGHT.max);
eq('行距到下界停住', stepLineHeight(LINE_HEIGHT.min, -1), LINE_HEIGHT.min);
eq('版心 -1 步', stepReadWidth(760, -1), 700);
eq('版心到下界停住', stepReadWidth(READ_WIDTH.min, -1), READ_WIDTH.min);

console.log('\n【写入：越界值先夹再存】');
{
  const s = storageOf();
  saveFontSize(s, 999);
  eq('存的字号被夹到上界', s._dump()[STORAGE_KEYS.fontSize], String(FONT_SIZE.max));
}
{
  const s = storageOf();
  saveFontStyle(s, 'SERIF');
  eq('存的字体风格被规范化', s._dump()[STORAGE_KEYS.fontStyle], 'sans');
}
{
  const s = storageOf();
  saveFocusMode(s, true);
  eq('存的沉浸模式是 1', s._dump()[STORAGE_KEYS.focusMode], '1');
}
{
  const s = storageOf();
  saveLineHeight(s, 2.4);
  eq('存的行距可读回', loadLineHeight(s), 2.4);
}

console.log('\n【每行字数反馈】');
eq('760/16 → 约 48 字', charsPerLine(760, 16), 48);
eq('980/20 → 49 字', charsPerLine(980, 20), 49);
eq('坏输入不返回 NaN', Number.isFinite(charsPerLine('x', 'y')), true);

console.log('\n【接线：文章页真的用上了这些偏好】');
{
  const { readFileSync } = await import('node:fs');
  const { fileURLToPath } = await import('node:url');
  const { dirname, resolve } = await import('node:path');
  const here = dirname(fileURLToPath(import.meta.url));
  const detail = readFileSync(resolve(here, '../src/views/site/ArticleDetail.vue'), 'utf8');
  const mainCss = readDesignCss(resolve(here, '..'));

  eq('文章页从 readingPrefs 读字号（不再自己 Number(localStorage)）',
    /loadFontSize\(localStorage\)/.test(detail), true);
  eq('文章页不再有裸 Number(localStorage.getItem(...)) 的字号读取',
    /Number\(localStorage\.getItem\('xalor_font_size'\)\)/.test(detail), false);
  eq('行距接进正文行内样式', /lineHeight: String\(lineHeight\)/.test(detail), true);
  eq('版心接进正文行内样式', /maxWidth: readWidth \+ 'px'/.test(detail), true);
  eq('沉浸开关写回 storage', /saveFocusMode\(localStorage/.test(detail), true);
  eq('沉浸状态挂在 <html> 上', /documentElement\.dataset\.focus/.test(detail), true);
  eq('离开文章页会清掉沉浸状态（不带到首页）',
    /dataset\.focus = ''/.test(detail), true);

  eq('全局样式里隐藏导航/页脚/浮层栈/粒子层',
    /html\[data-focus='on'\] \.site-nav[\s\S]{0,300}html\[data-focus='on'\] \.ambient/.test(mainCss), true);
  eq('沉浸时正文卡片去掉玻璃材质', /html\[data-focus='on'\] \.detail-main/.test(mainCss), true);
  eq('减弱动画时沉浸切换不过渡',
    /prefers-reduced-motion[\s\S]{0,400}data-focus/.test(mainCss), true);

  eq('工具栏暴露行距控件', /changeLineHeight/.test(detail), true);
  eq('工具栏暴露版心控件', /changeReadWidth/.test(detail), true);
  eq('版心给出每行字数反馈', /charsPerLineValue/.test(detail), true);

  // 手机上 11 个控件需要 463px、可用只有 324px → 必须折叠成「沉浸 + Aa」两个按钮
  eq('窄屏把阅读设置收进 Aa 折叠按钮',
    /class="rt-btn rt-wide rt-toggle"/.test(detail), true);
  eq('Aa 按钮默认收起',
    /const toolbarExpanded = ref\(false\)/.test(detail), true);
  eq('收起态不渲染设置组（display:none 不占位也不可聚焦）',
    /\.reading-toolbar:not\(\.expanded\) \.rt-group[\s\S]{0,80}display:\s*none/.test(detail), true);
  // 选择器特指度坑：单写 .rt-toggle 会被后面的 .rt-btn{display:flex} 覆盖
  eq('桌面端隐藏 Aa 用 .rt-btn.rt-toggle（同级选择器会被覆盖）',
    /\.rt-btn\.rt-toggle\s*\{\s*display:\s*none/.test(detail), true);
  eq('正文版心不再做 max-width 过渡（每帧重排上万字）',
    /transition:\s*max-width/.test(detail), false);
}

console.log('\n【代码块复制 / 图片属性 / 目录滚动】');
{
  const { readFileSync } = await import('node:fs');
  const { fileURLToPath } = await import('node:url');
  const { dirname, resolve } = await import('node:path');
  const here = dirname(fileURLToPath(import.meta.url));
  const md = readFileSync(resolve(here, '../src/utils/markdown.js'), 'utf8');
  // 复制交互已从渲染栈拆到轻量模块（App.vue 首屏不再下载 marked/hljs/dompurify）；
  // 渲染产物（data-copy/role=status）仍在 markdown.js，事件与反馈在 mdi。
  const mdi = readFileSync(resolve(here, '../src/utils/markdownInteractions.js'), 'utf8');
  // 复制实现已合并到 utils/clipboard.js（两个模块的代码块按钮都调它）——
  // 断言必须钉唯一实现，否则合并后就变成「在一个不再包含该代码的文件里找 execCommand」。
  const clip = readFileSync(resolve(here, '../src/utils/clipboard.js'), 'utf8');
  const detail = readFileSync(resolve(here, '../src/views/site/ArticleDetail.vue'), 'utf8');
  const mdCss = readFileSync(resolve(here, '../src/styles/markdown.css'), 'utf8');

  // --- 代码块复制 ---
  // 旧实现丢弃了 execCommand 的返回值，并在 catch 里静默 → 非安全上下文点了没反应。
  eq('复制走 execCommand 时读取真实返回值（不能只看有没有抛异常）',
    /execCommand\(['"]copy['"]\)/.test(clip) && /ok = document\.execCommand\(['"]copy['"]\) === true/.test(clip), true);
  eq('复制成功与失败都有反馈（不是静默）',
    /已复制/.test(mdi) && /复制失败/.test(mdi), true);
  eq('复制反馈 1.6s 后复位',
    /COPY_FEEDBACK_MS\s*=\s*1600/.test(mdi), true);
  // innerText 会把缩进塌成单空格，代码块复制最要紧的正是缩进
  eq('读代码用 textContent 而不是 innerText（保缩进）',
    /code\.textContent/.test(mdi) && !/code\.innerText/.test(mdi), true);
  eq('连点不会叠定时器（用 WeakMap 按按钮存）',
    /copyTimers\s*=\s*new WeakMap/.test(mdi), true);

  // --- 图片属性 ---
  eq('loading 与 decoding 独立补齐（eager 的图也要有 decoding）',
    /attrs\.loading === undefined/.test(md) && /attrs\.decoding === undefined/.test(md), true);
  // 语义修正：alt="" 是作者声明的装饰图，不该被 aria-label 覆盖
  eq('只给「连 alt 属性都没有」的图补 aria-label（alt="" 是装饰图）',
    /attrs\.alt === undefined/.test(md), true);

  eq('正文图片缺省 width/height 时补 16:9 占位（防 CLS）',
    /width="800"/.test(md) && /height="450"/.test(md), true);
  eq('手写 aria-label / aria-hidden 不被覆盖',
    /attrs\['aria-label'\] === undefined/.test(md) && /attrs\['aria-hidden'\] === undefined/.test(md), true);
  eq('灯箱 caption 有 alt 缺失兜底', /aria-label/.test(detail), true);

  // --- 目录 ---
  // 真实缺陷：.toc-item 的 overflow:hidden 让 flex 子项的 min-height:auto 归零，
  // 27 项被压成 13.6px，总高恰好等于容器高 → scrollHeight===clientHeight → 永远滚不动
  eq('目录项不被 flex 压扁（flex-shrink: 0）',
    /\.toc-item[\s\S]{0,400}?flex-shrink:\s*0/.test(detail), true);
  eq('手机抽屉目录项同样锁死',
    /\.td-item[\s\S]{0,400}?flex-shrink:\s*0/.test(detail), true);
  eq('高亮项会滚入目录视口（block: nearest，不叠动画）',
    /scrollIntoView\(\{[^}]*block:\s*['"]nearest['"]/.test(detail), true);
  eq('目录跟随用 rAF 合并同帧多次高亮变化',
    /requestAnimationFrame/.test(detail), true);

  // --- 样式 ---
  eq('复制失败态有独立配色（不能长得像成功）',
    /\.code-copy\.copy-failed/.test(mdCss), true);
  // 实测：三个状态的文字宽度是 62 / 72 / 69px，5.2em 不够，必须 >=6em，
  // 且文件里不能有更窄的重复声明把它的效果覆盖掉（dist 里后写的赢）。
  eq('复制按钮锁宽 >=6em（实测「已复制 ✓」需 6.06em）',
    /\.code-copy[\s\S]{0,600}?min-width:\s*([6-9]|[1-9]\d)(\.\d+)?em/.test(mdCss), true);
  {
    const all = [...mdCss.matchAll(/min-width:\s*([\d.]+)em/g)].map((m) => Number(m[1]));
    const minEm = all.length ? Math.min(...all) : Infinity;
    ok('没有更窄的重复 min-width 覆盖它', minEm >= 6, all.length ? `最小 ${minEm}em` : '未声明');
  }
}

console.log('\n【列表页空态：文案必须对应真实筛选条件】');
{
  const { readFileSync } = await import('node:fs');
  const { fileURLToPath } = await import('node:url');
  const { dirname, resolve } = await import('node:path');
  const here = dirname(fileURLToPath(import.meta.url));
  const list = readFileSync(resolve(here, '../src/views/site/ArticleList.vue'), 'utf8');

  // 真实缺陷：分类/标签筛选没结果时，页面却说「换个关键词试试」——
  // 而按分类进来的人面前根本没有关键词输入框，这句建议会把读者带偏。
  // 这三条原本钉的是字面量 `分类「${c.name}」下还没有文章`，
  // 而筛选现在可以**叠加**（分类 + 标签 + 关键词），空态必须一次说出全部条件，
  // 于是改成了 parts 收集 + join。
  // 断言改成匹配**意图**：三个条件都要能被表达出来，而不是钉死句式。
  const emptyFn = (list.match(/const emptyTitle = computed\(\(\) => \{[\s\S]*?\n\}\)/) || [''])[0];
  ok('空态会把关键词写进文案（含用户输入本身）',
    /parts\.push\(`「\$\{kw\.value\}」`\)/.test(emptyFn), emptyFn.slice(0, 40));
  ok('空态按分类给文案（能查到分类名就用名字）',
    /分类「\$\{c\.name\}」/.test(emptyFn));
  ok('空态按标签给文案', /标签「\$\{t\.name\}」/.test(emptyFn));
  ok('多个条件同时生效时全部列出（叠加后才成立的需求）',
    /同时满足 \$\{parts\.join/.test(emptyFn));
  ok('无筛选时不说「换个关键词」（那是两种完全不同的空）',
    /还没有发布文章，敬请期待/.test(list));
  ok('分类/标签筛选下提供「清除筛选」而不是让读者猜关键词',
    /清除筛选/.test(list) && /function clearFilter\(\)/.test(list));
  {
    // 取出 clearFilter 的函数体，在体内独立断言（避免被相邻行打断）
    const body = (list.match(/function clearFilter\(\) \{([\s\S]*?)\n\}/) || [])[1] || '';
    ok('清除筛选会清掉 keyword / category / tag',
      /delete q\.keyword/.test(body) && /delete q\.category/.test(body) && /delete q\.tag/.test(body));
    ok('清除筛选不动 sort（排序是偏好，不是筛选）', !/delete q\.sort/.test(body));
    ok('清除筛选不动 pageSize（每页条数同理）', !/delete q\.pageSize/.test(body));
    ok('清除筛选会回到第一页（否则清完可能停在空页）', /delete q\.page|page:\s*undefined/.test(body));
  }
  ok('空态有第二行「怎么办」的提示',
    /empty-hint/.test(list));
}

console.log('\n【空态必须有出口：任何筛选都要能一键清除】');
{
  const { readFileSync } = await import('node:fs');
  const { dirname, resolve } = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const here = dirname(fileURLToPath(import.meta.url));
  const list = readFileSync(resolve(here, '../src/views/site/ArticleList.vue'), 'utf8');
  // 真实缺陷：清除按钮原来只判断 category/tag，
  // 关键词搜不到时空态里只有「随便看看」—— 读者想退回全部文章
  // 只能自己爬到顶端删输入框。关键词恰恰最容易搜空。
  ok(
    '清除筛选按钮的显示条件是 hasFilter（涵盖关键词/分类/标签）',
    /<button\s+\n?\s*v-if="hasFilter"[\s\S]{0,160}?清除筛选/.test(list)
  );
  ok(
    '不再只用 category||tag 作为清除按钮的条件',
    !/v-if="activeCategory \|\| activeTag"[\s\S]{0,120}?清除筛选/.test(list),
    '关键词筛选无结果时就没有出口了'
  );
  ok(
    '空态同时提供「随便看看」作为第二条路',
    /v-if="hasFilter"[\s\S]{0,260}?随便看看/.test(list)
  );
  const fn = list.match(/function clearFilter\(\) \{([\s\S]*?)\n\}/);
  ok('clearFilter 保留 sort（清筛选不该动排序）', fn ? !fn[1].includes('sort') : false);
  ok('clearFilter 保留 pageSize（清筛选不该动每页条数）', fn ? !fn[1].includes('pageSize') : false);
}

console.log('\n【加载失败必须区别于「没有文章」】');
{
  const { readFileSync } = await import('node:fs');
  const { dirname, resolve } = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const here = dirname(fileURLToPath(import.meta.url));
  const list = readFileSync(resolve(here, '../src/views/site/ArticleList.vue'), 'utf8');

  // 实测：网络全断时出现过完整失败态（提示 + 重试），重试能恢复 6 篇文章。
  // 但对用户来说「加载失败」与「真的没有文章」含义完全相反：
  // 一个要检查网络，一个要换关键词。不能只靠颜色区分。
  ok(
    '失败态带 role=alert（读屏立刻播报，不用等用户发现）',
    /class="empty-state state-error" role="alert"/.test(list)
  );
  ok(
    '失败态有独立类名 state-error（与「没有文章」可区分）',
    list.includes('state-error')
  );
  ok(
    '失败提示说清原因并提供重试',
    list.includes('加载失败') && /retry-btn[^>]*>重试|@click="load\(page\)">重试/.test(list)
  );
  ok(
    '重试沿用当前页码（load(page)），失败不该把读者送回第 1 页',
    /@click="load\(page\)">重试/.test(list),
    '原来是 load(1)'
  );
  ok(
    '失败时不清空 page（否则重试无法沿用）',
    !/loadFailed\.value = true;[\s\S]{0,80}?page\.value = 1/.test(list)
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 自检：前半段是行为测试（import 真模块断言返回值），不需要自检；
// 后半段是**源码检查**（读 .vue / .css 跑正则），这里补上的就是后者的保障。
//
// 源码检查最隐蔽的失效方式：`eq(name, /X/.test(src), false)` 这类否定断言，
// 如果被检查的文件里有一段注释**提到** X（比如「不要写成 X」），断言会假红；
// 反过来如果 src 是空串，任何否定断言都会假绿。
// ─────────────────────────────────────────────────────────────────────────────
console.log('\n【自检：源码检查的注释陷阱与空输入】');
{
  const { readFileSync } = await import('node:fs');
  const { fileURLToPath } = await import('node:url');
  const { dirname, resolve } = await import('node:path');
  const { stripCommentLines } = await import('./lib/sourceText.mjs');
  const here = dirname(fileURLToPath(import.meta.url));
  const rawDetail = readFileSync(resolve(here, '../src/views/site/ArticleDetail.vue'), 'utf8');

  // a) 否定断言在空串上必然通过 —— 这是所有源码检查的共同陷阱
  ok('自检：空串上「不许出现 X」必然通过（所以必须另有断言保证文件非空）',
    !/Number\(localStorage\.getItem\('xalor_font_size'\)\)/.test(''));
  ok('真实 ArticleDetail.vue 非空', rawDetail.length > 1000, String(rawDetail.length));

  // b) 注释里的反例会绊倒否定断言
  const fakeWithComment = "// 旧写法：Number(localStorage.getItem('xalor_font_size')) 已废弃\nconst a = 1;";
  ok('自检：注释里的反例会让否定断言假红（这就是要剥注释的理由）',
    /Number\(localStorage\.getItem\('xalor_font_size'\)\)/.test(fakeWithComment) === true);
  ok('自检：剥注释后同一个样本不再命中',
    /Number\(localStorage\.getItem\('xalor_font_size'\)\)/.test(stripCommentLines(fakeWithComment)) === false);

  // c) 真实文件：剥注释前后，被禁止的写法都不存在（说明这些断言不依赖注释）
  const strippedDetail = stripCommentLines(rawDetail);
  for (const [label, re] of [
    ['裸 Number(localStorage) 字号读取', /Number\(localStorage\.getItem\('xalor_font_size'\)\)/],
    ['max-width 过渡', /transition:\s*max-width/],
  ]) {
    ok(`自检：真实文件里没有「${label}」（剥注释后同样没有）`,
      !re.test(rawDetail) && !re.test(strippedDetail));
  }

  // d) 正向断言必须在剥注释后仍然成立（否则说明它依赖注释里的文字）
  for (const [label, re] of [
    ['loadFontSize(localStorage)', /loadFontSize\(localStorage\)/],
    ['documentElement.dataset.focus', /documentElement\.dataset\.focus/],
  ]) {
    ok(`自检：剥注释后仍能匹配「${label}」（断言不依赖注释）`, re.test(strippedDetail));
  }

  // e) readingPrefs 的默认值本身要合理（后半段的源码断言依赖这些常量存在）
  // 注意字段名是 def，不是 default
  ok('自检：FONT_SIZE 默认值是正数', FONT_SIZE.def > 0, String(FONT_SIZE.def));
  ok('自检：FONT_SIZE 的 min < def < max',
    FONT_SIZE.min < FONT_SIZE.def && FONT_SIZE.def < FONT_SIZE.max,
    `${FONT_SIZE.min}/${FONT_SIZE.def}/${FONT_SIZE.max}`);
  ok('自检：STORAGE_KEYS 都是非空字符串',
    Object.values(STORAGE_KEYS).every((k) => typeof k === 'string' && k.length > 0));
}

// 这里原本有一个空的章节标题「【空态文案区分层级】」，紧跟 process.exit —— 没有任何断言。
// 空态文案的检查在 §「列表页空态：文案必须对应真实筛选条件」里，那个段落是完整的。
// 保留一个空标题会让读数的人以为这段有断言却看不见输出（实际是零断言）。
// 已删除；元门禁 test-gate-integrity 现在会检查「标题之后必须有断言」。

console.log(`\n结果：${pass} 通过 / ${fail} 失败`);
process.exit(fail === 0 ? 0 : 1);
