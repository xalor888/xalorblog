<script setup lang="ts">
import { computed } from 'vue';
import { ALLURA_WORDMARK_VIEWBOX, ALLURA_XALOR_GLYPHS } from './alluraPaths';

/**
 * 基于 @fontsource/allura 真实矢量轮廓提取的逐笔钢笔手写签名。
 * - stroke-dashoffset 沿真实字形轮廓依次书写（X -> a -> l -> o -> r -> .）；
 * - 笔锋滑过后同步晕染实心墨色；
 * - 句点为琥珀朱砂印色，收笔时轻弹落点。
 */
const props = withDefaults(
  defineProps<{
    progress?: number;
    widthClass?: string;
  }>(),
  {
    progress: 1,
    widthClass: 'w-[240px] sm:w-[360px]',
  },
);

// 每个字母的书写时间片（按笔画复杂度分配，呈现真实运笔节奏）
const SCHEDULE: Array<{ start: number; end: number; fillStart: number; fillEnd: number }> = [
  { start: 0.00, end: 0.30, fillStart: 0.14, fillEnd: 0.38 }, // X
  { start: 0.22, end: 0.46, fillStart: 0.32, fillEnd: 0.54 }, // a
  { start: 0.39, end: 0.58, fillStart: 0.47, fillEnd: 0.66 }, // l
  { start: 0.51, end: 0.72, fillStart: 0.60, fillEnd: 0.79 }, // o
  { start: 0.65, end: 0.85, fillStart: 0.74, fillEnd: 0.91 }, // r
  { start: 0.83, end: 0.97, fillStart: 0.86, fillEnd: 0.99 }, // .
];

function easeOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 1 - (1 - c) ** 3;
}

const glyphStates = computed(() => {
  const p = Math.max(0, Math.min(1, props.progress));
  return ALLURA_XALOR_GLYPHS.map((g, i) => {
    const s = SCHEDULE[i] || SCHEDULE[SCHEDULE.length - 1];
    const strokeT = easeOutCubic((p - s.start) / Math.max(0.01, s.end - s.start));
    const fillT = easeOutCubic((p - s.fillStart) / Math.max(0.01, s.fillEnd - s.fillStart));
    return {
      ...g,
      strokeOffset: (1 - strokeT).toFixed(4),
      strokeOpacity: p < s.start ? 0 : g.isSeal ? fillT : Math.max(0.18, 1 - fillT * 0.82),
      fillOpacity: fillT.toFixed(4),
    };
  });
});

const underlineScale = computed(() => easeOutCubic((props.progress - 0.68) / 0.32));
</script>

<template>
  <span class="inline-flex flex-col items-start select-none" role="img" aria-label="Xalor.">
    <svg
      :viewBox="ALLURA_WORDMARK_VIEWBOX"
      fill="none"
      class="block h-auto overflow-visible"
      :class="widthClass"
      aria-hidden="true"
    >
      <g v-for="g in glyphStates" :key="g.char">
        <path
          :d="g.d"
          pathLength="1"
          :stroke="g.isSeal ? 'var(--seal)' : 'var(--ink)'"
          :stroke-width="g.isSeal ? 20 : 17"
          stroke-linecap="round"
          stroke-linejoin="round"
          stroke-dasharray="1"
          :stroke-dashoffset="g.strokeOffset"
          :stroke-opacity="g.strokeOpacity"
          :fill="g.isSeal ? 'var(--seal)' : 'var(--ink)'"
          :fill-opacity="g.fillOpacity"
        />
      </g>
    </svg>
    <span
      aria-hidden="true"
      class="block h-[1.5px] bg-[var(--ink)]/30 mt-2 rounded-full origin-left w-[94%]"
      :style="{ transform: `scaleX(${underlineScale.toFixed(4)})` }"
    />
  </span>
</template>
