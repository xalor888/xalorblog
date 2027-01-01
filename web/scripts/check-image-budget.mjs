#!/usr/bin/env node
/**
 * 构建产物图片体积与格式门禁（dist/）
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const assets = path.join(dist, 'assets');
const MAX_RASTER_BYTES = 200 * 1024;
const failures = [];

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

let heroFound = false;
for (const file of walk(dist)) {
  const ext = path.extname(file).toLowerCase();
  if (!['.png', '.jpg', '.jpeg', '.webp', '.avif', '.gif'].includes(ext)) continue;
  const size = fs.statSync(file).size;
  const rel = path.relative(dist, file);
  if (rel.includes('hero') && ext === '.webp') heroFound = true;
  if (size > MAX_RASTER_BYTES) failures.push(`${rel} 超过 200 KB (${(size / 1024).toFixed(1)} KB)`);
  if (file.startsWith(assets) && !['.webp', '.avif'].includes(ext)) {
    failures.push(`${rel} 打包图片非 WebP/AVIF`);
  }
}

if (!heroFound) failures.push('dist/assets 中未找到 hero*.webp 首屏主视觉');

if (failures.length) {
  console.error('[check-image-budget] FAIL:\n - ' + failures.join('\n - '));
  process.exit(1);
}
console.log('[check-image-budget] PASS（零超 200KB 图片，打包资源均为 WebP/AVIF，hero 完整）');
