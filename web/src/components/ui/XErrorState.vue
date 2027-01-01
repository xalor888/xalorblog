<script setup lang="ts">
import { RotateCcw } from 'lucide-vue-next';

defineProps<{
  title?: string;
  message: string;
}>();
const emit = defineEmits<{ (e: 'retry'): void }>();
</script>

<template>
  <div
    role="alert"
    class="py-10 px-6 text-center rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper-wash)]"
  >
    <p class="font-display text-lg text-[var(--ink)]">{{ title || '加载失败' }}</p>
    <p class="mt-2 text-sm text-[var(--ink-soft)] max-w-md mx-auto">{{ message }}</p>
    <button type="button" class="btn-ghost mt-5" @click="emit('retry')">
      <RotateCcw class="w-4 h-4" />
      <span>重试</span>
    </button>
  </div>
</template>
