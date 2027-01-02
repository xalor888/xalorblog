#!/usr/bin/env node
/**
 * 「线上是否落后于本地 dist」检查（只读，不改线上任何东西）。
 *
 * 背景：部署一直是人工 rsync + restart，CI 里没有 deploy job。于是「线上到底是不是
 * 最新」只能靠人肉比对，而这个仓库真的发生过「代码合了、线上还是旧 asset」。
 * 所以把这个比对做成可重复执行的命令：本地构建 → 跑一遍 → 有差异就退出码 1。
 *
 * 判据（全部是内容，不是时间）：
 *   A. 入口资源清单：本地 index.html/home.html 里的 /assets/* 必须全部出现在线上 HTML；
 *   B. 资源字节：同名资源逐个取回，sha256 必须与本地 dist 一致；
 *   C. CSP 一致性：线上响应头里的 CSP 必须与仓库入口 HTML 的 meta CSP 逐条相等
 *      （反代和 meta 是两份配置，只改一份就会出现「本地通过、线上仍拦截」）。
 *
 * 用法：
 *   node scripts/check-deploy-drift.js                 # 报告
 *   node scripts/check-deploy-drift.js --assert        # 有差异则 exit 1（部署后用）
 *   node scripts/check-deploy-drift.js --local ../web/dist --blog https://blog.xalor.cn --home https://xalor.cn
 *
 * 只发 GET，不带票据，不打印任何密钥。
 */

import fs from 'node:fs';
import path from 'node:path';
import https from 'node:https';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import {
  assetsFromHtml, cspFromHtml, assetDrift, contentDrift, cspCovers, sha256,
} from './lib/deployDrift.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] && !process.argv[i + 1].startsWith('--')
    ? process.argv[i + 1]
    : fallback;
}

const LOCAL = path.resolve(arg('local', path.join(__dirname, '..', '..', 'web', 'dist')));
const BLOG = arg('blog', 'https://blog.xalor.cn').replace(/\/+$/, '');
const HOME = arg('home', 'https://xalor.cn').replace(/\/+$/, '');
const ASSERT = process.argv.includes('--assert');
const JSON_OUT = process.argv.includes('--json');

// ESA 只对「像浏览器」的请求做 RUM 注入；用 UA 固定成浏览器，保证与真实访客一致。
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 '
  + '(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function request(url) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const mod = u.protocol === 'https:' ? https : http;
    const req = mod.request({
      protocol: u.protocol,
      hostname: u.hostname,
      port: u.port || (u.protocol === 'https:' ? 443 : 80),
      path: u.pathname + u.search,
      method: 'GET',
      headers: { 'User-Agent': UA, Accept: '*/*', 'Accept-Language': 'zh-CN,zh;q=0.9' },
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({
        status: res.statusCode,
        headers: res.headers,
        body: Buffer.concat(chunks),
      }));
    });
    req.setTimeout(20000, () => req.destroy(new Error('请求超时 20s')));
    req.on('error', reject);
    req.end();
  });
}

