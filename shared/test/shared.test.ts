import { describe, expect, it } from 'vitest';
import {
  articleReadingMinutes,
  countWords,
  formatDate,
  formatNumber,
  normalizeApiPrefix,
  safeCover,
  safeEmail,
  safeUploadRel,
  safeUrl,
  sliceSafe,
  slugify,
} from '../src/index.js';

describe('readingStats', () => {
  it('counts Chinese and English words consistently', () => {
    const s = countWords('# 标题\n\n你好世界 hello world `code()` ```js\nconst a = 1;\n```');
    expect(s.cn).toBe(6);
    expect(s.en).toBe(2);
    expect(s.total).toBe(8);
    expect(s.readingMinutes).toBe(1);
  });

  it('prefers explicit reading_minutes / word_count', () => {
    expect(articleReadingMinutes({ reading_minutes: 4.2 })).toBe(5);
    expect(articleReadingMinutes({ word_count: 700 })).toBe(2);
    expect(articleReadingMinutes({ summary: '简短摘要' })).toBe(1);
  });
});

describe('url & upload guards', () => {
  it('rejects IP literals, credentials, non-http schemes, and local hosts', () => {
    expect(safeUrl('javascript:alert(1)')).toBe('');
    expect(safeUrl('https://user:pass@example.com')).toBe('');
    expect(safeUrl('http://127.0.0.1:3000')).toBe('');
    expect(safeUrl('http://8.8.8.8/')).toBe('');
    expect(safeUrl('http://[::1]/')).toBe('');
    expect(safeUrl('https://foo.local/a')).toBe('');
    expect(safeUrl('https://example.com/path?a=1')).toBe('https://example.com/path?a=1');
  });

  it('allows single-segment and ai/ two-segment uploads only', () => {
    expect(safeUploadRel('abc-123.webp')).toBe('abc-123.webp');
    expect(safeUploadRel('ai/img_1.png')).toBe('ai/img_1.png');
    expect(safeUploadRel('../secret')).toBe('');
    expect(safeUploadRel('..')).toBe('');
    expect(safeUploadRel('a/b/c.png')).toBe('');
    expect(safeCover('/uploads/ai/abc.webp')).toBe('/uploads/ai/abc.webp');
    expect(safeCover('/logo-256.webp')).toBe('/logo-256.webp');
  });

  it('slices without splitting surrogate pairs', () => {
    const str = 'a😀b';
    expect(sliceSafe(str, 2)).toBe('a');
    expect(sliceSafe(str, 3)).toBe('a😀');
  });

  it('normalizes api prefix and validates email', () => {
    expect(normalizeApiPrefix('/api-v2/')).toBe('/api-v2');
    expect(normalizeApiPrefix('//evil.com')).toBe('/api');
    expect(safeEmail('hi@example.com')).toBe('hi@example.com');
    expect(safeEmail('bad')).toBe('');
  });
});

describe('format helpers', () => {
  it('formats dates, numbers, and slugs', () => {
    expect(formatDate('2026-11-29 10:20:00')).toBe('2026-11-29');
    expect(formatNumber(1234567)).toBe('1,234,567');
    expect(slugify('Hello World 测试!')).toBe('hello-world-测试');
  });
});
