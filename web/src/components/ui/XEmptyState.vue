<script setup lang="ts">
defineProps<{
  title: string;
  description?: string;
}>();
</script>

<template>
  <div class="py-12 px-6 text-center rounded-[var(--r-md)] border border-dashed border-[var(--rule-strong)]">
    <p class="font-display text-lg text-[var(--ink)]">{{ title }}</p>
    <p v-if="description" class="mt-2 text-sm text-[var(--ink-muted)] max-w-md mx-auto">
      {{ description }}
    </p>
    <div v-if="$slots.default" class="mt-5">
      <slot />
    </div>
  </div>
</template>
