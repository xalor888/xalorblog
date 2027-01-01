/** 书签与阅读历史（共享校验与过期清理逻辑） */
export interface SavedArticleRef {
  id: number;
  slug: string;
  title: string;
  cover?: string;
  summary?: string;
  savedAt: number;
}

const BOOKMARK_KEY = 'xalor_bookmarks_v2';
const HISTORY_KEY = 'xalor_history_v2';
const MAX_ITEMS = 120;

function readList(key: string): SavedArticleRef[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || '[]') as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (x): x is SavedArticleRef =>
        Boolean(x && typeof x === 'object' && typeof x.slug === 'string' && typeof x.title === 'string'),
    );
  } catch {
    return [];
  }
}

function writeList(key: string, list: SavedArticleRef[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(list.slice(0, MAX_ITEMS)));
  } catch { /* ignore */ }
}

export function listBookmarks(): SavedArticleRef[] {
  return readList(BOOKMARK_KEY);
}

export function isBookmarked(slug: string): boolean {
  return readList(BOOKMARK_KEY).some((x) => x.slug === slug);
}

export function toggleBookmark(item: Omit<SavedArticleRef, 'savedAt'>): boolean {
  const list = readList(BOOKMARK_KEY);
  const idx = list.findIndex((x) => x.slug === item.slug);
  if (idx >= 0) {
    list.splice(idx, 1);
    writeList(BOOKMARK_KEY, list);
    return false;
  }
  list.unshift({ ...item, savedAt: Date.now() });
  writeList(BOOKMARK_KEY, list);
  return true;
}

export function clearBookmarks(): void {
  writeList(BOOKMARK_KEY, []);
}

export function listHistory(): SavedArticleRef[] {
  return readList(HISTORY_KEY);
}

export function recordHistory(item: Omit<SavedArticleRef, 'savedAt'>): void {
  const list = readList(HISTORY_KEY).filter((x) => x.slug !== item.slug);
  list.unshift({ ...item, savedAt: Date.now() });
  writeList(HISTORY_KEY, list);
}

export function clearHistory(): void {
  writeList(HISTORY_KEY, []);
}

/** 根据后端现存 slug 集合清理失效条目 */
export function pruneStaleRefs(kind: 'bookmarks' | 'history', validSlugs: Set<string>): SavedArticleRef[] {
  const key = kind === 'bookmarks' ? BOOKMARK_KEY : HISTORY_KEY;
  const next = readList(key).filter((x) => validSlugs.has(x.slug));
  writeList(key, next);
  return next;
}
