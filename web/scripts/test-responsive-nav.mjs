/**
 * U2 响应式 / 双站导航一致性门禁（构建前执行，无需浏览器）
 *
 * 验收项 U2 要求：
 *   - 390 / 768 / 1024 / 1440 四档视口无横向滚动；
 *   - 触控目标 ≥ 44px；
 *   - 双站（xalor.cn 个人主页 / blog.xalor.cn 博客）导航一致。
 *
 * 其中「某一档视口真的没有溢出」只能由浏览器量出来（见本轮日志的 ego-browser
 * 实测记录）。静态门禁负责钉住那些**一旦被重构就会静默退化**的契约：
 *
 *   1. 两个 Layout 的移动导航断点必须相同（原先 900 / 860，同一套交互在两站
 *      差 40px 才切换，平板竖屏上一边是汉堡、一边是挤扁的横排链接）；
 *   2. 触摸设备上图标按钮 / 汉堡 / 导航链接必须有 44×44 热区（原先 34–38px）；
 *   3. 两站移动菜单的开合语义必须一致：aria-expanded、aria-controls 指向真实
 *      容器、标签随状态变化、遮罩、打开后焦点进面板、ESC 关闭、关闭后焦点归还；
 *   4. 跨站导航目标双向一致：主页有「文章 / 友链 / 关于」的博客入口，
 *      博客有回主页入口；
 *   5. 横向溢出的最后一道闸不能被删：body overflow-x: clip 与两个主内容区的
 *      min-width: 0（flex item 默认 min-width:auto 会把长内容撑出视口）。
 *
 * 每条规则都带自检：先证明它能对坏输入变红，再拿它审真实源码。
 */

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripCommentLines, readDesignCss } from './lib/sourceText.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const web = resolve(here, '..');

