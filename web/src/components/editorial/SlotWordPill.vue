<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { prefersReducedMotion } from '@/motion/lenis';

const props = withDefaults(
  defineProps<{
    words: string[];
    intervalMs?: number;
  }>(),
  { intervalMs: 3000 },
);

const idx = ref(0);
let timer: ReturnType<typeof setInterval> | null = null;

onMounted(() => {
  if (prefersReducedMotion() || props.words.length <= 1) return;
  timer = setInterval(() => {
    idx.value = (idx.value + 1) % props.words.length;
  }, props.intervalMs);
});

onBeforeUnmount(() => {
  if (timer) clearInterval(timer);
});
</script>

<template>
  <!-- 纯粹排印底部细线轮换，无廉价小胶囊外框 -->
  <span class="inline-grid align-[-0.2em] overflow-hidden h-[1.24em] min-w-[2.1em] border-b border-[var(--seal)]/55 text-[var(--seal)] px-0.5 text-center">
    <Transition
      mode="out-in"
      enter-active-class="transition-all duration-280 [transition-timing-function:cubic-bezier(0.16,1,0.3,1)]"
      leave-active-class="transition-all duration-180 [transition-timing-function:cubic-bezier(0.65,0,0.35,1)]"
      enter-from-class="translate-y-[70%] opacity-0"
      leave-to-class="-translate-y-[70%] opacity-0"
    >
      <span :key="words[idx]" class="block leading-[1.18] whitespace-nowrap">
        {{ words[idx] }}
      </span>
    </Transition>
  </span>
</template>
