/**
 * CSP 与 ESA 注入的 RUM 脚本必须兼容（零依赖、零网络）。
 *
 * 线上事实：阿里云 ESA 回源时会把
 *   `<script src="https://rjsprbi.myalicdn.com/rum_common.js"></script>`
 * 插到 <head> 最前面，该脚本再向 `https://rumtc.myalicdn.com/v1/common/manage`
 * 发 POST。而站点 CSP 是 `script-src 'self'`，于是脚本被浏览器拒绝执行 ——
 * 控制台报 CSP 拦截，RUM 数据全丢，且这个错误**不会让任何门禁变红**。
 *
 * 为什么不用 nonce/hash：ESA 的注入发生在边缘、在源站响应之后，源站既拿不到
 * 也无法改写那段 HTML，因此 nonce 无从下发；脚本内容由厂商更新，hash 会漂移。
 * 唯一稳定的做法是按**域名**放行这两个具体来源（不是 `https:` 通配）。
 *
 * 本套件锁三件事：
 *   A. 两个入口 HTML 的 meta CSP 完全一致；
 *   B. 该 CSP 放行 RUM 的两个域名，且 script-src 仍无 unsafe-inline/unsafe-eval/通配；
 *   C. nginx 示例里每一条 CSP 响应头 = 入口 meta + `frame-ancestors 'none'`
 *      （只改一份就是「本地通过、线上仍拦截」）。
 */

process.env.DB_PASSWORD = process.env.DB_PASSWORD || 'unit-test-placeholder-password-32';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { cspFromHtml, parseCsp, directiveAllows } = require('../scripts/lib/deployDrift');

const ROOT = path.join(__dirname, '..', '..');
const WEB = path.join(ROOT, 'web');
const RUM_SCRIPT = 'https://rjsprbi.myalicdn.com';
const RUM_BEACON = 'https://*.myalicdn.com';
const RUM_PROBE = 'https://*.ialicdn.com';

