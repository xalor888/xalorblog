#!/usr/bin/env node
/**
 * 生成列表缩略图（`uploads/thumbs/<rel>.webp`）
 *
 * 为什么需要：手记列表的封面只渲染 38–40px，但一直直接引用原图。
 * 实测一条手机照片 840KB，六条手记首屏就是 5MB —— 在 450ms 的边缘 RTT 上
 * 这不是「图片慢一点」，而是首屏要等好几秒。
 *
 * 策略：
 *   - 只处理 `/uploads` 下的栅格图（jpg/png/webp），最长边 160px、WebP 质量 78；
 *   - 已存在且比原图新的缩略图跳过（幂等，可重复跑）；
 *   - 任何单张失败只告警，不影响其余文件（相册里混进一张坏图不该让整批中断）；
 *   - 不删除任何东西：原图永远保留，缩略图缺失时前端 onerror 回退原图。
 *
 * 依赖：ImageMagick 的 `convert`（Ubuntu 上包名 imagemagick）。
 * 服务器是 2GB 小机，这个脚本只在上传后/手动时跑，不参与请求路径。
 *
 * 用法：
 *   node scripts/make-thumbs.js            # 增量补齐
 *   node scripts/make-thumbs.js --force    # 全量重建
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const UPLOAD_DIR = process.env.UPLOAD_DIR
  ? path.resolve(process.env.UPLOAD_DIR)
  : path.join(ROOT, 'uploads');
const THUMB_DIR = path.join(UPLOAD_DIR, 'thumbs');
const MAX_EDGE = 160;
const QUALITY = 78;
const RASTER = /\.(jpe?g|png|webp)$/i;

const force = process.argv.includes('--force');

function walk(dir, rel = '', out = []) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (e) {
    return out;
  }
  for (const ent of entries) {
    // thumbs/ 自身不参与，避免无限递归
    if (!rel && ent.name === 'thumbs') continue;
    const relPath = rel ? `${rel}/${ent.name}` : ent.name;
    if (ent.isDirectory()) {
      // 只下钻一层（与 safeCover 的白名单一致）
      if (!rel) walk(path.join(dir, ent.name), relPath, out);
      continue;
    }
    if (RASTER.test(ent.name)) out.push(relPath);
  }
  return out;
}

function main() {
  if (!fs.existsSync(UPLOAD_DIR)) {
    console.error(`上传目录不存在：${UPLOAD_DIR}`);
    process.exit(1);
  }
  fs.mkdirSync(THUMB_DIR, { recursive: true });

  const files = walk(UPLOAD_DIR);
  let made = 0;
  let skipped = 0;
  let failed = 0;
  let savedBytes = 0;

  for (const rel of files) {
    const src = path.join(UPLOAD_DIR, rel);
    const dest = path.join(THUMB_DIR, `${rel.replace(/\.[^.]+$/, '')}.webp`);
    try {
      const srcStat = fs.statSync(src);
      if (!force && fs.existsSync(dest)) {
        const destStat = fs.statSync(dest);
        if (destStat.mtimeMs >= srcStat.mtimeMs) {
          skipped++;
          continue;
        }
      }
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      execFileSync('convert', [
        src,
        '-auto-orient',
        '-strip',
        '-resize', `${MAX_EDGE}x${MAX_EDGE}>`,
        '-quality', String(QUALITY),
        dest,
      ], { stdio: 'pipe' });
      const before = srcStat.size;
      const after = fs.statSync(dest).size;
      savedBytes += Math.max(0, before - after);
      made++;
      console.log(`  ✓ ${rel}  ${(before / 1024).toFixed(0)}KB → ${(after / 1024).toFixed(1)}KB`);
    } catch (e) {
      failed++;
      console.warn(`  ! ${rel} 失败：${(e && e.message) || e}`);
    }
  }

  console.log(`\n缩略图：新增 ${made}，跳过 ${skipped}，失败 ${failed}，省下 ${(savedBytes / 1024 / 1024).toFixed(2)}MB`);
  // 有失败不返回非零：单张坏图不该让部署脚本中断；失败明细已逐条打印
}

main();
