<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { useThemeStore } from '@/stores/theme';
import { prefersReducedMotion } from '@/motion/lenis';
import BrandWordmark from '@/components/editorial/BrandWordmark.vue';
import type { IntroSmokeHandle } from '@/motion/introSmoke';

const emit = defineEmits<{ (e: 'done'): void }>();
const theme = useThemeStore();

const canvasRef = ref<HTMLCanvasElement | null>(null);
const progress = ref(0);
const hidden = ref(false);
let handle: IntroSmokeHandle | null = null;
let disposed = false;

function shouldSkip(): boolean {
  if (typeof window === 'undefined') return true;
  if (prefersReducedMotion()) return true;
  return new URLSearchParams(window.location.search).get('intro') === '0';
}

function finish() {
  if (hidden.value) return;
  hidden.value = true;
  emit('done');
}

function onHurry() {
  handle?.hurry();
}

onMounted(async () => {
  if (shouldSkip()) {
    finish();
    return;
  }
  const el = canvasRef.value;
  if (!el) {
    finish();
    return;
  }
  window.addEventListener('wheel', onHurry, { passive: true, once: true });
  window.addEventListener('keydown', onHurry, { once: true });
  window.addEventListener('pointerdown', onHurry, { passive: true, once: true });

  const { startIntroSmoke } = await import('@/motion/introSmoke');
  if (disposed) return;
  handle = startIntroSmoke(el, {
    dark: theme.isDark,
    durationMs: 1950,
    onProgress: (p) => { progress.value = p; },
    onDone: finish,
  });
});

onBeforeUnmount(() => {
  disposed = true;
  window.removeEventListener('wheel', onHurry);
  window.removeEventListener('keydown', onHurry);
  window.removeEventListener('pointerdown', onHurry);
  handle?.destroy();
});
</script>

<template>
  <div
    v-if="!hidden"
    class="fixed inset-0 z-[160] flex items-center justify-center overflow-hidden"
    :style="{
      backgroundColor: progress < 0.4 ? (theme.isDark ? 'rgba(11,13,17,0.78)' : 'rgba(246,246,244,0.82)') : 'transparent',
    }"
    role="presentation"
    aria-hidden="true"
  >
    <canvas ref="canvasRef" class="absolute inset-0 w-full h-full block" />
    <div
      class="relative z-10 pointer-events-none transition-opacity duration-500"
      :style="{
        opacity: progress < 0.78 ? 1 - Math.max(0, progress - 0.52) * 3.0 : 0,
        transform: `translateY(${-progress * 14}px)`,
        filter: theme.isDark
          ? 'drop-shadow(0 6px 24px rgba(9,11,15,0.72)) drop-shadow(0 2px 6px rgba(9,11,15,0.55))'
          : 'drop-shadow(0 6px 24px rgba(245,246,248,0.92)) drop-shadow(0 1px 4px rgba(245,246,248,0.85))',
      }"
    >
      <BrandWordmark
        text="Xalor"
        :progress="Math.min(1, progress * 2.6)"
        size-class="text-[4.6rem] sm:text-[6.2rem]"
      />
    </div>
    <button
      type="button"
      class="absolute bottom-8 right-8 z-20 text-xs font-data tracking-wide text-[var(--ink-muted)] hover:text-[var(--ink)] transition-colors cursor-pointer bg-transparent border-0"
      @click="onHurry"
    >
      跳过开场
    </button>
  </div>
</template>
