#!/usr/bin/env node
/**
 * Fastify 5 无库可跑冒烟脚本：
 * 验证 /health/live、GATE_SKIP 前缀防护、完整 PoW -> ticket -> HMAC 签名链、
 * 以及核心 auth/2fa/ai 路由的可达性（不触碰 MySQL 数据）。
 * 用法：BASE_URL=http://127.0.0.1:3000 node scripts/e2e-smoke.mjs
 */
import crypto from 'node:crypto';

const base = (process.env.BASE_URL || 'http://127.0.0.1:3000').replace(/\/+$/, '');
const UA = 'xalor-smoke-test/2.0';
const FP = crypto.createHash('sha256').update('xalor-smoke-fp').digest('hex');

function hasLeadingZeroBits(hex, bits) {
  const buf = Buffer.from(hex, 'hex');
  const full = Math.floor(bits / 8);
  for (let i = 0; i < full; i++) {
    if (buf[i] !== 0) return false;
  }
  const rem = bits % 8;
  return rem === 0 || (buf[full] >> (8 - rem)) === 0;
}

function solvePow(prefix, difficulty) {
  for (let n = 0; n < 20_000_000; n++) {
    const hex = crypto.createHash('sha256').update(`${prefix}:${n}`).digest('hex');
    if (hasLeadingZeroBits(hex, difficulty)) return n;
  }
  throw new Error(`Could not solve PoW (difficulty=${difficulty})`);
}

function signHeaders(ticket, method, apiPath) {
  const ts = String(Date.now());
  const nonce = crypto.randomBytes(12).toString('hex');
  const sig = crypto
    .createHmac('sha256', ticket)
    .update(`${method.toUpperCase()}|${apiPath}|${ts}|${nonce}`)
    .digest('hex');
  return {
    'User-Agent': UA,
    'X-Fp': FP,
    'X-Pass': ticket,
    'X-Timestamp': ts,
    'X-Nonce': nonce,
    'X-Sig': sig,
  };
}

async function expectStatus(label, url, init, expected) {
  const res = await fetch(url, init);
  const okSet = Array.isArray(expected) ? expected : [expected];
  if (!okSet.includes(res.status)) {
    const text = await res.text().catch(() => '');
    throw new Error(`${label}: expected ${okSet.join('/')}, got ${res.status} (${text.slice(0, 120)})`);
  }
  console.log(`✓ ${label} -> ${res.status}`);
  return res;
}

async function main() {
  await expectStatus('GET /health/live', `${base}/health/live`, {}, 200);
  await expectStatus('GET /.well-known/security.txt', `${base}/.well-known/security.txt`, {}, 200);
  await expectStatus(
    'unsigned GET /api/articles blocked',
    `${base}/api/articles`,
    { headers: { 'User-Agent': UA } },
    403,
  );
  await expectStatus(
    'unsigned GET /api/anti-probe rejected (unmatched 404 or gated 403)',
    `${base}/api/anti-probe`,
    { headers: { 'User-Agent': UA } },
    [403, 404],
  );

  // PoW -> Ticket
  const puzzleRes = await expectStatus(
    'GET /api/anti/puzzle',
    `${base}/api/anti/puzzle`,
    { headers: { 'User-Agent': UA, 'X-Fp': FP } },
    200,
  );
  const puzzle = (await puzzleRes.json()).data;
  const nonce = solvePow(puzzle.prefix, puzzle.difficulty);
  const ticketRes = await expectStatus(
    'POST /api/anti/ticket',
    `${base}/api/anti/ticket`,
    {
      method: 'POST',
      headers: { 'User-Agent': UA, 'X-Fp': FP, 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: puzzle.id, nonce }),
    },
    200,
  );
  const ticket = (await ticketRes.json()).data.token;

  // Signed contract probes (DB-less auth/validation paths)
  await expectStatus(
    'signed GET /api/anti/admin-path',
    `${base}/api/anti/admin-path`,
    { headers: { 'User-Agent': UA, 'X-Fp': FP, 'X-Pass': ticket } },
    200,
  );
  await expectStatus(
    'signed GET /api/auth/2fa/status (unauth)',
    `${base}/api/auth/2fa/status`,
    { headers: signHeaders(ticket, 'GET', '/api/auth/2fa/status') },
    401,
  );
  await expectStatus(
    'signed POST /api/auth/logout-all (unauth)',
    `${base}/api/auth/logout-all`,
    { method: 'POST', headers: signHeaders(ticket, 'POST', '/api/auth/logout-all') },
    401,
  );
  await expectStatus(
    'signed PUT /api/auth/password (unauth)',
    `${base}/api/auth/password`,
    {
      method: 'PUT',
      headers: { ...signHeaders(ticket, 'PUT', '/api/auth/password'), 'Content-Type': 'application/json' },
      body: JSON.stringify({ oldPassword: 'x', newPassword: 'y' }),
    },
    401,
  );
  await expectStatus(
    'signed POST /api/ai/ask empty question -> 400',
    `${base}/api/ai/ask`,
    {
      method: 'POST',
      headers: { ...signHeaders(ticket, 'POST', '/api/ai/ask'), 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: '' }),
    },
    400,
  );
}

main().catch((err) => {
  console.error('✗ smoke failed:', err.message);
  process.exit(1);
});
