import { defineStore } from 'pinia';
import { ref } from 'vue';
import { settingsApi, statsApi, categoryApi } from '@/api';
import { isCanceledError } from '@/utils/format';

export function normalizeSiteStats(
  raw: Record<string, unknown> | null,
  sinceDate?: unknown,
): Record<string, number> | null {
  if (!raw || typeof raw !== 'object') return null;
  let days = Number(raw.days ?? raw.running_days ?? 0);
  if (!days && typeof sinceDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(sinceDate.trim())) {
    const start = new Date(`${sinceDate.trim()}T00:00:00`).getTime();
    if (Number.isFinite(start)) {
      days = Math.max(1, Math.floor((Date.now() - start) / 86_400_000));
    }
  }
  return {
    articles: Number(raw.articles ?? raw.article_count ?? 0),
    views: Number(raw.views ?? raw.total_pv ?? 0),
    comments: Number(raw.comments ?? raw.comment_count ?? 0),
    days,
  };
}

export const useSiteStore = defineStore('site', () => {
  const settings = ref<Record<string, unknown>>({});
  const stats = ref<Record<string, number> | null>(null);
  const categories = ref<Array<Record<string, unknown>>>([]);
  const loaded = ref(false);
  const loading = ref(false);
  const error = ref('');

  async function fetchAll(force = false) {
    if (loaded.value && !force) return;
    if (loading.value) return;
    loading.value = true;
    error.value = '';
    try {
      const [s, st, cats] = await Promise.all([
        settingsApi.get(),
        statsApi.summary().catch(() => null),
        categoryApi.list().catch(() => []),
      ]);
      settings.value = s || {};
      stats.value = normalizeSiteStats(st, settings.value.home_since_date ?? settings.value.started_at);
      categories.value = Array.isArray(cats) ? cats : [];
      loaded.value = true;
    } catch (e) {
      if (isCanceledError(e)) return;
      error.value = (e as Error).message || '站点信息加载失败';
    } finally {
      loading.value = false;
    }
  }

  return { settings, stats, categories, loaded, loading, error, fetchAll };
});
