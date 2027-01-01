<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { mountCustomCursor } from '@/motion/cursor';

const dotRef = ref<HTMLElement | null>(null);
let cleanup: (() => void) | null = null;

onMounted(() => {
  if (dotRef.value) cleanup = mountCustomCursor(dotRef.value);
});

onBeforeUnmount(() => {
  cleanup?.();
});
</script>

<template>
  <div
    ref="dotRef"
    aria-hidden="true"
    class="fixed top-0 left-0 z-[200] w-2 h-2 rounded-full pointer-events-none opacity-0 transition-opacity duration-200 bg-[var(--ink)] mix-blend-difference"
  />
</template>
