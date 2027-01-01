<script setup lang="ts">
/**
 * 刊物级排印签名标识（取代手写硬编码 SVG，使用真实 Baskervville 斜体衬线字型 + 朱砂句点）。
 * 支持随 scroll progress (0..1) 执行柔和墨迹显现与底线扫过动画。
 */
withDefaults(
  defineProps<{
    text?: string;
    progress?: number;
    sizeClass?: string;
  }>(),
  {
    text: 'Xalor',
    progress: 1,
    sizeClass: 'text-[2.85rem] sm:text-[3.5rem]',
  },
);
</script>

<template>
  <span
    class="inline-flex flex-col items-start select-none"
    :aria-label="text"
  >
    <span
      class="font-display italic font-normal leading-none tracking-[-0.03em] text-[var(--ink)] transition-all duration-300"
      :class="sizeClass"
      :style="{
        clipPath: `inset(0 ${Math.max(0, (1 - progress) * 100).toFixed(1)}% 0 0)`,
      }"
    >
      {{ text }}<span class="text-[var(--seal)] not-italic font-normal ml-[0.02em]">.</span>
    </span>
    <span
      aria-hidden="true"
      class="block h-[1.5px] bg-[var(--ink)]/25 mt-2 rounded-full transition-all duration-300"
      :style="{ width: `${Math.round(Math.max(0, Math.min(1, progress)) * 72)}%` }"
    />
  </span>
</template>
