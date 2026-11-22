#!/usr/bin/env node
/**
 * 生产缓存契约采样（P5）。
 *
 * 验的是**边缘实际返回的头与命中状态**，不是本地配置文本：
 *   A. `/assets/*`：`public, max-age=31536000, immutable`；
 *   B. HTML（博客 / 主页）：`no-store`；
 *   C. `/api/*`：`no-store`；
 *   D. 每个资源预热一次后连续请求 3 次，ESA `x-site-cache-status` 的 HIT 率 ≥90%。
 *
 * 为什么需要预热：首次请求本来就可能 MISS（边缘还没缓存），把它算进 HIT 率
 * 等于用一个必然失败的首访去否定整套缓存策略。预热后仍 MISS 才是问题。
 *
 * 用法：
 *   node scripts/check-prod-cache.js --assert
 *   node scripts/check-prod-cache.js --blog https://blog.xalor.cn --home https://xalor.cn --json
 *
 * 只发 GET，不携带票据，不打印任何密钥。
 */

'use strict';

const https = require('https');
const http = require('http');
const { isImmutableAsset, isNoStore, hitRatio } = require('./lib/cacheRules');

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] && !process.argv[i + 1].startsWith('--')
    ? process.argv[i + 1]
    : fallback;
}
const BLOG = arg('blog', 'https://blog.xalor.cn').replace(/\/+$/, '');
const HOME = arg('home', 'https://xalor.cn').replace(/\/+$/, '');
const REPEATS = Math.max(1, Number(arg('repeats', '3')) || 3);
const MIN_HIT = Number(arg('min-hit', '0.9')) || 0.9;
const ASSERT = process.argv.includes('--assert');
const JSON_OUT = process.argv.includes('--json');
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 '
  + '(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function request(url, headers = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const mod = u.protocol === 'https:' ? https : http;
    const req = mod.request({
      protocol: u.protocol,
      hostname: u.hostname,
      port: u.port || (u.protocol === 'https:' ? 443 : 80),
      path: u.pathname + u.search,
      method: 'GET',
      headers: { 'User-Agent': UA, Accept: '*/*', ...headers },
    }, (res) => {
      let buf = '';
      res.on('data', (c) => { buf += c; });
      res.on('end', () => resolve({
        status: res.statusCode,
        headers: res.headers,
        body: buf,
      }));
    });
    req.setTimeout(15000, () => req.destroy(new Error('请求超时 15s')));
    req.on('error', reject);
    req.end();
  });
}

function assetsFrom(html) {
  return [...String(html || '').matchAll(/["'](\/assets\/[^"']+\.(?:js|css))["']/g)]
    .map((m) => m[1])
    .filter((p, i, arr) => arr.indexOf(p) === i);
}

async function main() {
  const out = { blog: BLOG, home: HOME, repeats: REPEATS, min_hit: MIN_HIT, checks: [], assets: [], violations: [] };
  const bad = (msg) => { out.violations.push(msg); console.log(`  ✗ ${msg}`); };
  const good = (msg) => console.log(`  ✓ ${msg}`);

  console.log(`\n生产缓存契约：blog=${BLOG}  home=${HOME}`);
  console.log('='.repeat(78));

  // ── A. HTML / API no-store ──
  for (const [name, url] of [['博客 HTML', `${BLOG}/`], ['主页 HTML', `${HOME}/`], ['API /health/ready', `${BLOG}/api/health/ready`]]) {
    const r = await request(url);
    const cc = r.headers['cache-control'] || '';
    out.checks.push({ name, status: r.status, cache_control: cc });
    console.log(`\n${name}  status=${r.status}  cache-control=${cc || '(缺失)'}`);
    if (r.status !== 200) bad(`${name}: status ${r.status}`);
    else if (!isNoStore(cc)) bad(`${name}: 缺 no-store`);
    else good(`${name}: no-store`);
  }

  // ── B. 资源清单 ──
  const blogHtml = await request(`${BLOG}/`);
  const homeHtml = await request(`${HOME}/`);
  const blogAssets = assetsFrom(blogHtml.body);
  const homeAssets = assetsFrom(homeHtml.body);
  if (!blogAssets.length) bad('博客 HTML 里找不到 /assets/* 入口');
  if (!homeAssets.length) bad('主页 HTML 里找不到 /assets/* 入口');

  const unique = [];
  for (const [site, list] of [['blog', blogAssets], ['home', homeAssets]]) {
    for (const path of list) {
      if (!unique.some((u) => u.path === path)) unique.push({ site, path });
    }
  }
  console.log(`\n资源：博客 ${blogAssets.length} 个 / 主页 ${homeAssets.length} 个（去重后 ${unique.length} 个）`);

  // ── C. 每个资源：头 + 预热 + 重复命中 ──
  console.log('\n资源缓存（预热 1 次，再连续请求 ' + REPEATS + ' 次）');
  for (const item of unique) {
    const base = item.site === 'blog' ? BLOG : HOME;
    const url = `${base}${item.path}`;
    const prime = await request(url);
    const cc = prime.headers['cache-control'] || '';
    const states = [];
    const statuses = [];
    for (let i = 0; i < REPEATS; i++) {
      const r = await request(url);
      states.push(r.headers['x-site-cache-status'] || 'UNKNOWN');
      statuses.push(r.status);
    }
    const ratio = hitRatio(states);
    out.assets.push({ site: item.site, path: item.path, status: prime.status, cache_control: cc, states, hit_ratio: ratio });
    console.log(`  ${item.site} ${item.path}`);
    console.log(`    status=${prime.status}  cache-control=${cc || '(缺失)'}  HIT ${states.filter((s) => s.toUpperCase() === 'HIT').length}/${REPEATS} (${(ratio * 100).toFixed(0)}%)  [${states.join(', ')}]`);

    if (prime.status !== 200 || statuses.some((s) => s !== 200)) bad(`${item.path}: 资源不是 200`);
    if (!isImmutableAsset(cc)) bad(`${item.path}: 不是 public/max-age=31536000/immutable`);
    if (ratio < MIN_HIT) bad(`${item.path}: ESA HIT ${(ratio * 100).toFixed(0)}% < ${(MIN_HIT * 100).toFixed(0)}%`);
  }

  const overall = hitRatio(out.assets.flatMap((a) => a.states));
  out.hit_ratio = overall;
  console.log(`\n整体 ESA HIT 率：${(overall * 100).toFixed(1)}%（门槛 ${(MIN_HIT * 100).toFixed(0)}%）`);

  console.log('='.repeat(78));
  if (out.violations.length) {
    console.log(`违例 ${out.violations.length} 条：`);
    for (const v of out.violations) console.log('  - ' + v);
  } else {
    console.log('✓ 缓存契约全部通过');
  }
  if (JSON_OUT) console.log('\n' + JSON.stringify(out));
  if (ASSERT && out.violations.length) process.exit(1);
}

main().catch((e) => {
  console.error(`\n缓存采样失败：${e && e.message}`);
  process.exit(1);
});
