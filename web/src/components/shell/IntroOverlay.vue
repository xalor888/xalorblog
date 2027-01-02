<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useThemeStore } from '@/stores/theme';
import { prefersReducedMotion } from '@/motion/lenis';
import AlluraSignature from '@/components/editorial/AlluraSignature.vue';
import type { IntroSmokeHandle } from '@/motion/introSmoke';

const emit = defineEmits<{
  (e: 'reveal'): void;
  (e: 'done'): void;
}>();
const theme = useThemeStore();

const canvasRef = ref<HTMLCanvasElement | null>(null);
const progress = ref(0);
const smokeReady = ref(false);
const hidden = ref(false);
let handle: IntroSmokeHandle | null = null;
let disposed = false;
let revealed = false;

function clearBootVeil() {
  try {
    delete document.documentElement.dataset.introPending;
    const veil = document.getElementById('intro-boot-veil');
    if (veil && veil.parentNode) veil.parentNode.removeChild(veil);
  } catch { /* ignore */ }
}

function shouldSkip(): boolean {
  if (typeof window === 'undefined') return true;
  if (prefersReducedMotion()) return true;
  return new URLSearchParams(window.location.search).get('intro') === '0';
}

function triggerReveal() {
  if (revealed) return;
  revealed = true;
  emit('reveal');
}

function finish() {
  clearBootVeil();
  triggerReveal();
  if (hidden.value) return;
  hidden.value = true;
  emit('done');
}

function onHurry() {
  handle?.hurry();
}

const writeProgress = computed(() => Math.min(1, progress.value / 0.44));
const signatureStyle = computed(() => {
  const p = progress.value;
  if (p < 0.44) {
    return {
      opacity: '1',
      transform: `translate3d(0, ${(p * -4).toFixed(1)}px, 0)`,
    };
  }
  const fadeT = Math.min(1, (p - 0.44) / 0.18);
  return {
    opacity: String((1 - fadeT).toFixed(3)),
    transform: `translate3d(0, ${(-1.8 - fadeT * 16).toFixed(1)}px, 0) scale(${(1 + fadeT * 0.025).toFixed(3)})`,
  };
});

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
  // IntroOverlay 自身已是 100% 不透明底色，安全接管首帧幕布
  clearBootVeil();

  window.addEventListener('wheel', onHurry, { passive: true, once: true });
  window.addEventListener('keydown', onHurry, { once: true });
  window.addEventListener('pointerdown', onHurry, { passive: true, once: true });

  const { startIntroSmoke } = await import('@/motion/introSmoke');
  if (disposed) return;
  handle = startIntroSmoke(el, {
    dark: theme.isDark,
    durationMs: 2850,
    onFirstFrame: () => {
      smokeReady.value = true;
    },
    onProgress: (p) => {
      progress.value = p;
      if (p >= 0.48) triggerReveal();
    },
    onDone: finish,
  });
});

onBeforeUnmount(() => {
  disposed = true;
  clearBootVeil();
  window.removeEventListener('wheel', onHurry);
  window.removeEventListener('keydown', onHurry);
  window.removeEventListener('pointerdown', onHurry);
  handle?.destroy();
});
</script>

<template>
  <Teleport to="body">
    <div
      v-if="!hidden"
      class="fixed inset-0 z-[220] flex items-center justify-center overflow-hidden"
      :style="{
        backgroundColor: smokeReady && progress >= 0.45 ? 'transparent' : 'var(--paper)',
      }"
      role="presentation"
      aria-hidden="true"
    >
      <canvas ref="canvasRef" class="absolute inset-0 w-full h-full block" />
      <div
        class="relative z-10 pointer-events-none px-6"
        :style="signatureStyle"
      >
        <AlluraSignature
          :progress="writeProgress"
          width-class="w-[240px] sm:w-[370px] md:w-[420px]"
        />
      </div>
      <button
        type="button"
        class="absolute bottom-8 right-8 z-20 text-xs font-data tracking-wide text-[var(--ink-muted)] hover:text-[var(--ink)] transition-colors cursor-pointer bg-transparent border-0 py-2 px-3"
        @click="onHurry"
      >
        跳过开场
      </button>
    </div>
  </Teleport>
</template>
