<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { prefersReducedMotion } from '@/motion/lenis';

withDefaults(
  defineProps<{
    lines: string[];
    tag?: 'h1' | 'h2' | 'h3' | 'span';
    delay?: number;
  }>(),
  { tag: 'h2', delay: 0 },
);

const rootRef = ref<HTMLElement | null>(null);
const shown = ref(false);
let io: IntersectionObserver | null = null;

onMounted(() => {
  if (prefersReducedMotion()) {
    shown.value = true;
    return;
  }
  io = new IntersectionObserver(
    (entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        shown.value = true;
        io?.disconnect();
      }
    },
    { threshold: 0.12 },
  );
  if (rootRef.value) io.observe(rootRef.value);
});

onBeforeUnmount(() => io?.disconnect());
</script>

<template>
  <component :is="tag" ref="rootRef" class="m-0">
    <span v-for="(line, i) in lines" :key="i" class="hl-mask">
      <span
        class="hl-line"
        :class="{ 'is-shown': shown }"
        :style="{ transitionDelay: `${delay + i * 95}ms` }"
      >
        {{ line }}
      </span>
    </span>
  </component>
</template>
