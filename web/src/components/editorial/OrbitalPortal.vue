<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { ArrowUpRight, Search, Feather, BookOpen } from 'lucide-vue-next';
import { computePortalFrame, type PortalMetrics } from '@/motion/portalHandoff';
import { prefersReducedMotion } from '@/motion/lenis';
import { safeHttpUrl } from '@/utils/format';

const props = defineProps<{
  avatarSrc: string;
  authorName: string;
  orbitLabels: string[];
  blogUrl: string;
  stats?: {
    articles?: number;
    notes?: number;
    projects?: number;
  } | null;
}>();

const safeBlogUrl = computed(() => safeHttpUrl(props.blogUrl) || 'https://blog.xalor.cn');

const trackRef = ref<HTMLElement | null>(null);
const seatRef = ref<HTMLElement | null>(null);
const isOffscreen = ref(false);
const isMobile = ref(typeof window !== 'undefined' ? window.innerWidth < 768 : false);
const viewportW = ref(typeof window !== 'undefined' ? window.innerWidth : 1280);
const frame = ref<PortalMetrics>(computePortalFrame(0, 1440, 900, 84, null));
const reduced = prefersReducedMotion();

const staticMode = computed(() => reduced || isMobile.value);

let rafId = 0;
let io: IntersectionObserver | null = null;

function measureSeat(): { cx: number; cy: number; size: number } | null {
  const seat = seatRef.value;
  if (!seat) return null;
  const r = seat.getBoundingClientRect();
  return { cx: r.left + r.width / 2, cy: r.top + r.height / 2, size: r.width };
}

function update() {
  viewportW.value = window.innerWidth;
  isMobile.value = viewportW.value < 768;
  const track = trackRef.value;
  if (!track) return;
  if (staticMode.value) {
    frame.value = computePortalFrame(1, window.innerWidth, window.innerHeight, 84, measureSeat());
    return;
  }
  const rect = track.getBoundingClientRect();
  const vh = window.innerHeight || 900;
  const travel = Math.max(1, track.offsetHeight - vh);
  const rawP = Math.max(0, Math.min(1, -rect.top / travel));
  frame.value = computePortalFrame(rawP, window.innerWidth, vh, 84, measureSeat());
}

function onScroll() {
  if (isOffscreen.value) return;
  if (rafId) return;
  rafId = requestAnimationFrame(() => {
    rafId = 0;
    update();
  });
}

const chipPositions = computed(() => {
  const count = 6;
  const baseR = Math.min(220, Math.max(145, viewportW.value * 0.16));
  return Array.from({ length: count }, (_, i) => {
    const angle = (i / count) * Math.PI * 2 - Math.PI / 2 + frame.value.orbitTurns * Math.PI * 2;
    const rad = baseR * (0.9 + (frame.value.orbitScale - 0.85) * 0.55);
    return {
      x: Math.cos(angle) * rad,
      y: Math.sin(angle) * rad * 0.82,
    };
  });
});

onMounted(() => {
  update();
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll, { passive: true });
  io = new IntersectionObserver(
    (entries) => {
      isOffscreen.value = !entries.some((e) => e.isIntersecting);
    },
    { rootMargin: '160px' },
  );
  if (trackRef.value) io.observe(trackRef.value);
});

onBeforeUnmount(() => {
  cancelAnimationFrame(rafId);
  window.removeEventListener('scroll', onScroll);
  window.removeEventListener('resize', onScroll);
  io?.disconnect();
});
</script>

