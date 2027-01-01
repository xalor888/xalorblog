import { createApp } from 'vue';
import { createPinia } from 'pinia';
import type { Router } from 'vue-router';
import '@fontsource/baskervville/400.css';
import '@fontsource/baskervville/400-italic.css';
import '@fontsource/allura/latin-400.css';
import 'lxgw-wenkai-lite-webfont/lxgwwenkailite-regular.css';
import 'lxgw-wenkai-lite-webfont/lxgwwenkailite-bold.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/500.css';
import './styles/base.css';
import './styles/editorial.css';
import './styles/markdown.css';
import './styles/prose-list.css';
import App from './App.vue';
import { useThemeStore } from './stores/theme';

export function bootstrapApp(router: Router, entry: 'home' | 'blog'): void {
  const app = createApp(App, { entry });
  const pinia = createPinia();
  app.use(pinia);
  useThemeStore().init();
  app.use(router);
  app.mount('#app');

  // 全局代码复制按钮委托（避免在每个文章组件里重复绑定）
  document.addEventListener('click', async (ev) => {
    const target = ev.target as HTMLElement | null;
    const btn = target?.closest<HTMLButtonElement>('[data-copy-code]');
    if (!btn) return;
    const pre = btn.closest('pre');
    const code = pre?.querySelector('code')?.textContent || '';
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      const old = btn.textContent;
      btn.textContent = '已复制';
      setTimeout(() => { btn.textContent = old; }, 1600);
    } catch {
      btn.textContent = '复制失败';
    }
  });
}
