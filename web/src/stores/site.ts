import { defineStore } from 'pinia';
import { ref } from 'vue';
import { settingsApi, statsApi, categoryApi } from '@/api';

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
      stats.value = st;
      categories.value = Array.isArray(cats) ? cats : [];
      loaded.value = true;
    } catch (e) {
      error.value = (e as Error).message || '站点信息加载失败';
    } finally {
      loading.value = false;
    }
  }

  return { settings, stats, categories, loaded, loading, error, fetchAll };
});
