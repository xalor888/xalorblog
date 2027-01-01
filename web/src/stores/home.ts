import { defineStore } from 'pinia';
import { ref } from 'vue';
import { fetchHomeSummary, type HomeSummaryData } from '@/api/homePublic';

export const useHomeStore = defineStore('home', () => {
  const summary = ref<HomeSummaryData | null>(null);
  const loading = ref(false);
  const error = ref('');
  const loaded = ref(false);

  async function fetchSummary(force = false) {
    if (loaded.value && !force) return summary.value;
    if (loading.value) return summary.value;
    loading.value = true;
    error.value = '';
    try {
      summary.value = await fetchHomeSummary();
      loaded.value = true;
      return summary.value;
    } catch (e) {
      error.value = (e as Error).message || '个人主页数据加载失败';
      return null;
    } finally {
      loading.value = false;
    }
  }

  return { summary, loading, error, loaded, fetchSummary };
});
