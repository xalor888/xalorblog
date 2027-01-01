import { safeCover } from '@xalor/shared';
import { localDateTimeStr } from './datetime.js';
import { plainText } from './sanitize.js';

export const MAX_NOTE_IMAGES = 9;
export const EXCERPT_LEN = 200;

export function thumbUrl(url: string): string {
  if (typeof url !== 'string' || !url.startsWith('/uploads/')) return url;
  const rel = url.slice('/uploads/'.length);
  if (!rel || rel.startsWith('thumbs/')) return url;
  const dot = rel.lastIndexOf('.');
  const base = dot > 0 ? rel.slice(0, dot) : rel;
  return `/uploads/thumbs/${base}.webp`;
}

export function parseImages(raw: unknown): string[] {
  let list: unknown[] = [];
  if (Array.isArray(raw)) {
    list = raw;
  } else if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      list = Array.isArray(parsed) ? parsed : [];
    } catch {
      list = [];
    }
  }
  return list.filter((u): u is string => typeof u === 'string' && u.length > 0).slice(0, MAX_NOTE_IMAGES);
}

export function serializeImages(input: unknown): string {
  const list = Array.isArray(input) ? input : [];
  const cleaned: string[] = [];
  for (const item of list) {
    if (cleaned.length >= MAX_NOTE_IMAGES) break;
    const safe = safeCover(String(item ?? ''));
    if (safe) cleaned.push(safe);
  }
  return JSON.stringify(cleaned);
}

export function buildExcerpt(content: unknown, len = EXCERPT_LEN): string {
  return plainText(content).slice(0, len);
}

export interface NoteRow {
  id: number;
  content?: string | null;
  images?: string | string[] | null;
  excerpt?: string | null;
  mood?: string | null;
  location?: string | null;
  likes?: number | null;
  is_pinned?: boolean | number | null;
  status?: 'draft' | 'published' | null;
  published_at?: string | Date | null;
  created_at?: string | Date | null;
  updated_at?: string | Date | null;
}

function fmtTs(v?: string | Date | null): string | null {
  if (!v) return null;
  return v instanceof Date ? localDateTimeStr(v) : v;
}

export function noteSummary(row: NoteRow, includeStatus = false) {
  const images = parseImages(row.images);
  const cover = images[0] || '';
  const summary = {
    id: row.id,
    excerpt: row.excerpt || buildExcerpt(row.content),
    cover,
    cover_thumb: thumbUrl(cover),
    image_count: images.length,
    mood: row.mood || '',
    location: row.location || '',
    likes: Number(row.likes || 0),
    is_pinned: Boolean(row.is_pinned),
    published_at: fmtTs(row.published_at) || fmtTs(row.created_at) || null,
    created_at: fmtTs(row.created_at) || null,
    updated_at: fmtTs(row.updated_at) || null,
  };
  return includeStatus ? { ...summary, status: row.status || 'draft' } : summary;
}
