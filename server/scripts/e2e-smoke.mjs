#!/usr/bin/env node
/**
 * Fastify 5 最小冒烟脚本：验证 /health/live 与未签名 403 拦截。
 * 用法：BASE_URL=http://127.0.0.1:3000 node scripts/e2e-smoke.mjs
 */
const base = (process.env.BASE_URL || 'http://127.0.0.1:3000').replace(/\/+$/, '');

async function main() {
  const live = await fetch(`${base}/health/live`);
  if (!live.ok) throw new Error(`/health/live returned ${live.status}`);
  console.log('✓ /health/live OK');

  const blocked = await fetch(`${base}/api/articles`, { headers: { 'User-Agent': 'smoke-test/1.0' } });
  if (blocked.status !== 403) throw new Error(`Expected 403 on unsigned /api/articles, got ${blocked.status}`);
  console.log('✓ unsigned /api/articles blocked with 403');
}

main().catch((err) => {
  console.error('✗ smoke failed:', err.message);
  process.exit(1);
});