let pass = 0;
const failures = [];
function ok(name, cond, detail = '') {
  if (cond) {
    pass += 1;
    console.log(`  ✓ ${name}`);
  } else {
    failures.push(`${name}${detail ? ` — ${detail}` : ''}`);
    console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

const read = (p) => readFileSync(resolve(web, p), 'utf8');
const templateOf = (src) => {
  const m = src.match(/<template>([\s\S]*)<\/template>/);
  return (m ? m[1] : '').replace(/<!--[\s\S]*?-->/g, '');
};
const scriptOf = (src) => (src.match(/<script setup>([\s\S]*?)<\/script>/) || ['', ''])[1];

/* ------------------------------------------------------------------ *
 * 判据（纯函数，便于自检）
 * ------------------------------------------------------------------ */

/** 从 CSS 找到「移动导航切换点」：同一段 media 里 `.nav-links` 被隐藏、汉堡出现。 */
function navBreakpoint(css) {
  const blocks = maxWidthBlocks(css);
  for (const b of blocks) {
    if (/\.nav-links\s*\{\s*display:\s*none/.test(b.body)
      && /\.hamburger\s*\{\s*display:\s*(flex|block)/.test(b.body)) {
      return b.width;
    }
  }
  return null;
}

/** 把 CSS 里每个 `@media (max-width: Npx)` 拆成 { width, body }。 */
function maxWidthBlocks(css) {
  const text = String(css);
  const out = [];
  const re = /@media\s*\(max-width:\s*(\d+)px\)\s*\{/g;
  let m;
  while ((m = re.exec(text))) {
    const open = text.indexOf('{', m.index);
    let depth = 0;
    let end = -1;
    for (let i = open; i < text.length; i += 1) {
      if (text[i] === '{') depth += 1;
      else if (text[i] === '}') {
        depth -= 1;
        if (depth === 0) { end = i; break; }
      }
    }
    if (end < 0) break;
    out.push({ width: Number(m[1]), body: text.slice(open + 1, end) });
    re.lastIndex = end + 1;
  }
  return out;
}

/** 用花括号配平截出一段 `@media (...)` 规则体（CSS 注释需先剥掉）。 */
function mediaBlocks(css, headerRe) {
  const text = String(css);
  const blocks = [];
  let from = 0;
  while (from < text.length) {
    headerRe.lastIndex = 0;
    const m = headerRe.exec(text.slice(from));
    if (!m) break;
    const start = from + m.index;
    const open = text.indexOf('{', start);
    if (open < 0) break;
    let depth = 0;
    let end = -1;
    for (let i = open; i < text.length; i += 1) {
      if (text[i] === '{') depth += 1;
      else if (text[i] === '}') {
        depth -= 1;
        if (depth === 0) { end = i; break; }
      }
    }
    if (end < 0) break;
    blocks.push(text.slice(open + 1, end));
    from = end + 1;
  }
  return blocks;
}

/** 某选择器是否在 `(pointer: coarse)` 规则里拿到 ≥44px 的最小热区。 */
function coarseTarget(css, selector) {
  const blocks = mediaBlocks(String(css), /@media\s*\(pointer:\s*coarse\)\s*\{/);
  return blocks.some((body) => {
    // 选择器必须**作为完整 token**出现，避免 `.nav-link` 命中 `.nav-links`
    const selRe = new RegExp(`${selector.replace('.', '\\.')}(?![\\w-])`);
    return selRe.test(body)
      && /min-width:\s*4[4-9]px|min-width:\s*[5-9]\dpx/.test(body)
      && /min-height:\s*4[4-9]px|min-height:\s*[5-9]\dpx/.test(body);
  });
}

/** 窄屏（≤900px）也必须有 44px 热区：模拟器的 pointer 未必是 coarse。 */
function narrowTarget(css, selector) {
  const blocks = mediaBlocks(String(css), /@media\s*\(max-width:\s*900px\)\s*\{/);
  return blocks.some((body) => {
    const selRe = new RegExp(`${selector.replace('.', '\\.')}(?![\\w-])`);
    return selRe.test(body)
      && /min-width:\s*4[4-9]px|min-width:\s*[5-9]\dpx/.test(body)
      && /min-height:\s*4[4-9]px|min-height:\s*[5-9]\dpx/.test(body);
  });
}

/** 某条简单选择器的规则体里是否有 min-width: 0（允许 flex item 被压缩）。 */
function hasMinWidthZero(src, selector) {
  const i = String(src).indexOf(`${selector} {`);
  if (i < 0) return false;
  const body = String(src).slice(i, i + 500);
  const end = body.indexOf('}');
  return end > 0 && /min-width:\s*0/.test(body.slice(0, end));
}

/** 移动菜单的开合语义契约。 */
function mobileMenuContract(template, script) {
  const checks = {
    expanded: /:aria-expanded="mobileOpen"/.test(template),
    labelSwitches: /mobileOpen\s*\?\s*'关闭菜单'\s*:\s*'打开菜单'/.test(template),
    controls: /aria-controls="([\w-]+)"/.test(template),
    menuId: /class="mobile-menu"[^>]*\bid="([\w-]+)"/.test(template)
      || /\bid="([\w-]+)"[^>]*class="mobile-menu"/.test(template),
    scrim: /class="drawer-scrim"/.test(template) && /drawer-scrim[\s\S]{0,200}@click/.test(template),
    escape: /Escape/.test(script),
    focusIn: /nextTick\([\s\S]{0,300}?\.focus\(/.test(script),
    focusBack: /hamburgerRef\.value\?\.focus|hamburgerRef[\s\S]{0,80}\.focus/.test(script),
  };
  const controlsId = (template.match(/aria-controls="([\w-]+)"/) || [])[1] || '';
  const menuId = (template.match(/\bid="([\w-]+)"[^>]*class="mobile-menu"/) || [])[1]
    || (template.match(/class="mobile-menu"[^>]*\bid="([\w-]+)"/) || [])[1]
    || '';
  checks.controlsPointsAtMenu = !!controlsId && controlsId === menuId;
  return checks;
}

const siteLayout = read('src/views/site/Layout.vue');
const homeLayout = read('src/views/home/Layout.vue');
const siteCss = stripCommentLines(siteLayout);
const homeCss = stripCommentLines(homeLayout);
const siteTpl = templateOf(siteLayout);
const homeTpl = templateOf(homeLayout);
const siteScript = scriptOf(siteLayout);
const homeScript = scriptOf(homeLayout);
const designCss = stripCommentLines(readDesignCss(web));

console.log('\n【U2.1 双站移动导航断点必须一致】');
{
  const siteBp = navBreakpoint(siteCss);
  const homeBp = navBreakpoint(homeCss);
  ok('博客 Layout 能识别出移动导航断点', siteBp !== null, String(siteBp));
  ok('主页 Layout 能识别出移动导航断点', homeBp !== null, String(homeBp));
  ok('两站使用同一个断点（同一套交互不在 40px 窗口里分裂）',
    siteBp !== null && siteBp === homeBp, `博客 ${siteBp} / 主页 ${homeBp}`);

  // 自检：判据能区分 860 与 900，且不会被 `.nav-links` 的其它规则骗到
  const fake = (n) => `@media (max-width: ${n}px) {\n  .nav-links { display: none; }\n  .hamburger { display: flex; }\n}`;
  ok('自检：能读出 900', navBreakpoint(fake(900)) === 900);
  ok('自检：能读出 860', navBreakpoint(fake(860)) === 860);
  ok('自检：断点不同会被判为不一致', navBreakpoint(fake(900)) !== navBreakpoint(fake(860)));
  ok('自检：只有 .nav-links 样式、没有 display:none 时不误判',
    navBreakpoint('@media (max-width: 900px) {\n  .nav-links { gap: 2px; }\n}') === null);
}

console.log('\n【U2.2 触控目标 ≥44px（触摸设备）】');
{
  const selectors = [
    ['.icon-btn', '导航图标按钮（搜索/主题/快捷键）'],
    ['.hamburger', '汉堡菜单'],
    ['.nav-link', '桌面导航链接（平板触屏仍可见）'],
    ['.mobile-link', '移动抽屉链接'],
    ['.brand', '品牌链接（回首页入口）'],
  ];
  for (const [sel, why] of selectors) {
    ok(`${sel} 在 (pointer: coarse) 下有 ≥44×44 热区（${why}）`,
      coarseTarget(designCss, sel),
      '全局 main.css 需要一段 @media (pointer: coarse) 统一抬高，不能只改某一个组件');
    ok(`${sel} 在 ≤900px 窄屏下也有 ≥44×44 热区（${why}）`,
      narrowTarget(designCss, sel),
      'CDP 模拟 mobile 时 pointer 仍可能是 fine，窄屏必须独立兜底');
  }

  // 自检：判据必须同时要求宽和高，且拒绝 40px
  const good = '@media (pointer: coarse) {\n  .icon-btn { min-width: 44px; min-height: 44px; }\n}';
  const tooSmall = '@media (pointer: coarse) {\n  .icon-btn { min-width: 40px; min-height: 40px; }\n}';
  const onlyHeight = '@media (pointer: coarse) {\n  .icon-btn { min-height: 44px; }\n}';
  const wrongMedia = '@media (min-width: 900px) {\n  .icon-btn { min-width: 44px; min-height: 44px; }\n}';
  ok('自检：44×44 通过', coarseTarget(good, '.icon-btn'));
  ok('自检：40×40 被判红', !coarseTarget(tooSmall, '.icon-btn'));
  ok('自检：只有高度没有宽度被判红', !coarseTarget(onlyHeight, '.icon-btn'));
  ok('自检：非 coarse 媒体查询不算', !coarseTarget(wrongMedia, '.icon-btn'));
  ok('自检：`.nav-link` 不会命中 `.nav-links`',
    !coarseTarget('@media (pointer: coarse) {\n  .nav-links { min-width: 44px; min-height: 44px; }\n}', '.nav-link'));
  const narrowGood = '@media (max-width: 900px) {\n  .icon-btn { min-width: 44px; min-height: 44px; }\n}';
  ok('自检：窄屏 44×44 能通过', narrowTarget(narrowGood, '.icon-btn'));
  ok('自检：只有 coarse 块时窄屏判据不会误判为通过',
    !narrowTarget(good, '.icon-btn'));
}

console.log('\n【U2.3 两站移动菜单的开合语义一致】');
{
  const siteC = mobileMenuContract(siteTpl, siteScript);
  const homeC = mobileMenuContract(homeTpl, homeScript);
  const labels = {
    expanded: 'aria-expanded 绑定状态',
    labelSwitches: '标签随开合切换（打开菜单 / 关闭菜单）',
    controls: 'aria-controls 指向抽屉',
    menuId: '抽屉有 id',
    controlsPointsAtMenu: 'aria-controls 与抽屉 id 相同',
    scrim: '遮罩可点击关闭',
    escape: 'ESC 可关闭',
    focusIn: '打开后焦点进入面板',
    focusBack: '关闭后焦点还给汉堡按钮',
  };
  for (const key of Object.keys(labels)) {
    ok(`博客：${labels[key]}`, siteC[key]);
    ok(`主页：${labels[key]}`, homeC[key]);
  }
  ok('两站移动菜单语义完全对齐（不是各写一套）',
    JSON.stringify(siteC) === JSON.stringify(homeC),
    `博客 ${JSON.stringify(siteC)} / 主页 ${JSON.stringify(homeC)}`);

  // 自检：缺少 aria-controls 指向必须变红
  const badTpl = '<button aria-expanded="x" aria-controls="a"></button><nav class="mobile-menu" id="b"></nav>';
  ok('自检：aria-controls 指向错误容器被判红',
    mobileMenuContract(badTpl, '').controlsPointsAtMenu === false);
  const goodTpl = '<button :aria-expanded="mobileOpen" aria-controls="m"'
    + ' :aria-label="mobileOpen ? \'关闭菜单\' : \'打开菜单\'"></button>'
    + '<div class="drawer-scrim" @click="close"></div><nav class="mobile-menu" id="m"></nav>';
  const goodScript = 'function close(){ hamburgerRef.value?.focus?.() } function open(){ nextTick(() => first.focus()) } onKeydown(e){ if (e.key === "Escape") close() }';
  ok('自检：完整语义通过', Object.values(mobileMenuContract(goodTpl, goodScript)).every(Boolean));
}

console.log('\n【U2.4 跨站导航目标双向一致】');
{
  ok('主页有博客「文章」入口', /blogUrl\('articles'\)/.test(homeTpl));
  ok('主页有博客「友链」入口', /blogUrl\('links'\)/.test(homeTpl));
  ok('主页有博客「关于」入口', /blogUrl\('about'\)/.test(homeTpl));
  ok('博客有回主页入口', /homeUrl\(''\)/.test(siteTpl) || /homeUrl\(''\)/.test(siteCss));
  ok('博客有「文章」路由', /to:\s*'\/articles'/.test(siteScript));
  ok('博客有「友链」路由', /to:\s*'\/links'/.test(siteScript));
  ok('博客有「关于」路由', /to:\s*'\/about'/.test(siteScript));

  // 自检：入口被删掉时判据会红
  ok('自检：没有 blogUrl 的模板被判为缺入口',
    !/blogUrl\('articles'\)/.test('<a href="/articles">文章</a>'));
  ok('自检：博客缺 /links 路由会被判红',
    !/to:\s*'\/links'/.test("const navItems = [{ to: '/articles' }]"));
}

console.log('\n【U2.5 横向溢出的最后一道闸】');
{
  ok('html 保留 overflow-x: clip（避免意外横向滚动）',
    /html\s*\{[\s\S]{0,1200}?overflow-x:\s*clip/.test(designCss));
  ok('博客主内容区 .site-main 允许被压缩（min-width: 0）',
    hasMinWidthZero(siteCss, '.site-main'),
    'flex item 默认 min-width:auto，长标题/表格会撑出视口');
  ok('主页主内容区 .home-main 允许被压缩（min-width: 0）',
    hasMinWidthZero(homeCss, '.home-main'));

  // 自检：有 min-width:0 与没有必须区分得开
  ok('自检：规则体里有 min-width: 0 通过', hasMinWidthZero('.x {\n  min-width: 0;\n}', '.x'));
  ok('自检：规则体里没有 min-width: 0 判红', !hasMinWidthZero('.x {\n  flex: 1;\n}', '.x'));
  ok('自检：选择器不存在判红', !hasMinWidthZero('', '.x'));
}

console.log(`\n结果：${pass} 通过 / ${failures.length} 失败`);
if (failures.length) {
  console.error('\n失败项:');
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}