let pass = 0, fail = 0;
const failures = [];
function ok(name, cond, detail = '') {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`); failures.push(name); }
}

const blogHtml = fs.readFileSync(path.join(WEB, 'index.html'), 'utf8');
const homeHtml = fs.readFileSync(path.join(WEB, 'home.html'), 'utf8');
const blogCsp = cspFromHtml(blogHtml);
const homeCsp = cspFromHtml(homeHtml);

console.log('=== A. 两个入口的 meta CSP 一致且可解析 ===');
{
  ok('index.html 有 meta CSP', !!blogCsp);
  ok('home.html 有 meta CSP', !!homeCsp);
  ok('两站策略完全相同（双站共用一份反代配置，分叉即漂移）',
    blogCsp === homeCsp, `blog=${blogCsp}\nhome=${homeCsp}`);
  const dirs = parseCsp(blogCsp);
  for (const d of ['default-src', 'script-src', 'connect-src', 'style-src', 'object-src', 'base-uri', 'form-action']) {
    ok(`解析出 ${d}`, Array.isArray(dirs[d]) && dirs[d].length > 0);
  }
}

console.log('\n=== B. RUM 放行是「按域名」而不是放开通配 ===');
{
  ok(`script-src 放行 ${RUM_SCRIPT}`, directiveAllows(blogCsp, 'script-src', RUM_SCRIPT));
  ok(`connect-src 放行 ${RUM_BEACON}`, directiveAllows(blogCsp, 'connect-src', RUM_BEACON));
  ok(`connect-src 放行 ${RUM_PROBE}（探测图/动态 report 主机）`,
    directiveAllows(blogCsp, 'connect-src', RUM_PROBE));
  const script = parseCsp(blogCsp)['script-src'] || [];
  ok("script-src 仍有 'self'", script.includes("'self'"));
  ok("script-src 没有 'unsafe-inline'（红线）", !script.includes("'unsafe-inline'"));
  ok("script-src 没有 'unsafe-eval'（红线）", !script.includes("'unsafe-eval'"));
  ok("script-src 没有 'unsafe-hashes'", !script.includes("'unsafe-hashes'"));
  ok("script-src 没有 https: / * 通配（放行整类来源）",
    !script.includes('https:') && !script.includes('*') && !script.includes('http:'),
    script.join(' '));
  ok('script-src 只有 self + 一个具体域名',
    script.filter((s) => s !== "'self'").length === 1,
    script.join(' '));
  ok('connect-src 没有裸 * / https: 通配',
    !(parseCsp(blogCsp)['connect-src'] || []).some((s) => s === '*' || s === 'https:'));
  // 子域通配只允许出现在厂商域名上：别的域一律不许放宽。
  const connectWildcards = (parseCsp(blogCsp)['connect-src'] || []).filter((s) => s.includes('*'));
  ok('connect-src 的子域通配只在 *.myalicdn.com / *.ialicdn.com 上',
    connectWildcards.length === 2
    && connectWildcards.every((s) => s === RUM_BEACON || s === RUM_PROBE),
    connectWildcards.join(' '));
  ok("object-src 'none' 仍在", (parseCsp(blogCsp)['object-src'] || []).includes("'none'"));
  ok("base-uri 'self' 仍在", (parseCsp(blogCsp)['base-uri'] || []).includes("'self'"));
  ok("form-action 'self' 仍在", (parseCsp(blogCsp)['form-action'] || []).includes("'self'"));
  // 说明为什么不能用 nonce：ESA 在边缘注入，源站改不了那段 HTML。这里锁住注释存在，
  // 免得后来者「顺手改成 nonce」把 RUM 再次拦掉。
  ok('入口 HTML 注释里写明了为什么不用 nonce/hash',
    /ESA/.test(blogHtml) && /nonce/.test(blogHtml));
  // 踩过的坑：注释里写出完整的外链 <script src="...rum_common.js"></script> 后，
  // ESA 的注入器会认为页面已引用而跳过注入（实测 60+ 次采样 0 次注入）。
  ok('入口 HTML 里没有完整的外链 RUM script 标签（含注释，否则 ESA 会跳过注入）',
    !/<script[^>]*src=["']https:\/\/rjsprbi\.myalicdn\.com/i.test(blogHtml)
    && !/<script[^>]*src=["']https:\/\/rjsprbi\.myalicdn\.com/i.test(homeHtml));
}

console.log('\n=== C. nginx 示例的每一条 CSP 响应头都与 meta 一致 ===');
{
  const nginx = fs.readFileSync(path.join(ROOT, 'deploy', 'nginx.conf.example'), 'utf8');
  const headers = [...nginx.matchAll(/add_header Content-Security-Policy "([^"]+)"/g)].map((m) => m[1]);
  ok(`示例里有 ${headers.length} 条 CSP（两个 server 块 × 3 处）`, headers.length === 6, `实际 ${headers.length}`);
  const want = `${blogCsp}; frame-ancestors 'none'`;
  const mismatched = headers.filter((h) => h !== want);
  ok('全部等于 meta CSP + frame-ancestors \'none\'', mismatched.length === 0,
    mismatched.length ? `第一处差异：${mismatched[0]}` : '');
  ok('示例没有残留旧的 script-src \'self\' 单来源写法',
    !/script-src 'self';/.test(nginx));
  ok('示例放行 RUM 两个域名',
    headers.every((h) => directiveAllows(h, 'script-src', RUM_SCRIPT)
      && directiveAllows(h, 'connect-src', RUM_BEACON)
      && directiveAllows(h, 'connect-src', RUM_PROBE)));
  ok('示例的 CSP 仍无 unsafe-inline/unsafe-eval 出现在 script-src',
    headers.every((h) => !(parseCsp(h)['script-src'] || []).some((s) => /unsafe-(inline|eval)/.test(s))));
}

console.log('\n=== D. 自检：判据能抓到回退写法 ===');
{
  const oldCsp = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
    + "img-src 'self' data: https:; connect-src 'self' https://v1.hitokoto.cn; "
    + "font-src 'self' data:; media-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'";
  ok('自检：旧的 script-src \'self\' 会被判为未放行 RUM',
    !directiveAllows(oldCsp, 'script-src', RUM_SCRIPT));
  ok('自检：旧的 connect-src 会被判为未放行 beacon',
    !directiveAllows(oldCsp, 'connect-src', RUM_BEACON));
  ok('自检：只写单个 rumtc 主机会漏掉动态 report 主机',
    !directiveAllows("connect-src 'self' https://rumtc.myalicdn.com", 'connect-src', RUM_BEACON));
  const loose = blogCsp.replace(RUM_SCRIPT, 'https:');
  ok('自检：改成 https: 通配会被抓出来',
    (parseCsp(loose)['script-src'] || []).includes('https:'));
  const inline = blogCsp.replace(`script-src 'self' ${RUM_SCRIPT}`, `script-src 'self' 'unsafe-inline' ${RUM_SCRIPT}`);
  ok('自检：加回 unsafe-inline 会被抓出来',
    (parseCsp(inline)['script-src'] || []).includes("'unsafe-inline'"));
  ok('自检：多行 meta 也能解析出 content',
    cspFromHtml('<meta\n  http-equiv="Content-Security-Policy"\n  content="default-src \'none\'"\n/>')
      === "default-src 'none'");
  ok('自检：没有 meta CSP 时返回空串', cspFromHtml('<meta charset="utf-8">') === '');
  assert.ok(true);
}

console.log(`\ncspRum 套件结果: ${pass} 通过, ${fail} 失败`);
if (fail) {
  console.log('\n失败项：');
  for (const f of failures) console.log('  - ' + f);
  process.exit(1);
}
