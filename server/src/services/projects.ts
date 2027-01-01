import type { ShowcaseProject } from '@xalor/shared';

function parseStringArray(raw: unknown, max: number): string[] {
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
  return list
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .map((v) => v.trim())
    .slice(0, max);
}

export function serializeProject(row: {
  id: number;
  slug: string;
  title: string;
  tagline?: string | null;
  description?: string | null;
  tech_stack?: string | null;
  cover?: string | null;
  demo_url?: string | null;
  repo_url?: string | null;
  highlights?: string | null;
  status?: 'draft' | 'published' | null;
  sort?: number | null;
}): ShowcaseProject {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    tagline: row.tagline || '',
    description: row.description || '',
    tech_stack: parseStringArray(row.tech_stack, 16),
    cover: row.cover || '',
    demo_url: row.demo_url || '',
    repo_url: row.repo_url || '',
    highlights: parseStringArray(row.highlights, 8),
    status: row.status || 'published',
    sort: Number(row.sort ?? 0),
  };
}
