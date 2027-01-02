/**
 * 异步上传文件管理（支持顶层与 /uploads/ai/ 一层子目录，修复同步 IO 与 AI 图遗漏缺陷）
 */
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { safeUploadRel } from '@xalor/shared';
import { env } from '../env.js';
import { stripExif } from './stripExif.js';

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
export const ALLOWED_EXTENSIONS = new Map<string, string>([
  ['image/jpeg', '.jpg'],
  ['image/png', '.png'],
  ['image/webp', '.webp'],
  ['image/gif', '.gif'],
  ['image/avif', '.avif'],
]);

const AVIF_BRANDS = new Set(['avif', 'avis', 'mif1', 'msf1']);

export function detectImageMime(buf: Buffer): string | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  if (buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  if (buf.length >= 6 && (buf.subarray(0, 6).toString('ascii') === 'GIF87a' || buf.subarray(0, 6).toString('ascii') === 'GIF89a')) return 'image/gif';
  if (buf.length >= 12 && buf.subarray(4, 8).toString('ascii') === 'ftyp') {
    const brand = buf.subarray(8, 12).toString('ascii').toLowerCase();
    if (AVIF_BRANDS.has(brand)) return 'image/avif';
  }
  const head = buf.subarray(0, 256).toString('utf8').trimStart();
  if (head.startsWith('<svg') || (head.startsWith('<?xml') && head.includes('<svg'))) return 'image/svg+xml';
  return null;
}

export function resolveUploadPath(relInput: string, baseDir = env.uploadDir): string | null {
  const rel = safeUploadRel(relInput);
  if (!rel) return null;
  const root = path.resolve(baseDir);
  const full = path.resolve(root, rel);
  if (!full.startsWith(root + path.sep)) return null;
  return full;
}

export async function saveUploadedImage(
  buffer: Buffer,
  opts: { subdir?: 'ai' | ''; baseDir?: string } = {},
): Promise<{ url: string; name: string; rel: string; size: number; mime: string }> {
  if (!buffer.length || buffer.length > MAX_UPLOAD_BYTES) {
    throw new Error('文件大小超过 5MB 限制或为空');
  }
  const mime = detectImageMime(buffer);
  if (mime === 'image/svg+xml') {
    throw new Error('出于安全考虑已禁止上传 SVG，请转为 PNG/WebP 后上传');
  }
  const ext = mime ? ALLOWED_EXTENSIONS.get(mime) : undefined;
  if (!mime || !ext) {
    throw new Error('仅支持常见位图格式（JPG/PNG/WebP/GIF/AVIF）');
  }
  const processed = mime === 'image/jpeg' ? stripExif(buffer) : buffer;
  const name = `${Date.now().toString(36)}-${crypto.randomBytes(6).toString('hex')}${ext}`;
  const rel = opts.subdir ? `${opts.subdir}/${name}` : name;
  const target = resolveUploadPath(rel, opts.baseDir);
  if (!target) throw new Error('目标上传路径非法');
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, processed);
  return { url: `/uploads/${rel}`, name, rel, size: processed.length, mime };
}

export interface UploadFileEntry {
  name: string;
  rel: string;
  url: string;
  size: number;
  mtime: string;
  subdir: string;
}

export async function listUploadFiles(baseDir = env.uploadDir): Promise<UploadFileEntry[]> {
  const out: UploadFileEntry[] = [];
  const dirs: Array<{ dir: string; subdir: string }> = [
    { dir: baseDir, subdir: '' },
    { dir: path.join(baseDir, 'ai'), subdir: 'ai' },
  ];
  for (const { dir, subdir } of dirs) {
    let entries: string[];
    try {
      entries = await fs.readdir(dir);
    } catch {
      continue;
    }
    for (const name of entries) {
      if (name.startsWith('.') || (subdir === '' && (name === 'ai' || name === 'thumbs'))) continue;
      const rel = subdir ? `${subdir}/${name}` : name;
      const safe = safeUploadRel(rel);
      if (!safe) continue;
      try {
        const st = await fs.stat(path.join(dir, name));
        if (!st.isFile()) continue;
        out.push({
          name,
          rel: safe,
          url: `/uploads/${safe}`,
          size: st.size,
          mtime: st.mtime.toISOString(),
          subdir,
        });
      } catch {
        continue;
      }
    }
  }
  return out.sort((a, b) => b.mtime.localeCompare(a.mtime));
}

export async function deleteUploadFile(relInput: string, baseDir = env.uploadDir): Promise<boolean> {
  const target = resolveUploadPath(relInput, baseDir);
  if (!target) return false;
  try {
    await fs.unlink(target);
    return true;
  } catch {
    return false;
  }
}
