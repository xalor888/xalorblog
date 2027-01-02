<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import { Sun, Moon, Monitor, Menu, Search, ArrowUpRight } from 'lucide-vue-next';
import { useThemeStore } from '@/stores/theme';
import { splitBrandName } from '@/utils/format';
import XDrawer from '@/components/ui/XDrawer.vue';

export interface NavLinkItem {
  label: string;
  to?: string;
  href?: string;
}

const props = defineProps<{
  brand: string;
  brandTo: string;
  links: NavLinkItem[];
  showSearch?: boolean;
  showClock?: boolean;
}>();
const emit = defineEmits<{ (e: 'open-search'): void }>();

const brandParts = computed(() => splitBrandName(props.brand));

const route = useRoute();
const theme = useThemeStore();
const drawerOpen = ref(false);
const scrolled = ref(false);
const clockText = ref('');
let clockTimer: ReturnType<typeof setInterval> | null = null;

function isNavActive(to?: string): boolean {
  if (!to) return false;
  if (to === '/') return route.path === '/';
  return route.path === to || route.path.startsWith(`${to}/`);
}

function updateClock() {
  try {
    const now = new Date();
    const fmt = new Intl.DateTimeFormat('zh-CN', {
      timeZone: 'Asia/Shanghai',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(now);
    clockText.value = `UTC+8 ${fmt}`;
  } catch {
    clockText.value = '';
  }
}

function onScroll() {
  scrolled.value = window.scrollY > 24;
}

onMounted(() => {
  onScroll();
  updateClock();
  clockTimer = setInterval(updateClock, 30_000);
  window.addEventListener('scroll', onScroll, { passive: true });
});

onBeforeUnmount(() => {
  window.removeEventListener('scroll', onScroll);
  if (clockTimer) clearInterval(clockTimer);
});
</script>

<template>
  <header
    class="fixed top-0 left-0 right-0 z-[90] h-[var(--masthead-h)] transition-all duration-300"
    :style="{
      background: scrolled ? 'var(--nav-bg)' : 'transparent',
      color: 'var(--nav-ink)',
      backdropFilter: scrolled ? 'blur(18px) saturate(150%)' : 'none',
      WebkitBackdropFilter: scrolled ? 'blur(18px) saturate(150%)' : 'none',
      borderBottom: scrolled ? '1px solid var(--nav-rule)' : '1px solid transparent',
    }"
  >
    <div class="editorial-wide h-full flex items-center justify-between gap-4">
      <router-link
        :to="brandTo"
        class="inline-flex items-center gap-2.5 no-underline shrink-0 group"
      >
        <span class="inline-flex items-baseline leading-none group-hover:opacity-70 transition-opacity">
          <span v-if="brandParts.script" class="font-logo text-[1.72rem] tracking-normal pr-[0.02em]">{{ brandParts.script }}</span>
          <span v-if="brandParts.rest" class="font-editorial text-[0.98rem] tracking-[0.02em] ml-[0.02em]">{{ brandParts.rest }}</span>
        </span>
      </router-link>

      <div class="flex items-center gap-4 lg:gap-7">
        <nav class="hidden md:flex items-center gap-6" aria-label="主导航">
          <template v-for="item in links" :key="item.label">
            <router-link
              v-if="item.to"
              :to="item.to"
              class="text-[0.84rem] tracking-[0.02em] no-underline opacity-72 hover:opacity-100 transition-opacity whitespace-nowrap relative py-1"
              :class="isNavActive(item.to) ? '!opacity-100 font-medium after:content-[\'\'] after:absolute after:left-0 after:right-0 after:-bottom-0.5 after:h-px after:bg-[var(--seal)]' : ''"
            >
              {{ item.label }}
            </router-link>
            <a
              v-else-if="item.href"
              :href="item.href"
              class="inline-flex items-center gap-1 rounded-full border px-3 py-1 text-[0.82rem] tracking-[0.02em] no-underline opacity-85 hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/10 transition-all whitespace-nowrap"
              :style="{ borderColor: 'var(--nav-rule)' }"
              rel="noopener"
            >
              {{ item.label }}
              <ArrowUpRight class="w-3.5 h-3.5" aria-hidden="true" />
            </a>
          </template>
        </nav>

        <span
          v-if="showClock && clockText"
          class="hidden lg:inline-block font-data text-[11px] tracking-[0.04em] opacity-55 tabular-nums whitespace-nowrap select-none"
        >
          {{ clockText }}
        </span>

        <div class="flex items-center gap-1 shrink-0">
          <button
            v-if="showSearch"
            type="button"
            class="inline-flex h-8 w-8 items-center justify-center rounded-full opacity-80 hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/10 transition-all cursor-pointer bg-transparent border-0"
            aria-label="搜索文章"
            title="搜索 (/)"
            @click="emit('open-search')"
          >
            <Search class="w-[15px] h-[15px]" />
          </button>

          <button
            type="button"
            class="inline-flex h-8 w-8 items-center justify-center rounded-full opacity-80 hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/10 transition-all cursor-pointer bg-transparent border-0"
            :aria-label="`切换主题（当前：${theme.mode === 'auto' ? '跟随系统' : theme.mode === 'dark' ? '深色' : '浅色'}）`"
            :title="theme.mode === 'auto' ? '主题：跟随系统' : theme.mode === 'dark' ? '主题：深色' : '主题：浅色'"
            @click="theme.cycleMode()"
          >
            <Sun v-if="theme.mode === 'light'" class="w-[15px] h-[15px]" />
            <Moon v-else-if="theme.mode === 'dark'" class="w-[15px] h-[15px]" />
            <Monitor v-else class="w-[15px] h-[15px]" />
          </button>

          <button
            type="button"
            class="md:hidden inline-flex h-9 w-9 items-center justify-center rounded-full opacity-85 hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/10 transition-all cursor-pointer bg-transparent border-0"
            aria-label="打开导航菜单"
            @click="drawerOpen = true"
          >
            <Menu class="w-[18px] h-[18px]" />
          </button>
        </div>
      </div>
    </div>

    <XDrawer v-model:open="drawerOpen" :title="brand">
      <nav class="flex flex-col gap-1" aria-label="移动端导航">
        <template v-for="item in links" :key="item.label">
          <router-link
            v-if="item.to"
            :to="item.to"
            class="px-3.5 py-3 rounded-[var(--r-sm)] text-base font-editorial no-underline hover:bg-[var(--paper-wash)] transition-colors flex items-center justify-between"
            :class="isNavActive(item.to) ? 'bg-[var(--paper-wash)] text-[var(--seal)] font-medium' : ''"
            @click="drawerOpen = false"
          >
            <span>{{ item.label }}</span>
          </router-link>
          <a
            v-else-if="item.href"
            :href="item.href"
            class="px-3.5 py-3 rounded-[var(--r-sm)] text-base font-editorial no-underline hover:bg-[var(--paper-wash)] transition-colors flex items-center justify-between"
            rel="noopener"
            @click="drawerOpen = false"
          >
            <span>{{ item.label }}</span>
            <ArrowUpRight class="w-4 h-4 opacity-60" aria-hidden="true" />
          </a>
        </template>
      </nav>
      <p v-if="showClock && clockText" class="mt-8 pt-4 border-t border-[var(--rule)] font-data text-xs text-[var(--ink-muted)] m-0">
        {{ clockText }}
      </p>
    </XDrawer>
  </header>
</template>
