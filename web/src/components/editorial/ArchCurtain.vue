<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { buildArchPath } from '@/motion/archTransition';

const props = withDefaults(
  defineProps<{
    fill?: string;
    bg?: string;
  }>(),
  { fill: 'var(--obsidian)', bg: 'transparent' },
);

const rootRef = ref<HTMLElement | null>(null);
const lift = ref(0.85);
let rafId = 0;

const pathD = computed(() => buildArchPath(1000, 120, lift.value));

function update() {
  const el = rootRef.value;
  if (!el) return;
  const rect = el.getBoundingClientRect();
  const vh = window.innerHeight || 800;
  const p = Math.max(0, Math.min(1, (vh - rect.top) / (vh * 0.7)));
  lift.value = 0.25 + p * 0.72;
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
  <div ref="rootRef" class="arch-horizon" :style="{ background: bg }" aria-hidden="true">
    <svg viewBox="0 0 1000 120" preserveAspectRatio="none">
      <path :d="pathD" :fill="props.fill" />
    </svg>
  </div>
</template>
