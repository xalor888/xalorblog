<script setup lang="ts">
import { computed } from 'vue';
import { SIGNATURE_STROKES, SIGNATURE_VIEWBOX } from '@/motion/signatureData';

/**
 * 单笔钢笔手写签名动画（纤细、流畅、无中空描边感）。
 * 按运笔顺序以 pathLength="1" 依次绘出 X → a → l → o → r → 朱砂句点。
 */
const props = withDefaults(
  defineProps<{
    progress?: number;
    widthClass?: string;
  }>(),
  {
    progress: 1,
    widthClass: 'w-[250px] sm:w-[340px] md:w-[380px]',
  },
);

function easeInOutQuad(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c < 0.5 ? 2 * c * c : 1 - (-2 * c + 2) ** 2 / 2;
}

const strokes = computed(() => {
  const p = Math.max(0, Math.min(1, props.progress));
  return SIGNATURE_STROKES.map((s) => {
    const raw = (p - s.start) / Math.max(0.01, s.end - s.start);
    const drawn = easeInOutQuad(raw);
    return {
      ...s,
      offset: (1 - drawn).toFixed(4),
      opacity: p < s.start ? '0' : s.isSeal ? String(Math.min(1, drawn * 1.4).toFixed(3)) : '1',
    };
  });
});
</script>

<template>
  <span class="inline-flex items-center justify-center select-none" role="img" aria-label="Xalor.">
    <svg
      :viewBox="SIGNATURE_VIEWBOX"
      fill="none"
      class="block h-auto overflow-visible"
      :class="widthClass"
      aria-hidden="true"
    >
      <path
        v-for="(s, i) in strokes"
        :key="i"
        :d="s.d"
        pathLength="1"
        :stroke="s.isSeal ? 'var(--seal)' : 'var(--ink)'"
        :stroke-width="s.width"
        stroke-linecap="round"
        stroke-linejoin="round"
        stroke-dasharray="1"
        :stroke-dashoffset="s.offset"
        :stroke-opacity="s.opacity"
      />
    </svg>
  </span>
</template>
