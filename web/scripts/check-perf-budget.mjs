#!/usr/bin/env node
/**
 * 首屏 JS 性能预算与按需拆包隔离门禁（基于 Vite manifest.json）
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const manifestPath = path.join(dist, '.vite/manifest.json');

if (!fs.existsSync(manifestPath)) {
  console.error('[check-perf-budget] 未找到 dist/.vite/manifest.json，请先执行 vite build');
  process.exit(1);
}

const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const MAX_ENTRY_GZ_BYTES = 185 * 1024;
const FORBIDDEN_IN_ENTRY = ['echarts', 'CodeMirror', 'introSmoke', 'pixelField', 'oilPainter'];

function collectClosure(key, seen = new Set()) {
  const entry = manifest[key];
  if (!entry || seen.has(entry.file)) return seen;
  seen.add(entry.file);
  for (const imp of entry.imports || []) collectClosure(imp, seen);
  return seen;
}

let failed = false;
for (const entryKey of ['home.html', 'index.html']) {
  const files = [...collectClosure(entryKey)];
  let totalGz = 0;
  for (const f of files) {
    if (!f.endsWith('.js')) continue;
    const raw = fs.readFileSync(path.join(dist, f));
    totalGz += zlib.gzipSync(raw).length;
    for (const bad of FORBIDDEN_IN_ENTRY) {
      if (f.includes(bad)) {
        console.error(`  ✗ ${entryKey} 首屏静态泄漏重模块: ${f}`);
        failed = true;
      }
    }
  }
  const kb = (totalGz / 1024).toFixed(1);
  if (totalGz > MAX_ENTRY_GZ_BYTES) {
    console.error(`  ✗ ${entryKey} 首屏 JS gzip 超预算: ${kb} KB > ${MAX_ENTRY_GZ_BYTES / 1024} KB`);
    failed = true;
  } else {
    console.log(`  ✓ ${entryKey} 首屏 JS 闭包 gzip: ${kb} KB (${files.length} 个 chunk，未泄漏重模块)`);
  }
}

if (failed) process.exit(1);
console.log('[check-perf-budget] PASS');
