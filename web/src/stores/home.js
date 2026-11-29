import { defineStore } from 'pinia';
import { ref } from 'vue';
import { fetchHomeSummary } from '@/api/homePublic';

/**
 * 主页首屏数据（免票接口）
 * 走裸 fetch（见 api/homePublic.js），不等待 PoW —— 首访即可见名片/关于/友链。
 */
export const useHomeStore = defineStore('home', () => {
  const summary = ref(null);
  const loading = ref(false);
  const failed = ref(false);
  /**
   * 在途请求。
   *
   * 主页有三处会同时触发 `load()`：Layout 的 onMounted（顶栏/页脚要站名）、
   * Home 的 onMounted（等它拿 recent_notes）、以及路由切换回来的组件。
   * 原先 `if (summary.value && !force) return` 只挡「已经有数据」的情况，
   * 首访时 summary 还是 null，三个调用各自发一次请求 —— 实测首页
   * `/api/home/summary` 被请求了 3 次，每次都是跨洋 450ms。
   */
  let inFlight = null;

  async function load(force = false) {
    if (summary.value && !force) return summary.value;
    if (inFlight) return inFlight;
    loading.value = true;
    failed.value = false;
    inFlight = (async () => {
      try {
        summary.value = await fetchHomeSummary();
      } catch (e) {
        failed.value = true;
      } finally {
        loading.value = false;
        inFlight = null;
      }
      return summary.value;
    })();
    return inFlight;
  }

  return { summary, loading, failed, load };
});
