import { describe, expect, it } from 'vitest';
import { normalizeSignPath } from '../../src/utils/requestSignature';
import { adminHref, getCachedAdminPath } from '../../src/utils/adminPath';
import { formatShortDate, safeHttpUrl } from '../../src/utils/format';

describe('frontend core utilities', () => {
  it('normalizes HMAC signature paths with /api prefix and strips query', () => {
    expect(normalizeSignPath('/articles?page=1', false)).toBe('/api/articles');
    expect(normalizeSignPath('notes/42?a=1', false)).toBe('/api/notes/42');
    expect(normalizeSignPath('/api/articles?x=1', true)).toBe('/api/articles');
  });

  it('builds safe admin route placeholders when uncached', () => {
    expect(getCachedAdminPath()).toBe('');
    expect(adminHref('dashboard')).toBe('/_/dashboard');
  });

  it('rejects javascript: and private/literal IP URLs', () => {
    expect(safeHttpUrl('javascript:alert(1)')).toBe('');
    expect(safeHttpUrl('http://127.0.0.1/admin')).toBe('');
    expect(safeHttpUrl('https://github.com/ccch1mneyyy/chimneys-ai-site')).toBe('https://github.com/ccch1mneyyy/chimneys-ai-site');
  });

  it('formats ISO and MySQL datetime strings stably', () => {
    expect(formatShortDate('2027-01-01 22:30:00')).toBe('2027-01-01');
    expect(formatShortDate(null)).toBe('');
  });
});
