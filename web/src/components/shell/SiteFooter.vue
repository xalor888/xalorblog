<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import BrandWordmark from '@/components/editorial/BrandWordmark.vue';

defineProps<{
  footerText?: string;
  icp?: string;
  blogUrl?: string;
  homeUrl?: string;
  cardHref?: string;
}>();

const footerRef = ref<HTMLElement | null>(null);
const drawProgress = ref(0.2);
let rafId = 0;

function updateProgress() {
  const el = footerRef.value;
  if (!el) return;
  const rect = el.getBoundingClientRect();
  const vh = window.innerHeight || 800;
  const raw = (vh - rect.top) / Math.max(160, rect.height * 0.72);
  drawProgress.value = Math.max(0.15, Math.min(1, raw));
}

function onScroll() {
  if (rafId) return;
  rafId = requestAnimationFrame(() => {
    rafId = 0;
    updateProgress();
  });
}

onMounted(() => {
  updateProgress();
  window.addEventListener('scroll', onScroll, { passive: true });
});
onBeforeUnmount(() => {
  cancelAnimationFrame(rafId);
  window.removeEventListener('scroll', onScroll);
});
</script>

<template>
  <footer ref="footerRef" class="relative border-t border-[var(--rule)] bg-[var(--paper)] overflow-hidden mt-8">
    <!-- 柔和山海微光地平线 -->
    <div
      aria-hidden="true"
      class="relative w-full h-16 sm:h-24 overflow-hidden pointer-events-none select-none"
    >
      <div
        class="absolute right-[12%] -bottom-8 w-48 h-48 rounded-full opacity-25 blur-3xl"
        style="background: radial-gradient(circle, var(--seal), transparent 70%);"
      />
      <svg viewBox="0 0 1200 120" preserveAspectRatio="none" class="block w-full h-full">
        <path d="M0 120 Q 220 48, 460 86 T 900 58 T 1200 84 L 1200 120 Z" fill="var(--paper-wash)" />
        <path d="M0 120 Q 320 76, 620 102 T 1200 78 L 1200 120 Z" fill="var(--rule)" opacity="0.55" />
      </svg>
    </div>

    <div class="editorial-wide pt-10 sm:pt-14 pb-12 sm:pb-16">
      <div class="grid md:grid-cols-12 gap-10 items-end">
        <div class="md:col-span-7">
          <BrandWordmark text="Xalor" :progress="drawProgress" />
          <p class="mt-4 text-sm text-[var(--ink-soft)] max-w-md m-0 leading-relaxed">
            {{ footerText || '写下一些有用的代码，也留下一些不必有用的生活。' }}
          </p>
        </div>

        <nav class="md:col-span-5 flex flex-wrap md:justify-end gap-x-7 gap-y-2.5 text-sm text-[var(--ink-soft)]" aria-label="页脚链接">
          <a v-if="homeUrl" :href="homeUrl" class="hover:text-[var(--ink)] no-underline transition-colors">个人主页</a>
          <a v-if="blogUrl" :href="blogUrl" class="hover:text-[var(--ink)] no-underline transition-colors">技术博客</a>
          <a v-if="cardHref" :href="cardHref" class="hover:text-[var(--ink)] no-underline transition-colors">名片</a>
          <router-link v-else to="/card" class="hover:text-[var(--ink)] no-underline transition-colors">名片</router-link>
          <a href="/api/rss.xml" target="_blank" rel="noopener" class="hover:text-[var(--ink)] no-underline transition-colors">RSS</a>
        </nav>
      </div>

      <div class="mt-10 pt-6 border-t border-[var(--rule)] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
        <div class="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span>© {{ new Date().getFullYear() }} Xalor</span>
          <a
            v-if="icp"
            href="https://beian.miit.gov.cn/"
            target="_blank"
            rel="noopener noreferrer"
            class="hover:text-[var(--ink)] no-underline"
          >
            {{ icp }}
          </a>
        </div>
        <!-- 遵守 chimneys-ai-site CC BY-NC-SA 4.0 署名要求 -->
        <p class="m-0">
          版式与开场灵感参考自 chimney 的
          <a
            href="https://github.com/ccch1mneyyy/chimneys-ai-site"
            target="_blank"
            rel="noopener noreferrer"
            class="underline hover:text-[var(--ink)]"
          >chimneys.ai</a>（CC BY-NC-SA 4.0），其余素材与代码均为原创。
        </p>
      </div>
    </div>
  </footer>
</template>
