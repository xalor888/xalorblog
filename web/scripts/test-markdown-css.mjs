/**
 * 正文样式按需注入（D6）。
 *
 * `markdown.css` 曾经被两个入口静态 import，于是博客首页与个人主页
 * （一行 Markdown 都不渲染）每次都要下载 12.1KB gz 的正文排版。
 * 改成按需注入后有两个新风险，这道门禁各守一条：
 *
 *   A. **漏注入**：某个渲染 `.markdown-body` 的视图忘了调 `ensureMarkdownStyles()`。
 *      症状是「排版全丢」—— 不是报错，只是正文变成一坨没间距的裸文本，
 *      而这类问题在本地开发时如果先打开过别的正文页（样式已注入）就完全看不到。
 *   B. **又回到入口**：有人觉得「反正每个正文页都要」，顺手在 main.js 里加回静态 import。
 *      这一条会让 D6 的收益悄悄消失，而体积门禁只报数字、不会说「你加错了地方」。
 *
 * 自检：合成源码证明「漏注入」「入口静态 import」都会变红。
 */

import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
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

/** 递归列出 .vue 文件（跳过 node_modules 与构建产物） */
function listVue(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist') continue;
    const abs = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listVue(abs));
    else if (entry.name.endsWith('.vue')) out.push(abs);
  }
  return out;
}

/** 判据：只要模板里出现 markdown-body，就必须注入 */
function missingInjection(source) {
  const renders = /class="[^"]*\bmarkdown-body\b/.test(source);
  if (!renders) return false;
  return !/ensureMarkdownStyles\(\)/.test(source);
}

/* ---------- 自检 ---------- */
console.log('\n【自检：判据能抓到真问题】');
{
  ok('反例：渲染 markdown-body 但没注入 → 判红',
    missingInjection('<div class="markdown-body" v-html="html"></div>'));
  ok('正例：渲染并注入 → 通过',
    !missingInjection("import { ensureMarkdownStyles } from '@/styles/markdown';\nensureMarkdownStyles();\n<div class=\"markdown-body\"></div>"));
  ok('正例：不渲染正文的页面不需要注入', !missingInjection('<div class="card">hi</div>'));
}

console.log('\n【A. 所有渲染正文的视图都注入了样式】');
{
  const files = listVue(SRC);
  const renders = files.filter((f) => /class="[^"]*\bmarkdown-body\b/.test(stripCommentLines(readFileSync(f, 'utf8'))));
  ok(`扫到渲染正文的视图 ≥6 个（实际 ${renders.length}）`, renders.length >= 6);
  for (const abs of renders) {
    const rel = abs.slice(SRC.length + 1);
    const src = stripCommentLines(readFileSync(abs, 'utf8'));
    ok(`${rel} 调用了 ensureMarkdownStyles()`, !missingInjection(src));
  }

  // AI 回答不走 .markdown-body，但代码块用的是 markdown.css 的 .code-block 外壳。
  // 这两个文件不渲染正文排版，却同样依赖那份样式，必须一起注入。
  for (const rel of ['components/site/AskAi.vue', 'views/admin/AiPanel.vue']) {
    const src = read(rel);
    ok(`${rel} 渲染代码块且注入了样式`, /renderMarkdown\(/.test(src) && /ensureMarkdownStyles\(\)/.test(src));
  }
}

console.log('\n【B. 入口不再静态 import markdown.css】');
{
  for (const entry of ['main.js', 'main-home.js']) {
    const src = stripCommentLines(readFileSync(resolve(SRC, entry), 'utf8'));
    ok(`${entry} 没有静态 import markdown.css`, !/import\s+['"][^'"]*markdown\.css['"]/.test(src));
  }
  const injector = read('styles/markdown.js');
  ok('注入器本身用动态 import（不会进首屏闭包）', /import\(['"]\.\/markdown\.css['"]\)/.test(injector));
  ok('注入幂等（缓存 promise）', /let injected\s*=\s*null/.test(injector) && /if \(!injected\)/.test(injector));
  ok('注入失败不永久缓存（下次可重试）', /injected\s*=\s*null;\s*\n\s*throw/.test(injector));
}

console.log(`\n结果：${pass} 通过 / ${fail} 失败`);
if (fail) {
  console.log('\n失败项：');
  failures.forEach((f) => console.log(`  - ${f}`));
  process.exit(1);
}
