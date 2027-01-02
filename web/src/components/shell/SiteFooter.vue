<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import BrandWordmark from '@/components/editorial/BrandWordmark.vue';
import { prefersReducedMotion } from '@/motion/lenis';
import { safeHttpUrl } from '@/utils/format';

const props = defineProps<{
  footerText?: string;
  icp?: string;
  blogUrl?: string;
  homeUrl?: string;
  cardHref?: string;
}>();

const safeHomeUrl = computed(() => safeHttpUrl(props.homeUrl));
const safeBlogUrl = computed(() => safeHttpUrl(props.blogUrl));
const safeCardHref = computed(() => safeHttpUrl(props.cardHref));
const rssHref = `${(import.meta.env.VITE_API_PREFIX || '/api').replace(/\/+$/, '')}/rss.xml`;

const hasCopyright = computed(() => String(props.footerText || '').includes('©'));
const bottomCopy = computed(() => {
  const txt = String(props.footerText || '').trim();
  if (hasCopyright.value) return txt;
  return `© ${new Date().getFullYear()} Xalor`;
});
const topTagline = computed(() => {
  const txt = String(props.footerText || '').trim();
  if (!txt || hasCopyright.value) return '';
  return txt;
});

const footerRef = ref<HTMLElement | null>(null);
const drawProgress = ref(1);
let io: IntersectionObserver | null = null;
let rafId = 0;

function animateReveal() {
  cancelAnimationFrame(rafId);
  if (prefersReducedMotion()) {
    drawProgress.value = 1;
    return;
  }
  const start = performance.now();
  const dur = 520;
  const tick = (now: number) => {
    const t = Math.min(1, (now - start) / dur);
    const eased = 1 - (1 - t) ** 3;
    drawProgress.value = 0.55 + eased * 0.45;
    if (t < 1) rafId = requestAnimationFrame(tick);
  };
  rafId = requestAnimationFrame(tick);
}

onMounted(() => {
  const el = footerRef.value;
  if (!el) return;
  io = new IntersectionObserver(
    (entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        animateReveal();
        io?.disconnect();
      }
    },
    { threshold: 0.02, rootMargin: '120px 0px' },
  );
  io.observe(el);
});
onBeforeUnmount(() => {
  cancelAnimationFrame(rafId);
  io?.disconnect();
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
          <p v-if="topTagline" class="mt-3 text-sm text-[var(--ink-soft)] max-w-md m-0 leading-relaxed">
            {{ topTagline }}
          </p>
        </div>

        <nav class="md:col-span-5 flex flex-wrap md:justify-end gap-x-7 gap-y-2 text-sm text-[var(--ink-soft)]" aria-label="页脚链接">
          <a v-if="safeHomeUrl" :href="safeHomeUrl" class="inline-flex items-center py-1.5 hover:text-[var(--ink)] no-underline transition-colors">个人主页</a>
          <a v-if="safeBlogUrl" :href="safeBlogUrl" class="inline-flex items-center py-1.5 hover:text-[var(--ink)] no-underline transition-colors">技术博客</a>
          <a v-if="safeCardHref" :href="safeCardHref" class="inline-flex items-center py-1.5 hover:text-[var(--ink)] no-underline transition-colors">名片</a>
          <router-link v-else to="/card" class="inline-flex items-center py-1.5 hover:text-[var(--ink)] no-underline transition-colors">名片</router-link>
          <a :href="rssHref" target="_blank" rel="noopener noreferrer" class="inline-flex items-center py-1.5 hover:text-[var(--ink)] no-underline transition-colors">RSS</a>
        </nav>
      </div>

      <div class="mt-10 pt-6 border-t border-[var(--rule)] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
        <div class="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span>{{ bottomCopy }}</span>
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
          致谢 chimney 的
          <a
            href="https://github.com/ccch1mneyyy/chimneys-ai-site"
            target="_blank"
            rel="noopener noreferrer"
            class="underline hover:text-[var(--ink)]"
          >chimneys.ai</a>（CC BY-NC-SA 4.0）
        </p>
      </div>
    </div>
  </footer>
</template>
