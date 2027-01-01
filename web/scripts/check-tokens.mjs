#!/usr/bin/env node
/**
 * 令牌完整性与 WCAG AA 对比度门禁（对齐 v2 丝白画廊 / 午夜海曜石体系）
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tokensCss = fs.readFileSync(path.join(root, 'src/styles/tokens.css'), 'utf8');

function parseBlock(css, selectorRe) {
  const m = css.match(selectorRe);
  if (!m) return {};
  const map = {};
  for (const line of m[1].split('\n')) {
    const kv = line.match(/^\s*(--[a-z0-9-]+)\s*:\s*([^;]+);/i);
    if (kv) map[kv[1]] = kv[2].trim();
  }
  return map;
}

function hexToRgb(hex) {
  const h = hex.replace('#', '');
  if (h.length !== 6) return null;
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function relLum([r, g, b]) {
  const f = (c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

function contrast(a, b) {
  const la = relLum(hexToRgb(a));
  const lb = relLum(hexToRgb(b));
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

const light = parseBlock(tokensCss, /:root\s*\{([\s\S]*?)\n\}/);
const dark = parseBlock(tokensCss, /\[data-theme='dark'\]\s*\{([\s\S]*?)\n\}/);

const required = ['--paper', '--paper-raised', '--paper-wash', '--ink', '--ink-soft', '--ink-muted', '--rule', '--rule-strong', '--seal'];
const failures = [];

for (const k of required) {
  if (!light[k]) failures.push(`light 缺少令牌 ${k}`);
  if (!dark[k]) failures.push(`dark 缺少令牌 ${k}`);
}

const pairs = [
  ['light --ink vs --paper', light['--ink'], light['--paper'], 7],
  ['light --ink-soft vs --paper', light['--ink-soft'], light['--paper'], 4.5],
  ['light --ink-muted vs --paper', light['--ink-muted'], light['--paper'], 4.5],
  ['light --seal vs --paper', light['--seal'], light['--paper'], 4.5],
  ['light --seal-ink vs --seal', light['--seal-ink'], light['--seal'], 4.5],
  ['dark --ink vs --paper', dark['--ink'], dark['--paper'], 7],
  ['dark --ink-soft vs --paper', dark['--ink-soft'], dark['--paper'], 4.5],
  ['dark --ink-muted vs --paper', dark['--ink-muted'], dark['--paper'], 4.5],
  ['dark --seal vs --paper', dark['--seal'], dark['--paper'], 4.5],
  ['dark --seal-ink vs --seal', dark['--seal-ink'], dark['--seal'], 4.5],
];

for (const [label, fg, bg, min] of pairs) {
  if (!fg || !bg || !fg.startsWith('#') || !bg.startsWith('#')) {
    failures.push(`${label}: 非法色值`);
    continue;
  }
  const ratio = contrast(fg, bg);
  if (ratio < min) failures.push(`${label}: 对比度 ${ratio.toFixed(2)}:1 < ${min}:1`);
  else console.log(`  ✓ ${label} = ${ratio.toFixed(2)}:1`);
}

// 检查源码无旧变量/Element Plus 残留
function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(vue|ts|css)$/.test(e.name)) out.push(p);
  }
  return out;
}
for (const file of walk(path.join(root, 'src'))) {
  const txt = fs.readFileSync(file, 'utf8');
  if (/element-plus|ElMessage|ElDialog|var\(--accent\)|var\(--bg-dark\)|--el-/.test(txt)) {
    failures.push(`发现旧依赖/令牌残留: ${path.relative(root, file)}`);
  }
}

if (failures.length) {
  console.error('\n[check-tokens] FAIL:\n - ' + failures.join('\n - '));
  process.exit(1);
}
console.log('\n[check-tokens] PASS（令牌完整、对比度达标、零旧依赖残留）');