function localFile(rel) {
  return path.join(LOCAL, rel.replace(/^\//, ''));
}

async function main() {
  const out = { local: LOCAL, blog: BLOG, home: HOME, sites: [], violations: [] };
  const bad = (msg) => { out.violations.push(msg); console.log(`  ✗ ${msg}`); };
  const good = (msg) => console.log(`  ✓ ${msg}`);

  console.log(`\n线上是否落后：local=${LOCAL}`);
  console.log('='.repeat(78));

  for (const [site, base, entry] of [
    ['blog', BLOG, 'index.html'],
    ['home', HOME, 'home.html'],
  ]) {
    const entryPath = path.join(LOCAL, entry);
    if (!fs.existsSync(entryPath)) {
      bad(`${entry}: 本地 ${entryPath} 不存在（先 npm --prefix web run build）`);
      continue;
    }
    const localHtml = fs.readFileSync(entryPath, 'utf8');
    const localAssets = assetsFromHtml(localHtml);
    const localCsp = cspFromHtml(localHtml);

    const res = await request(`${base}/`);
    const liveHtml = res.body.toString('utf8');
    const liveAssets = assetsFromHtml(liveHtml);
    const liveCsp = String(res.headers['content-security-policy'] || '').trim();
    // 先剥 HTML 注释：仓库注释里会提到 rum_common.js，直接 grep 会误判成「已注入」。
    const liveNoComments = liveHtml.replace(/<!--[\s\S]*?-->/g, '');
    const rum = /<script[^>]*src="https:\/\/rjsprbi\.myalicdn\.com\/rum_common\.js"/.test(liveNoComments);

    console.log(`\n[${site}] ${base}  status=${res.status}  ESA-RUM 注入=${rum ? '有' : '无'}`);
    console.log(`  本地资源 ${localAssets.length} 个 / 线上资源 ${liveAssets.length} 个`);

    const drift = assetDrift(localAssets, liveAssets);
    if (drift.missingInLive.length) bad(`${site}: 线上缺少 ${drift.missingInLive.join(', ')}`);
    else good(`${site}: 入口资源清单一致`);
    if (drift.extraInLive.length) console.log(`    （线上多出：${drift.extraInLive.join(', ')}，旧版本残留，非阻断）`);

    const files = [];
    for (const p of drift.same) {
      const live = await request(`${base}${p}`);
      files.push({
        path: p,
        local: sha256(fs.readFileSync(localFile(p))),
        live: live.status === 200 ? sha256(live.body) : `HTTP ${live.status}`,
      });
    }
    const content = contentDrift(
      files.map((f) => ({ path: f.path, sha256: f.local })),
      files.filter((f) => !String(f.live).startsWith('HTTP ')).map((f) => ({ path: f.path, sha256: f.live }))
    );
    for (const f of files) {
      const state = content.missing.includes(f.path) ? '线上取不到'
        : content.changed.includes(f.path) ? '内容不同' : '一致';
      console.log(`    ${state === '一致' ? '✓' : '✗'} ${f.path}  ${state}`);
    }
    if (content.missing.length) bad(`${site}: 线上资源取不到：${content.missing.join(', ')}`);
    if (content.changed.length) bad(`${site}: 同名资源内容不同：${content.changed.join(', ')}`);

    const csp = liveCsp ? cspCovers(liveCsp, localCsp) : { ok: false, problems: ['没有响应头'] };
    if (!csp.ok) {
      bad(`${site}: 线上 CSP 与仓库入口 HTML 不一致`);
      for (const p of csp.problems) console.log(`    ${p}`);
      console.log(`    线上: ${liveCsp || '(缺失)'}`);
      console.log(`    仓库: ${localCsp}`);
    } else good(`${site}: 线上 CSP 覆盖仓库策略（含 ESA RUM 两个域名）`);

    out.sites.push({
      site, status: res.status, rum, localAssets, liveAssets,
      drift, files: files.map((f) => ({ path: f.path, local: f.local, live: f.live })),
      csp_match: csp.ok, csp_problems: csp.problems, live_csp: liveCsp,
    });
  }

  console.log('\n' + '='.repeat(78));
  if (out.violations.length) {
    console.log(`线上落后 ${out.violations.length} 项：`);
    for (const v of out.violations) console.log('  - ' + v);
    console.log('结论：需要部署（CI 的 deploy job 或 deploy/README.md §7 的人工步骤）。');
  } else {
    console.log('✓ 线上与本地 dist 一致（资源清单、字节、CSP 三项全等）');
  }
  if (JSON_OUT) console.log('\n' + JSON.stringify(out, null, 2));
  if (ASSERT && out.violations.length) process.exit(1);
}

main().catch((e) => {
  console.error(`\n漂移检查失败：${e && e.message}`);
  process.exit(1);
});
