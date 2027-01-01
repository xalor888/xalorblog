/**
 * 全站枚举值的唯一真源（前后端共用）
 */

export const REVIEW_STATUS = ['pending', 'approved', 'rejected'] as const;
export type ReviewStatus = (typeof REVIEW_STATUS)[number];

export const REVIEW_STATUS_ZH: Record<ReviewStatus, string> = {
  pending: '待审核',
  approved: '已通过',
  rejected: '已拒绝',
};

export const ARTICLE_STATUS = ['draft', 'published'] as const;
export type ArticleStatus = (typeof ARTICLE_STATUS)[number];

export const PROJECT_STATUS = ['draft', 'published'] as const;
export type ProjectStatus = (typeof PROJECT_STATUS)[number];

export const AI_SESSION_KIND = ['admin', 'visitor'] as const;
export type AiSessionKind = (typeof AI_SESSION_KIND)[number];

export const AI_MESSAGE_ROLE = ['user', 'assistant', 'tool'] as const;
export type AiMessageRole = (typeof AI_MESSAGE_ROLE)[number];

export const THEME_MODES = ['auto', 'light', 'dark'] as const;
export type ThemeMode = (typeof THEME_MODES)[number];

export const HERO_STATUS = ['online', 'busy', 'away', 'offline'] as const;
export type HeroStatus = (typeof HERO_STATUS)[number];

export const HERO_STATUS_ZH: Record<HeroStatus, string> = {
  online: '在线',
  busy: '忙碌',
  away: '离开',
  offline: '离线',
};

export const USER_ROLES = ['admin', 'editor'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const WAF_PARANOIA_LEVELS = [1, 2, 3] as const;
export type WafParanoiaLevel = (typeof WAF_PARANOIA_LEVELS)[number];

export const WEB_SEARCH_PROVIDERS = ['tavily', 'brave', 'exa', 'searxng'] as const;
export type WebSearchProvider = (typeof WEB_SEARCH_PROVIDERS)[number];

export const IMAGE_SEARCH_PROVIDERS = ['auto', 'openverse', 'pexels', 'unsplash', 'wikimedia'] as const;
export type ImageSearchProvider = (typeof IMAGE_SEARCH_PROVIDERS)[number];

export function isOneOf<T extends string | number>(list: readonly T[], value: unknown): value is T {
  return (list as readonly unknown[]).includes(value);
}
