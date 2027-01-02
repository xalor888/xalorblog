<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { prefersReducedMotion } from '@/motion/lenis';

const props = defineProps<{
  src: string;
  alt: string;
  caption?: string;
}>();

const canvasRef = ref<HTMLCanvasElement | null>(null);
const crisp = ref(prefersReducedMotion());
let cancelPaint: (() => void) | null = null;
let readyTimer: ReturnType<typeof setTimeout> | null = null;
let disposed = false;

onMounted(async () => {
  if (prefersReducedMotion() || !canvasRef.value) {
    crisp.value = true;
    return;
  }
  const { renderOilPainting } = await import('@/motion/oilPainter');
  if (disposed || !canvasRef.value) return;
  cancelPaint = renderOilPainting(canvasRef.value, props.src, {
    onReady: () => {
      if (disposed) return;
      readyTimer = setTimeout(() => { crisp.value = true; }, 220);
    },
  });
});

onBeforeUnmount(() => {
  disposed = true;
  if (readyTimer) clearTimeout(readyTimer);
  cancelPaint?.();
});
</script>

<template>
  <figure class="m-0 relative group">
    <div
      class="relative overflow-hidden rounded-[var(--r-lg)] aspect-[16/10] sm:aspect-[21/10] max-h-[500px] w-full bg-[var(--obsidian)] shadow-[var(--shadow-sheet)]"
    >
      <canvas
        ref="canvasRef"
        aria-hidden="true"
        class="absolute inset-0 w-full h-full object-cover object-[50%_26%] transition-opacity duration-900"
        :class="crisp ? 'opacity-0' : 'opacity-100'"
      />
      <img
        :src="src"
        :alt="alt"
        class="relative z-10 w-full h-full object-cover object-[50%_26%] transition-all duration-1000 [transition-timing-function:cubic-bezier(0.16,1,0.3,1)]"
        :class="crisp ? 'opacity-100 blur-0 scale-100' : 'opacity-25 blur-[12px] scale-[1.03]'"
        loading="eager"
      />
      <!-- 微妙的暗边压角让冷调深海主视觉自然落进丝白画布 -->
      <div
        aria-hidden="true"
        class="pointer-events-none absolute inset-0 z-20 rounded-[var(--r-lg)]"
        style="box-shadow: inset 0 0 0 1px rgba(255,255,255,0.12);"
      />
    </div>
    <figcaption v-if="caption" class="mt-3 flex items-center justify-between text-xs text-[var(--ink-muted)] font-data">
      <span>{{ caption }}</span>
    </figcaption>
  </figure>
</template>
