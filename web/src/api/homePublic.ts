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
    const json = (await res.json()) as { code?: number; message?: string; data?: HomeSummaryData };
    if (!json || json.code !== 0 || !json.data) throw new Error(json?.message || '摘要加载失败');
    return json.data;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}
