<script setup lang="ts">
import { computed } from 'vue';

/**
 * 手写签名 Logo 标识（自托管 Allura 钢笔花体 + 朱砂句点）。
 * 柔和淡入，避免首帧或长页截图出现半截裁剪与多余下划线。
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
  return {
    opacity: String(Math.max(0.45, Math.min(1, p)).toFixed(3)),
  };
});
</script>

<template>
  <span
    class="inline-flex items-baseline select-none"
    :aria-label="text"
  >
    <span
      class="font-logo not-italic font-normal leading-[1.08] tracking-normal text-[var(--ink)] transition-opacity duration-500 pl-[0.04em] pr-[0.12em] py-[0.04em]"
      :class="sizeClass"
      :style="revealStyle"
    >
      {{ text }}<span class="font-display text-[0.72em] text-[var(--seal)] not-italic font-normal ml-[0.04em]">.</span>
    </span>
  </span>
</template>