<template>
  <section
    ref="trackRef"
    class="portal-stage relative"
    :class="staticMode ? 'py-14 sm:py-20' : 'h-[230svh] lg:h-[250svh]'"
    :data-offscreen="isOffscreen"
    :data-moved="frame.landed"
    aria-label="进入实时书桌"
  >
    <div
      class="flex items-center justify-center overflow-hidden"
      :class="staticMode ? 'relative' : 'sticky top-0 h-[100svh] w-full'"
    >
      <!-- 底层：清晰精致的桌面窗口式工作台 -->
      <div
        class="w-full h-full flex items-center justify-center px-4 sm:px-8"
        :style="staticMode ? {} : {
          clipPath: frame.clipOpen ? 'none' : `circle(${frame.clipRadiusPx}px at 50% 50%)`,
          transform: `scale(${frame.workspaceScale})`,
          filter: frame.workspaceBlur > 0.4 ? `blur(${Math.min(4.5, frame.workspaceBlur * 0.35).toFixed(1)}px)` : 'none',
        }"
      >
        <div class="editorial-wide w-full">
          <div class="rounded-[var(--r-lg)] bg-[var(--paper-raised)] shadow-[var(--shadow-sheet)] overflow-hidden ring-1 ring-[var(--rule)]">
            <!-- 窗口顶栏 -->
            <div class="h-11 px-5 border-b border-[var(--rule)] bg-[var(--paper)] flex items-center justify-between gap-4">
              <div class="flex items-center gap-1.5" aria-hidden="true">
                <span class="w-2.5 h-2.5 rounded-full bg-[var(--ink-muted)]/30" />
                <span class="w-2.5 h-2.5 rounded-full bg-[var(--ink-muted)]/30" />
                <span class="w-2.5 h-2.5 rounded-full bg-[var(--ink-muted)]/30" />
              </div>
              <span class="font-data text-[11px] text-[var(--ink-muted)] tracking-wide">
                {{ authorName }} · 实时书桌
              </span>
              <span class="w-10" aria-hidden="true" />
            </div>

            <!-- 双栏桌面主体 -->
            <div class="grid md:grid-cols-12">
              <aside class="md:col-span-3 p-6 sm:p-7 border-b md:border-b-0 md:border-r border-[var(--rule)] bg-[var(--paper)]/70 flex flex-col justify-between gap-6">
                <div class="flex md:flex-col items-center md:items-start gap-4">
                  <div
                    ref="seatRef"
                    class="w-14 h-14 sm:w-16 sm:h-16 rounded-full shrink-0 overflow-hidden bg-[var(--paper-wash)] ring-1 ring-[var(--rule-strong)]"
                  >
                    <img
                      v-if="frame.landed || staticMode"
                      :src="avatarSrc"
                      :alt="authorName"
                      class="w-full h-full object-cover object-top"
                    />
                  </div>
                  <div>
                    <h2 class="font-display text-xl font-normal text-[var(--ink)] m-0">{{ authorName }}</h2>
                    <p class="text-xs text-[var(--ink-muted)] m-0 mt-1">实时数据工作台</p>
                  </div>
                </div>

                <dl v-if="stats" class="grid grid-cols-3 md:grid-cols-1 gap-3 pt-4 border-t border-[var(--rule)] m-0 text-xs">
                  <div class="flex md:justify-between flex-col md:flex-row gap-0.5">
                    <dt class="text-[var(--ink-muted)]">公开文章</dt>
                    <dd class="m-0 font-data text-[var(--ink)]">{{ stats.articles ?? '—' }}</dd>
                  </div>
                  <div class="flex md:justify-between flex-col md:flex-row gap-0.5">
                    <dt class="text-[var(--ink-muted)]">日常手记</dt>
                    <dd class="m-0 font-data text-[var(--ink)]">{{ stats.notes ?? '—' }}</dd>
                  </div>
                  <div class="flex md:justify-between flex-col md:flex-row gap-0.5">
                    <dt class="text-[var(--ink-muted)]">代表造物</dt>
                    <dd class="m-0 font-data text-[var(--ink)]">{{ stats.projects ?? '—' }}</dd>
                  </div>
                </dl>
              </aside>

              <div class="md:col-span-9 flex flex-col justify-between">
                <div class="p-6 sm:p-8 lg:p-9">
                  <slot />
                </div>

                <!-- 窗口底栏快捷条（呼应 dsbot 桌面壳完整度） -->
                <div class="px-6 sm:px-8 py-4 border-t border-[var(--rule)] bg-[var(--paper)]/55 flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--ink-soft)]">
                  <div class="flex flex-wrap items-center gap-4">
                    <router-link to="/notes" class="inline-flex items-center gap-1.5 hover:text-[var(--seal)] no-underline transition-colors">
                      <Feather class="w-3.5 h-3.5" /> 翻阅全部手记
                    </router-link>
                    <a :href="`${safeBlogUrl}#/articles`" class="inline-flex items-center gap-1.5 hover:text-[var(--seal)] no-underline transition-colors" rel="noopener">
                      <BookOpen class="w-3.5 h-3.5" /> 浏览文章列表
                    </a>
                  </div>
                  <a
                    :href="safeBlogUrl"
                    rel="noopener"
                    class="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[var(--ink)] text-[var(--paper)] no-underline hover:opacity-88 transition-opacity"
                  >
                    <Search class="w-3 h-3" />
                    <span>打开博客检索</span>
                    <ArrowUpRight class="w-3 h-3" />
                  </a>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- 覆盖层：星盘同心轨道环 + 6 枚轨道标签 + 徽标（仅桌面端非 reduced-motion） -->
      <template v-if="!staticMode">
        <!-- 同心细线星盘，把 6 个悬浮标签串联为有秩序的几何系统 -->
        <svg
          v-show="frame.orbitOpacity > 0.03"
          class="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[560px] h-[560px]"
          viewBox="0 0 560 560"
          fill="none"
          :style="{ opacity: frame.orbitOpacity * 0.72 }"
          aria-hidden="true"
        >
          <circle cx="280" cy="280" r="185" stroke="var(--rule-strong)" stroke-width="1" stroke-dasharray="3 6" />
          <circle cx="280" cy="280" r="245" stroke="var(--rule)" stroke-width="1" />
        </svg>

        <div
          v-show="frame.titleOpacity > 0.02"
          class="pointer-events-none absolute inset-x-0 top-[10vh] sm:top-[12vh] flex justify-center"
          :style="{
            opacity: frame.titleOpacity,
            transform: `translate3d(0, ${frame.titleY}px, 0)`,
          }"
        >
          <p class="font-display text-[clamp(1.5rem,3vw,2.3rem)] text-[var(--ink)] text-center px-6 tracking-tight m-0">
            向下滚动，推开书桌
          </p>
        </div>

        <div
          v-show="frame.orbitOpacity > 0.02"
          class="pointer-events-none absolute inset-0 flex items-center justify-center"
          :style="{ opacity: frame.orbitOpacity }"
        >
          <span
            v-for="(label, idx) in orbitLabels.slice(0, 6)"
            :key="label"
            class="portal-chip absolute px-4 py-1.5 rounded-full text-xs sm:text-[0.82rem] bg-[var(--paper-raised)] text-[var(--ink)] shadow-[var(--shadow-float)] ring-1 ring-[var(--rule)] whitespace-nowrap will-change-transform"
            :style="{
              transform: `translate3d(${chipPositions[idx].x.toFixed(1)}px, ${chipPositions[idx].y.toFixed(1)}px, 0)`,
            }"
          >
            {{ label }}
          </span>
        </div>

        <div
          v-show="!frame.landed"
          class="portal-emblem pointer-events-none absolute left-1/2 top-1/2 w-[84px] h-[84px] -ml-[42px] -mt-[42px] rounded-full overflow-hidden shadow-[var(--shadow-float)] ring-2 ring-[var(--paper-raised)] will-change-transform z-20"
          :style="{
            transform: `translate3d(${frame.emblemX.toFixed(1)}px, ${frame.emblemY.toFixed(1)}px, 0) scale(${frame.emblemScale.toFixed(3)}) rotate(${frame.emblemRotateDeg.toFixed(1)}deg)`,
          }"
        >
          <img :src="avatarSrc" :alt="authorName" class="w-full h-full object-cover object-top" />
        </div>
      </template>
    </div>
  </section>
</template>
