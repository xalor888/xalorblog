#!/usr/bin/env node
/**
 * 生产只读热路径采样（P4 的延迟半边）。
 *
 * 为什么要专门一个脚本：`bench-read-paths.js` 直接调 handler，绕过了 HTTP、票据、
 * 签名、限流与反向代理 —— 它测的是「SQL 花了多久」，不是「读者等了多少」。
 * 验收要求的是后者：**对生产只读接口采样 30 次，p95 ≤120ms**。
 *
 * 做法：
 *   1. 走完整信任链：PoW → 票据 → 每个 GET 单独签名（与浏览器同一套 X-Pass/X-Sig）；
 *   2. 每条路径先预热 3 次（丢弃），再连续采样 N 次（默认 30）；
 *   3. 请求之间保持 1 秒间隔，避免撞上 `readLimiter`（40 次 / 30 秒）后把 429
 *      当成「接口慢」——限流是安全边界，不能为了测速去绕过它；
 *   4. 只统计 **2xx** 且响应完整结束的样本；任何非 2xx / 网络错误都直接判失败。
 *
 * 默认从服务器本机打 `http://127.0.0.1:3000`（排除公网与 ESA 网络抖动，测应用本身）；
 * 也可以用 `--base https://blog.xalor.cn` 从外部量端到端（结果里会标 network=edge）。
 *
 * 用法：
 *   cd server && node scripts/bench-read-prod.js --assert
 *   cd server && node scripts/bench-read-prod.js --base https://blog.xalor.cn --assert
 *   cd server && node scripts/bench-read-prod.js --samples 30 --budget 120 --json
 *
 * ⚠ 只发 GET；不写库、不打印票据或任何密钥。
 */

'use strict';

const http = require('http');
const https = require('https');
const crypto = require('crypto');

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] && !process.argv[i + 1].startsWith('--')
    ? process.argv[i + 1]
    : fallback;
}
function flag(name) {
  return process.argv.includes(`--${name}`);
}

const BASE = arg('base', 'http://127.0.0.1:3000').replace(/\/+$/, '');
const HOST_HEADER = arg('host', '');
const ORIGIN = arg('origin', 'https://blog.xalor.cn');
const API_PREFIX = arg('api-prefix', '/api');
const SAMPLES = Math.max(1, Number(arg('samples', '30')) || 30);
const BUDGET_MS = Number(arg('budget', '120')) || 120;
const PACE_MS = Math.max(0, Number(arg('pace-ms', '1000')) || 1000);
const WARMUPS = Math.max(0, Number(arg('warmups', '3')) || 3);
const ASSERT = flag('assert');
const JSON_OUT = flag('json');

const FP = 'b'.repeat(64);
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 '
  + '(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const sha256hex = (s) => crypto.createHash('sha256').update(s).digest('hex');

/** 与 middleware/gate.js 的 digestHasLeadingZeros 逐字一致（别凭理解重写）。 */
function digestHasLeadingZeros(hexDigest, bits) {
  const bytes = Buffer.from(hexDigest, 'hex');
  if (bytes.length < 32) return false;
  const full = Math.floor(bits / 8);
  for (let i = 0; i < full; i++) if (bytes[i] !== 0) return false;
  const remain = bits % 8;
  if (remain > 0 && (bytes[full] >> (8 - remain)) !== 0) return false;
  return true;
}

function solvePow(prefix, diff, maxAttempts = 8_000_000) {
  const started = Date.now();
  for (let i = 0; i < maxAttempts; i++) {
    const s = i.toString(36);
    if (digestHasLeadingZeros(sha256hex(`${prefix}:${s}`), diff)) {
      return { solution: s, ms: Date.now() - started, attempts: i + 1 };
    }
  }
  return { solution: null, ms: Date.now() - started, attempts: maxAttempts };
}

