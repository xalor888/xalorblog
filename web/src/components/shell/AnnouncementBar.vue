<script setup lang="ts">
import { ref } from 'vue';
import { X } from 'lucide-vue-next';

const props = defineProps<{ text?: string }>();
const dismissed = ref(false);
</script>

<template>
  <div
    v-if="props.text && !dismissed"
    class="border-b border-[var(--rule)] bg-[var(--paper-wash)] text-[var(--ink-soft)] text-xs sm:text-sm"
    role="status"
  >
    <div class="editorial-wide py-2 flex items-center justify-between gap-4">
      <p class="m-0 truncate">{{ props.text }}</p>
      <button
        type="button"
        class="shrink-0 inline-flex items-center justify-center w-8 h-8 rounded-full hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer bg-transparent border-0 text-[var(--ink-muted)] hover:text-[var(--ink)] transition-colors"
        aria-label="关闭公告"
        @click="dismissed = true"
      >
        <X class="w-3.5 h-3.5" />
      </button>
    </div>
  </div>
</template>
