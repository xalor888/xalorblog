<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { prefersReducedMotion } from '@/motion/lenis';

const props = defineProps<{
  value: number;
  suffix?: string;
}>();

const rootRef = ref<HTMLElement | null>(null);
const active = ref(false);
let io: IntersectionObserver | null = null;

const chars = computed(() => String(Math.max(0, Math.floor(props.value))).split(''));

onMounted(() => {
  if (prefersReducedMotion()) {
    active.value = true;
    return;
  }
  io = new IntersectionObserver(
    (entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        active.value = true;
        io?.disconnect();
      }
    },
    { threshold: 0.25 },
  );
  if (rootRef.value) io.observe(rootRef.value);
});

onBeforeUnmount(() => io?.disconnect());
</script>

<template>
  <span ref="rootRef" class="inline-flex items-baseline tabular-nums font-display leading-none">
    <span
      v-for="(ch, i) in chars"
      :key="i"
      class="inline-block overflow-hidden h-[1.05em] relative"
      :aria-hidden="true"
    >
      <span
        class="flex flex-col transition-transform duration-900 [transition-timing-function:cubic-bezier(0.16,1,0.3,1)]"
        :style="{
          transform: active ? `translateY(-${Number(ch) * 10}%)` : 'translateY(0%)',
          transitionDelay: `${i * 55}ms`,
        }"
      >
        <span v-for="d in 10" :key="d" class="h-[1.05em] leading-[1.05em] block">
          {{ d - 1 }}
        </span>
      </span>
    </span>
    <span class="sr-only">{{ value }}</span>
    <span v-if="suffix" class="ml-1 text-[0.42em] font-sans text-[var(--ink-muted)]">{{ suffix }}</span>
  </span>
</template>
