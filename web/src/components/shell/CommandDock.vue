<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { ArrowUp, Search, Sparkles } from 'lucide-vue-next';
import { useRoute } from 'vue-router';
import { scrollToTarget } from '@/motion/lenis';

export interface DockAction {
  label: string;
  to?: string;
  href?: string;
}

defineProps<{
  actions: DockAction[];
  showSearch?: boolean;
  showAi?: boolean;
}>();
const emit = defineEmits<{
  (e: 'open-search'): void;
  (e: 'open-ai'): void;
}>();

const route = useRoute();
const visible = ref(false);
const atFooter = ref(false);
let footerObserver: IntersectionObserver | null = null;

function onScroll() {
  visible.value = window.scrollY > 260;
}

function isActive(to?: string): boolean {
  if (!to) return false;
  if (to === '/') return route.path === '/';
  return route.path === to || route.path.startsWith(`${to}/`);
}

onMounted(() => {
  onScroll();
  window.addEventListener('scroll', onScroll, { passive: true });
  const footerEl = document.querySelector('footer');
  if (footerEl) {
    footerObserver = new IntersectionObserver(
      (entries) => {
        atFooter.value = entries.some((e) => e.isIntersecting);
      },
      { rootMargin: '0px 0px -24px 0px', threshold: 0.08 },
    );
    footerObserver.observe(footerEl);
  }
});

onBeforeUnmount(() => {
  window.removeEventListener('scroll', onScroll);
  footerObserver?.disconnect();
});
</script>

<template>
  <!-- 精密悬浮胶囊底栏：自适应内容宽度、零变形裁剪、自动避让页脚 -->
  <nav
    aria-label="快捷导航"
    class="dock-shell fixed bottom-[max(18px,var(--sab))] left-1/2 z-[85] -translate-x-1/2 transition-all duration-500 [transition-timing-function:cubic-bezier(0.16,1,0.3,1)]"
    :class="visible && !atFooter
      ? 'opacity-100 translate-y-0 pointer-events-auto'
      : 'opacity-0 translate-y-5 pointer-events-none'"
  >
    <div class="dock-pill">
      <div class="flex items-center gap-0.5 sm:gap-1">
        <template v-for="act in actions" :key="act.label">
          <router-link
            v-if="act.to"
            :to="act.to"
            class="dock-link"
            :class="{ 'is-active': isActive(act.to) }"
          >
            {{ act.label }}
          </router-link>
          <a
            v-else-if="act.href"
            :href="act.href"
            class="dock-link"
            rel="noopener"
          >
            {{ act.label }}
          </a>
        </template>
      </div>

      <span class="dock-divider" aria-hidden="true" />

      <div class="flex items-center gap-0.5">
        <button
          v-if="showSearch"
          type="button"
          class="dock-icon-btn"
          aria-label="搜索文章"
          title="搜索 (/)"
          @click="emit('open-search')"
        >
          <Search class="w-[15px] h-[15px]" />
        </button>

        <button
          v-if="showAi"
          type="button"
          class="dock-icon-btn text-[var(--seal)]"
          aria-label="问问 AI 助手"
          title="AI 助手"
          @click="emit('open-ai')"
        >
          <Sparkles class="w-[15px] h-[15px]" />
        </button>

        <button
          type="button"
          class="dock-icon-btn"
          aria-label="回到顶部"
          title="回到顶部"
          @click="scrollToTarget(0)"
        >
          <ArrowUp class="w-[15px] h-[15px]" />
        </button>
      </div>
    </div>
  </nav>
</template>

<style scoped>
.dock-shell {
  max-width: calc(100vw - 24px);
}

.dock-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 6px 5px 7px;
  border-radius: 9999px;
  background: var(--nav-bg);
  color: var(--nav-ink);
  border: 1px solid var(--nav-rule);
  backdrop-filter: blur(22px) saturate(165%);
  -webkit-backdrop-filter: blur(22px) saturate(165%);
  box-shadow:
    0 12px 32px -10px rgba(0, 0, 0, 0.22),
    0 2px 8px -2px rgba(0, 0, 0, 0.08),
    inset 0 1px 0 rgba(255, 255, 255, 0.28);
  transition:
    background-color 280ms var(--ease-out-expo),
    color 280ms var(--ease-out-expo),
    border-color 280ms var(--ease-out-expo);
  white-space: nowrap;
}

.dock-link {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 32px;
  padding: 0 12px;
  border-radius: 9999px;
  font-size: 0.8125rem;
  font-weight: 450;
  line-height: 1;
  text-decoration: none;
  color: inherit;
  opacity: 0.72;
  transition: opacity 160ms ease, background-color 180ms ease;
  white-space: nowrap;
}
.dock-link:hover {
  opacity: 1;
  background: rgba(128, 120, 108, 0.14);
}
.dock-link.is-active {
  opacity: 1;
  font-weight: 500;
  background: var(--nav-ink);
  color: var(--nav-bg-solid, var(--paper));
}

.dock-divider {
  width: 1px;
  height: 16px;
  background: var(--nav-rule);
  flex-shrink: 0;
}

.dock-icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border-radius: 9999px;
  border: 0;
  background: transparent;
  color: inherit;
  opacity: 0.78;
  cursor: pointer;
  flex-shrink: 0;
  transition: opacity 160ms ease, background-color 180ms ease, transform 160ms var(--ease-out-expo);
}
.dock-icon-btn:hover {
  opacity: 1;
  background: rgba(128, 120, 108, 0.14);
}
.dock-icon-btn:active {
  transform: scale(0.92);
}

@media (max-width: 420px) {
  .dock-pill {
    padding: 4px 5px;
    gap: 4px;
  }
  .dock-link {
    height: 34px;
    padding: 0 9px;
    font-size: 0.75rem;
  }
  .dock-icon-btn {
    width: 34px;
    height: 34px;
  }
}

@media (max-width: 360px) {
  .dock-pill {
    padding: 4px;
    gap: 2px;
  }
  .dock-link {
    padding: 0 6.5px;
    font-size: 0.72rem;
  }
  .dock-icon-btn {
    width: 30px;
    height: 30px;
  }
}
</style>
