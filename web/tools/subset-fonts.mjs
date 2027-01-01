#!/usr/bin/env node
/**
 * 朱雀仿宋（SIL OFL 1.1）字符子集化工具。
 * 若本地存在 tools/raw/ZhuqueFangsong-Regular.ttf（来自 TrionesType/zhuque releases），
 * 则提取 src/ 下所有中文文案字符调用 pyftsubset/fonttools 生成 public/fonts/zhuque-fangsong.woff2；
 * 否则优雅提示并保留现有字体文件。
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rawFont = path.join(root, 'tools/raw/ZhuqueFangsong-Regular.ttf');
const outFont = path.join(root, 'public/fonts/zhuque-fangsong.woff2');

if (!fs.existsSync(rawFont)) {
  console.log('[subset-fonts] 未检测到 tools/raw/ZhuqueFangsong-Regular.ttf，保留现有 SIL OFL 字体文件。');
  process.exit(0);
}

const chars = new Set('Xalor 的个人主页博客手记文章归档标签友链留言板名片关于管理后台，。！？；：、“”‘’（）《》—…·0123456789');
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (/\.(vue|ts|js|html|css)$/.test(entry.name)) {
      const txt = fs.readFileSync(full, 'utf8');
      for (const ch of txt) {
        if (/[\u3400-\u9fff\u3000-\u303f\uff00-\uffef]/.test(ch)) chars.add(ch);
      }
    }
  }
}
walk(path.join(root, 'src'));
fs.mkdirSync(path.dirname(outFont), { recursive: true });
const unicodes = [...chars].map((c) => `U+${c.codePointAt(0).toString(16).toUpperCase()}`).join(',');
execFileSync('pyftsubset', [rawFont, `--unicodes=${unicodes}`, '--flavor=woff2', `--output-file=${outFont}`], { stdio: 'inherit' });
console.log(`[subset-fonts] 已生成 ${outFont}（${chars.size} 字）`);
