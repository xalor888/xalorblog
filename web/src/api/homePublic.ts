/** 主页免票直连摘要接口（8s 超时，确保错误态与重试可达） */
const BASE = (import.meta.env.VITE_API_PREFIX || '/api').replace(/\/+$/, '');
const TIMEOUT_MS = 8000;

export interface HomeSummaryData {
  profile?: {
    site_name?: string;
    author_name?: string;
    author_avatar?: string;
    author_bio?: string;
    home_tagline?: string;
    home_hero_image?: string;
    home_card_role?: string;
    home_card_location?: string;
    home_email?: string;
    social_github?: string;
    social_x?: string;
    social_email?: string;
    social_bilibili?: string;
    social_weibo?: string;
    social_rss?: string;
    blog_site_url?: string;
    home_site_url?: string;
    icp?: string;
    footer?: string;
    about_content?: string;
    started_at?: string;
    announcement?: string;
  };
  stats?: {
    articles?: number;
    notes?: number;
    comments?: number;
    links?: number;
    views?: number;
    days?: number;
    total_words?: number;
    projects?: number;
  };
  recent_notes?: Array<{
    id: number;
    excerpt: string;
    cover: string;
    cover_thumb: string;
    image_count: number;
    mood: string;
    location: string;
    likes: number;
    is_pinned: boolean;
    published_at: string | null;
  }>;
  recent_articles?: Array<{
    id: number;
    title: string;
    slug: string;
    summary: string;
    cover: string;
    published_at: string | null;
    views: number;
    category_name?: string;
  }>;
  links?: Array<{
    id: number;
    name: string;
    url: string;
    avatar: string;
    description: string;
  }>;
  projects?: Array<{
    id: number;
    slug: string;
    title: string;
    tagline: string;
    description: string;
    tech_stack: string[];
    cover: string;
    demo_url: string;
    repo_url: string;
    highlights: string[];
    sort: number;
  }>;
}

export function normalizeHomeSummary(raw: Record<string, unknown>): HomeSummaryData {
  if (!raw || typeof raw !== 'object') return {};
  // Already in nested HomeSummaryData shape
  if (raw.profile && typeof raw.profile === 'object') {
    return raw as HomeSummaryData;
  }
  const hero = (raw.hero && typeof raw.hero === 'object' ? raw.hero : {}) as Record<string, unknown>;
  const card = (raw.card && typeof raw.card === 'object' ? raw.card : {}) as Record<string, unknown>;
  const social = (raw.social && typeof raw.social === 'object' ? raw.social : {}) as Record<string, unknown>;
  const rawStats = (raw.stats && typeof raw.stats === 'object' ? raw.stats : {}) as Record<string, unknown>;
  const rawPosts = Array.isArray(raw.recent_articles)
    ? raw.recent_articles
    : Array.isArray(raw.recent_posts)
      ? raw.recent_posts
      : [];

  return {
    profile: {
      site_name: typeof raw.site_name === 'string' ? raw.site_name : undefined,
      author_name: typeof raw.site_name === 'string' ? raw.site_name : undefined,
      author_avatar: typeof raw.avatar === 'string' ? raw.avatar : undefined,
      home_tagline: typeof hero.role === 'string' && hero.role ? hero.role : (typeof hero.quote === 'string' ? hero.quote : undefined),
      home_hero_image: typeof hero.image === 'string' ? hero.image : undefined,
      home_card_role: typeof card.tagline === 'string' ? card.tagline : undefined,
      home_card_location: typeof card.location === 'string' ? card.location : undefined,
      home_email: typeof card.email === 'string' && card.email ? card.email : (typeof social.email === 'string' ? social.email : undefined),
      social_github: typeof social.github === 'string' ? social.github : undefined,
      social_email: typeof social.email === 'string' ? social.email : undefined,
      social_weibo: typeof social.weibo === 'string' ? social.weibo : undefined,
      home_site_url: typeof raw.home_site_url === 'string' && raw.home_site_url
        ? raw.home_site_url
        : (typeof card.url === 'string' ? card.url : undefined),
      icp: typeof raw.icp === 'string' ? raw.icp : undefined,
      about_content: typeof raw.about_excerpt === 'string' ? raw.about_excerpt : undefined,
      started_at: typeof raw.since_date === 'string' ? raw.since_date : undefined,
      announcement: typeof raw.announcement === 'string' ? raw.announcement : undefined,
    },
    stats: {
      articles: Number(rawStats.articles ?? rawStats.article_count ?? 0),
      notes: Number(rawStats.notes ?? rawStats.note_count ?? 0),
      projects: Number(rawStats.projects ?? rawStats.project_count ?? 0),
      days: Number(rawStats.days ?? raw.running_days ?? 0),
      comments: rawStats.comments !== undefined ? Number(rawStats.comments) : undefined,
      links: rawStats.links !== undefined ? Number(rawStats.links) : undefined,
      views: rawStats.views !== undefined ? Number(rawStats.views) : undefined,
      total_words: rawStats.total_words !== undefined ? Number(rawStats.total_words) : undefined,
    },
    recent_notes: Array.isArray(raw.recent_notes) ? (raw.recent_notes as HomeSummaryData['recent_notes']) : [],
    recent_articles: rawPosts as HomeSummaryData['recent_articles'],
    links: Array.isArray(raw.links) ? (raw.links as HomeSummaryData['links']) : [],
    projects: Array.isArray(raw.projects) ? (raw.projects as HomeSummaryData['projects']) : [],
  };
}

export async function fetchHomeSummary(signal?: AbortSignal): Promise<HomeSummaryData> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(new DOMException('timeout', 'TimeoutError')), TIMEOUT_MS);
  const onAbort = () => ctrl.abort();
  if (signal) {
    if (signal.aborted) ctrl.abort();
    else signal.addEventListener('abort', onAbort, { once: true });
  }
  try {
    const res = await fetch(`${BASE}/home/summary`, {
      method: 'GET',
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = (await res.json()) as { code?: number; message?: string; data?: Record<string, unknown> };
    if (!json || json.code !== 0 || !json.data) throw new Error(json?.message || '摘要加载失败');
    return normalizeHomeSummary(json.data);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}
