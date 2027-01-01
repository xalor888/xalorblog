<script setup lang="ts">
withDefaults(
  defineProps<{
    rows?: number;
    height?: string;
  }>(),
  { rows: 3, height: '68px' },
);
</script>

<template>
  <div class="space-y-3" aria-busy="true" aria-label="内容加载中">
    <div
      v-for="i in rows"
      :key="i"
      class="rounded-[var(--r-md)] bg-[var(--paper-wash)] animate-pulse"
      :style="{ height }"
    />
  </div>
</template>
