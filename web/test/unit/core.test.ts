import { describe, expect, it } from 'vitest';
import { normalizeSignPath } from '../../src/utils/requestSignature';
import { adminHref, getCachedAdminPath } from '../../src/utils/adminPath';
import { cleanSummary, formatRejectedSettings, formatShortDate, isCanceledError, safeHttpUrl, splitBrandName } from '../../src/utils/format';
import { askConfirm, confirmState, settleConfirm } from '../../src/utils/confirm';
import { readingFontSize, readingWidth } from '../../src/utils/readingPrefs';
import { normalizeHomeSummary } from '../../src/api/homePublic';
import { normalizeSiteStats } from '../../src/stores/site';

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

  it('formats ISO, MySQL, and JS Date.toString() strings stably', () => {
    expect(formatShortDate('2027-01-01 22:30:00')).toBe('2027-01-01');
    expect(formatShortDate('Sun Nov 29 2026 00:00:00 GMT+0800 (China Standard Time)')).toBe('2026-11-29');
    expect(formatShortDate(null)).toBe('');
  });

  it('cleans truncated article summaries without hanging characters', () => {
    expect(cleanSummary('大家好。 申请方式：留下站点名 就')).toBe('大家好。 申请方式：留下站点名…');
    expect(cleanSummary('完整一句话。')).toBe('完整一句话。');
    expect(cleanSummary('')).toBe('');
  });

  it('splits brand names into script prefix and CJK suffix', () => {
    expect(splitBrandName('Xalor的小站')).toEqual({ script: 'Xalor', rest: '的小站' });
    expect(splitBrandName('Xalor')).toEqual({ script: 'Xalor', rest: '' });
    expect(splitBrandName('小站笔记')).toEqual({ script: '', rest: '小站笔记' });
    expect(splitBrandName('xalor-2.0 博客')).toEqual({ script: 'xalor-2.0', rest: ' 博客' });
    expect(splitBrandName('')).toEqual({ script: '', rest: '' });
  });

  it('formats rejected settings for both object and string entries', () => {
    expect(formatRejectedSettings([{ key: 'avatar', reason: '图片路径不合法' }, 'legacy_key'])).toBe(
      'avatar（图片路径不合法）、legacy_key',
    );
    expect(formatRejectedSettings([])).toBe('');
    expect(formatRejectedSettings(undefined)).toBe('');
  });

  it('detects canceled API errors accurately', () => {
    expect(isCanceledError({ canceled: true })).toBe(true);
    expect(isCanceledError(new Error('boom'))).toBe(false);
    expect(isCanceledError(null)).toBe(false);
  });

  it('manages confirm dialog state and cancels superseded prompts', async () => {
    const p1 = askConfirm({ title: '删除', message: '确认删除？', destructive: true });
    expect(confirmState.value.open).toBe(true);
    expect(confirmState.value.confirmLabel).toBe('确认删除');

    const p2 = askConfirm('继续操作？');
    expect(await p1).toBe(false);
    expect(confirmState.value.message).toBe('继续操作？');

    settleConfirm(true);
    expect(await p2).toBe(true);
    expect(confirmState.value.open).toBe(false);
  });

  it('initializes reading preferences safely without localStorage', () => {
    expect(readingFontSize.value).toBe('md');
    expect(readingWidth.value).toBe('normal');
    readingFontSize.value = 'lg';
    readingWidth.value = 'wide';
    expect(readingFontSize.value).toBe('lg');
    expect(readingWidth.value).toBe('wide');
    readingFontSize.value = 'md';
    readingWidth.value = 'normal';
  });

  it('normalizes canonical flat HomeSummary and passes through nested payloads', () => {
    const flat = normalizeHomeSummary({
      site_name: 'Xalor',
      avatar: '/logo.png',
      icp: '沪ICP备0000号',
      home_site_url: 'https://xalor.cn',
      running_days: 42,
      since_date: '2024-01-01',
      hero: { role: '独立开发者', quote: '慢写', image: '/uploads/hero.webp' },
      card: { tagline: 'Builder', location: 'Shanghai', email: 'a@b.com', url: 'https://xalor.cn' },
      social: { github: 'https://github.com/xalor888', email: 'a@b.com' },
      stats: { article_count: 10, note_count: 5, project_count: 3 },
      recent_posts: [{ id: 1, title: 'Hi', slug: 'hi', summary: '', cover: '', published_at: null }],
      recent_notes: [],
      links: [],
      projects: [],
    });
    expect(flat.profile?.author_name).toBe('Xalor');
    expect(flat.profile?.author_avatar).toBe('/logo.png');
    expect(flat.profile?.home_card_role).toBe('Builder');
    expect(flat.stats).toMatchObject({ articles: 10, notes: 5, projects: 3, days: 42 });
    expect(flat.recent_articles).toHaveLength(1);

    const nested = { profile: { site_name: 'Custom' }, stats: { articles: 7 } };
    expect(normalizeHomeSummary(nested)).toBe(nested);
  });

  it('normalizes /stats/summary response shapes and computes running days', () => {
    const res = normalizeSiteStats(
      { article_count: 12, total_pv: 345, comment_count: 6 },
      '2024-01-01',
    );
    expect(res?.articles).toBe(12);
    expect(res?.views).toBe(345);
    expect(res?.comments).toBe(6);
    expect(res?.days).toBeGreaterThan(0);
    expect(normalizeSiteStats(null)).toBeNull();
  });
});
