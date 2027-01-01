<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { prefersReducedMotion } from '@/motion/lenis';

const props = defineProps<{ text: string }>();
const rootRef = ref<HTMLElement | null>(null);
const progress = ref(prefersReducedMotion() ? 1 : 0);
let rafId = 0;

const segments = computed(() => props.text.split(''));

function update() {
  if (prefersReducedMotion()) {
    progress.value = 1;
    return;
  }
  const el = rootRef.value;
  if (!el) return;
  const rect = el.getBoundingClientRect();
  const vh = window.innerHeight || 800;
  const raw = (vh * 0.85 - rect.top) / Math.max(180, rect.height + vh * 0.25);
  progress.value = Math.max(0, Math.min(1, raw));
}

function onScroll() {
  if (rafId) return;
  rafId = requestAnimationFrame(() => {
    rafId = 0;
    update();
  });
}

onMounted(() => {
  update();
  window.addEventListener('scroll', onScroll, { passive: true });
});
onBeforeUnmount(() => {
  cancelAnimationFrame(rafId);
  window.removeEventListener('scroll', onScroll);
});
</script>

<template>
  <p ref="rootRef" class="font-display text-[clamp(1.55rem,3.3vw,2.65rem)] leading-[1.48] tracking-tight m-0">
    <span
      v-for="(ch, i) in segments"
      :key="i"
      class="transition-opacity duration-200"
      :style="{
        opacity: progress >= i / Math.max(1, segments.length) ? 1 : 0.2,
      }"
    >
      {{ ch }}
    </span>
  </p>
</template>
