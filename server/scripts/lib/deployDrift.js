/**
 * 「线上是否落后于本地 dist」的纯判据（零网络、零 DB）。
 *
 * 为什么要有它：部署一直是人工 rsync，CI 里没有 deploy job，于是「线上到底是不是
 * 最新」只能靠人肉比对 —— 而这个仓库已经发生过「PR 合并了但线上还是旧 asset」
 * （见 docs/RALPH-LOG.md 的部署缺口记录）。判据必须是**内容**而不是时间戳：
 * 文件 mtime 在 rsync -a 之后会被保留成源文件时间，看起来「很新」但内容是旧的。
 *
 * 这里只做纯函数，网络与文件读写留在 scripts/check-deploy-drift.js，
 * 这样离线测试可以直接喂字符串验证判据本身（见 test/deployScripts.test.js）。
 */

'use strict';

const crypto = require('crypto');

/** 从入口 HTML 里取 `/assets/*.js|css` 引用（去重、保序）。 */
function assetsFromHtml(html) {
  const out = [];
  for (const m of String(html || '').matchAll(/["'](\/assets\/[^"']+\.(?:js|css))["']/g)) {
    if (!out.includes(m[1])) out.push(m[1]);
  }
  return out;
}

/**
 * 取 HTML 里 `<meta http-equiv="Content-Security-Policy" content="...">` 的值。
 * 入口 HTML 里的 meta 是多行属性，所以先按标签切、再在标签内找属性。
 */
function cspFromHtml(html) {
  for (const tag of String(html || '').match(/<meta\b[^>]*>/gi) || []) {
    if (!/http-equiv\s*=\s*["']Content-Security-Policy["']/i.test(tag)) continue;
    const m = tag.match(/content\s*=\s*"([^"]*)"/i) || tag.match(/content\s*=\s*'([^']*)'/i);
    if (m) return m[1].trim();
  }
  return '';
}

/** 把 CSP 拆成 { directive: [sources] }。 */
function parseCsp(csp) {
  const out = {};
  for (const part of String(csp || '').split(';')) {
    const tokens = part.trim().split(/\s+/).filter(Boolean);
    if (!tokens.length) continue;
    out[tokens[0].toLowerCase()] = tokens.slice(1);
  }
  return out;
}

/** 某个指令里是否显式列出了该来源（不做通配符推导，故意从严）。 */
function directiveAllows(csp, directive, source) {
  const list = parseCsp(csp)[String(directive).toLowerCase()] || [];
  return list.includes(source);
}

/**
 * 两个资源清单的差异。
 * @returns {{missingInLive: string[], extraInLive: string[], same: string[]}}
 */
function assetDrift(localAssets, liveAssets) {
  const local = Array.isArray(localAssets) ? localAssets : [];
  const live = Array.isArray(liveAssets) ? liveAssets : [];
  return {
    missingInLive: local.filter((p) => !live.includes(p)),
    extraInLive: live.filter((p) => !local.includes(p)),
    same: local.filter((p) => live.includes(p)),
  };
}

/** 内容 sha256（部署漂移只看字节，不看 mtime）。 */
function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

/**
 * 判定「线上落后」：任一本地入口资源在线上缺失，或同名资源内容不同。
 * @param {{path: string, sha256: string}[]} localFiles
 * @param {{path: string, sha256: string}[]} liveFiles
 */
function contentDrift(localFiles, liveFiles) {
  const live = new Map((liveFiles || []).map((f) => [f.path, f.sha256]));
  const local = new Map((localFiles || []).map((f) => [f.path, f.sha256]));
  return {
    missing: [...local.keys()].filter((p) => !live.has(p)),
    changed: [...local.keys()].filter((p) => live.has(p) && live.get(p) !== local.get(p)),
    extra: [...live.keys()].filter((p) => !local.has(p)),
  };
}

/**
 * 线上 CSP 是否**覆盖**仓库入口的 CSP。
 *
 * 不能直接 `===`：反代还会补 `frame-ancestors 'none'`（meta CSP 里这个指令无效，
 * 所以入口 HTML 故意不写它）。判据是「仓库里写的每条指令，线上都有且来源集合相同」，
 * 线上多出的指令（frame-ancestors）不算差异 —— 但少一条、或多放行一个来源都算。
 */
function cspCovers(liveCsp, expectedCsp) {
  const live = parseCsp(liveCsp);
  const want = parseCsp(expectedCsp);
  const problems = [];
  for (const [directive, sources] of Object.entries(want)) {
    if (!live[directive]) { problems.push(`线上缺 ${directive}`); continue; }
    const got = new Set(live[directive]);
    const missing = sources.filter((s) => !got.has(s));
    const extra = live[directive].filter((s) => !sources.includes(s));
    if (missing.length) problems.push(`${directive} 少 ${missing.join(' ')}`);
    if (extra.length) problems.push(`${directive} 多 ${extra.join(' ')}`);
  }
  return { ok: problems.length === 0, problems };
}

module.exports = {
  assetsFromHtml,
  cspFromHtml,
  parseCsp,
  directiveAllows,
  assetDrift,
  contentDrift,
  cspCovers,
  sha256,
};
