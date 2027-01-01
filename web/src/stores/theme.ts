import { defineStore } from 'pinia';
import { ref, computed } from 'vue';

export type ThemeMode = 'auto' | 'light' | 'dark';
const STORE_KEY = 'xalor_theme';

function readMode(): ThemeMode {
  try {
    const v = localStorage.getItem(STORE_KEY);
    if (v === 'light' || v === 'dark' || v === 'auto') return v;
  } catch { /* ignore */ }
  return 'auto';
}

export const useThemeStore = defineStore('theme', () => {
  const mode = ref<ThemeMode>(readMode());
  const prefersDark = ref(
    typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches,
  );

  const isDark = computed(() => (mode.value === 'auto' ? prefersDark.value : mode.value === 'dark'));

  function apply() {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    if (isDark.value) {
      root.dataset.theme = 'dark';
      root.style.backgroundColor = '#090b0f';
      root.style.color = '#f1f3f7';
    } else {
      delete root.dataset.theme;
      root.style.backgroundColor = '#f5f6f8';
      root.style.color = '#111318';
    }
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', isDark.value ? '#090b0f' : '#f5f6f8');
  }

  function setMode(next: ThemeMode) {
    mode.value = next;
    try {
      localStorage.setItem(STORE_KEY, next);
    } catch { /* ignore */ }
    apply();
  }

  function cycleMode() {
    const order: ThemeMode[] = ['auto', 'light', 'dark'];
    setMode(order[(order.indexOf(mode.value) + 1) % order.length]);
  }

  function init() {
    apply();
    if (typeof window !== 'undefined' && window.matchMedia) {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      mq.addEventListener?.('change', (e) => {
        prefersDark.value = e.matches;
        if (mode.value === 'auto') apply();
      });
    }
  }

  return { mode, isDark, setMode, cycleMode, init, apply };
});