function request(method, path, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(path, BASE);
    const isHttps = url.protocol === 'https:';
    const mod = isHttps ? https : http;
    const payload = body ? JSON.stringify(body) : null;
    const opts = {
      protocol: url.protocol,
      hostname: url.hostname,
      port: url.port || (isHttps ? 443 : 80),
      path: url.pathname + url.search,
      method,
      headers: {
        Host: HOST_HEADER || url.host,
        'Content-Type': 'application/json',
        'X-Fp': FP,
        'User-Agent': UA,
        Origin: ORIGIN,
        Referer: `${ORIGIN}/`,
        ...(payload ? { 'Content-Length': Buffer.byteLength(payload) } : {}),
        ...headers,
      },
    };
    const t0 = process.hrtime.bigint();
    const req = mod.request(opts, (res) => {
      let buf = '';
      res.on('data', (c) => { buf += c; });
      res.on('end', () => {
        const ms = Number(process.hrtime.bigint() - t0) / 1e6;
        let parsed = null;
        try { parsed = JSON.parse(buf); } catch (e) { /* HTML/空响应 */ }
        resolve({
          status: res.statusCode,
          ms,
          bytes: Buffer.byteLength(buf),
          headers: res.headers,
          body: parsed,
        });
      });
    });
    req.setTimeout(15000, () => req.destroy(new Error('请求超时 15s')));
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function percentile(sorted, p) {
  if (!sorted.length) return NaN;
  const rank = Math.ceil((p / 100) * sorted.length);
  return sorted[Math.min(sorted.length - 1, Math.max(0, rank - 1))];
}

function stats(ms) {
  const s = [...ms].sort((a, b) => a - b);
  return {
    n: s.length,
    min: s[0],
    p50: percentile(s, 50),
    p95: percentile(s, 95),
    p99: percentile(s, 99),
    max: s[s.length - 1],
    mean: s.reduce((a, b) => a + b, 0) / s.length,
  };
}

const fmt = (n, d = 1) => (Number.isFinite(n) ? n.toFixed(d) : '-');

async function main() {
  const out = {
    base: BASE,
    network: BASE.includes('127.0.0.1') || BASE.includes('localhost') ? 'loopback' : 'edge',
    samples_per_endpoint: SAMPLES,
    budget_ms: BUDGET_MS,
    endpoints: [],
    pow_ms: null,
    violations: [],
  };
  const failures = [];

  console.log(`\n生产只读热路径采样：${BASE}  (${out.network})`);
  console.log(`每条 ${WARMUPS} 次预热 + ${SAMPLES} 次采样，采样间隔 ${PACE_MS}ms，预算 p95 ≤ ${BUDGET_MS}ms`);
  console.log('='.repeat(78));

  // ── 1. PoW → 票据 ──
  const pz = await request('GET', `${API_PREFIX}/anti/puzzle`);
  if (pz.status !== 200 || !pz.body || !pz.body.data || !pz.body.data.prefix) {
    throw new Error(`取 PoW 挑战失败：status=${pz.status} message=${pz.body && pz.body.message}`);
  }
  const puzzle = pz.body.data;
  const solved = solvePow(puzzle.prefix, puzzle.difficulty);
  out.pow_ms = solved.ms;
  if (!solved.solution) throw new Error(`PoW 求解失败（${solved.attempts} 次尝试）`);
  const tk = await request('POST', `${API_PREFIX}/anti/ticket`, {
    id: puzzle.id,
    solution: solved.solution,
  });
  const token = tk.body && tk.body.data && tk.body.data.token;
  if (tk.status !== 200 || !token) throw new Error(`换票失败：status=${tk.status} message=${tk.body && tk.body.message}`);
  console.log(`PoW：${puzzle.difficulty} bit / ${solved.attempts} 次尝试 / ${fmt(solved.ms, 0)}ms（票据已获取，不打印）`);

  // ── 2. 签名 ──
  // 与 src/middleware/gate.js 的 verifySig 同形：method|path|ts|sha256(body)|jti|nonce
  const jti = token.split('.')[1];
  let seq = 0;
  const sign = (method, fullPath) => {
    const ts = Date.now();
    const nonce = `bench${++seq}${Math.random().toString(36).slice(2, 10)}`;
    const relPath = decodeURIComponent(fullPath.replace(new RegExp(`^${API_PREFIX}`), '').split('?')[0]);
    const data = [method.toUpperCase(), relPath, ts, sha256hex(JSON.stringify({})), jti, nonce].join('|');
    const sig = crypto.createHmac('sha256', String(token)).update(data).digest('hex');
    return { 'X-Pass': token, 'X-Timestamp': String(ts), 'X-Nonce': nonce, 'X-Sig': sig };
  };

  const endpoints = [
    { name: 'GET /api/articles/archive', path: `${API_PREFIX}/articles/archive`, ticket: true },
    { name: 'GET /api/notes (page=1)', path: `${API_PREFIX}/notes?page=1&pageSize=10`, ticket: true },
    { name: 'GET /api/home/summary', path: `${API_PREFIX}/home/summary`, ticket: false },
  ];

  for (const ep of endpoints) {
    const measured = [];
    const warm = [];
    let lastStatus = null;
    let lastBytes = null;
    for (let i = 0; i < WARMUPS + SAMPLES; i++) {
      const headers = ep.ticket ? sign('GET', ep.path) : {};
      const t0 = Date.now();
      let r;
      try {
        r = await request('GET', ep.path, null, headers);
      } catch (e) {
        failures.push(`${ep.name}: 网络错误 ${e.message}`);
        break;
      }
      lastStatus = r.status;
      lastBytes = r.bytes;
      if (r.status !== 200) {
        failures.push(`${ep.name}: 第 ${i + 1} 次返回 ${r.status}（${(r.body && r.body.message) || '无消息'}）`);
        break;
      }
      (i < WARMUPS ? warm : measured).push(r.ms);
      const elapsed = Date.now() - t0;
      const wait = PACE_MS - elapsed;
      if (wait > 0) await new Promise((res) => setTimeout(res, wait));
    }

    if (measured.length) {
      const st = stats(measured);
      out.endpoints.push({ name: ep.name, status: lastStatus, bytes: lastBytes, ...st });
      console.log(`\n${ep.name}`);
      console.log(`  n=${st.n}  p50=${fmt(st.p50)}ms  p95=${fmt(st.p95)}ms  p99=${fmt(st.p99)}ms`
        + `  min=${fmt(st.min)}ms  max=${fmt(st.max)}ms  mean=${fmt(st.mean)}ms  bytes=${lastBytes}`);
      if (st.p95 > BUDGET_MS) {
        out.violations.push(`${ep.name}: p95 ${fmt(st.p95)}ms > 预算 ${BUDGET_MS}ms`);
      }
    }
  }

  console.log('\n' + '-'.repeat(78));
  if (failures.length) {
    console.log(`失败 ${failures.length} 条：`);
    for (const f of failures) console.log('  ✗ ' + f);
  }
  if (out.violations.length) {
    console.log(`超预算 ${out.violations.length} 条：`);
    for (const v of out.violations) console.log('  ✗ ' + v);
  }
  if (!failures.length && !out.violations.length) console.log('✓ 全部路径 200，p95 均在预算内');

  if (JSON_OUT) console.log('\n' + JSON.stringify(out));
  if (ASSERT && (failures.length || out.violations.length)) process.exit(1);
}

main().catch((e) => {
  console.error(`\n采样失败：${e && e.message}`);
  process.exit(1);
});
