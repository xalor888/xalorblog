<script setup lang="ts">
/**
 * 改编自开源组件 vuepont/ai-elements-vue (Shimmer)，改用纯 CSS 动画零额外依赖。
 */
withDefaults(
  defineProps<{
    text?: string;
    class?: string;
  }>(),
  { text: '思考中…' },
);
</script>

<template>
  <span class="ai-shimmer inline-block text-xs font-medium select-none" :class="$props.class">
    <slot>{{ text }}</slot>
  </span>
</template>

<style scoped>
.ai-shimmer {
  background: linear-gradient(
    90deg,
    var(--ink-muted) 0%,
    var(--ink-muted) 35%,
    var(--ink) 50%,
    var(--ink-muted) 65%,
    var(--ink-muted) 100%
  );
  background-size: 260% 100%;
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
  animation: ai-shimmer-sweep 1.8s linear infinite;
}
@keyframes ai-shimmer-sweep {
  from { background-position: 130% center; }
  to { background-position: -30% center; }
}
@media (prefers-reduced-motion: reduce) {
  .ai-shimmer {
    animation: none;
    color: var(--ink-muted);
    background: none;
  }
}
</style>
