<script setup lang="ts">
import { computed } from 'vue';

/**
 * 手写签名 Logo 标识（使用自托管 Allura 钢笔手写花体 + 朱砂句点）。
 * 支持随 scroll progress (0..1) 执行羽化墨迹书写显现与底线扫过动画。
 */
const props = withDefaults(
  defineProps<{
    text?: string;
    progress?: number;
    sizeClass?: string;
  }>(),
  {
    text: 'Xalor',
    progress: 1,
    sizeClass: 'text-[3.5rem] sm:text-[4.4rem]',
  },
);

const revealStyle = computed(() => {
  const p = Math.max(0, Math.min(1, props.progress));
  if (p >= 0.99) return {};
  const edge = p * 116;
  const grad = `linear-gradient(90deg, #000 ${Math.max(0, edge - 18).toFixed(1)}%, transparent ${Math.min(100, edge).toFixed(1)}%)`;
  return {
    maskImage: grad,
    WebkitMaskImage: grad,
    opacity: String(Math.min(1, p * 2.4).toFixed(3)),
  };
});
</script>

<template>
  <span
    class="inline-flex flex-col items-start select-none"
    :aria-label="text"
  >
    <span
      class="font-logo not-italic font-normal leading-[1.08] tracking-normal text-[var(--ink)] transition-all duration-300 pl-[0.04em] pr-[0.14em] py-[0.06em]"
      :class="sizeClass"
      :style="revealStyle"
    >
      {{ text }}<span class="font-display text-[0.72em] text-[var(--seal)] not-italic font-normal ml-[0.04em]">.</span>
    </span>
    <span
      aria-hidden="true"
      class="block h-[1.5px] bg-[var(--ink)]/25 mt-1 rounded-full transition-all duration-300"
      :style="{ width: `${Math.round(Math.max(0, Math.min(1, progress)) * 72)}%` }"
    />
  </span>
</template>
