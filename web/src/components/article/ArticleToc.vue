<script setup lang="ts">
import type { TocItem } from '@/utils/markdown';

defineProps<{
  items: TocItem[];
  activeId?: string;
}>();

function jump(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
</script>

<template>
  <nav v-if="items.length" class="hidden lg:block sticky top-24 max-h-[70svh] overflow-y-auto pr-2" aria-label="文章目录">
    <p class="text-xs font-medium text-[var(--ink-muted)] mb-3 m-0">目录</p>
    <ul class="space-y-1.5 m-0 p-0 list-none border-l border-[var(--rule)]">
      <li v-for="item in items" :key="item.id">
        <button
          type="button"
          class="w-full text-left py-1 pr-2 text-xs leading-snug bg-transparent border-0 border-l-2 -ml-px transition-colors cursor-pointer"
          :class="[
            item.level === 3 ? 'pl-5' : 'pl-3',
            activeId === item.id
              ? 'border-[var(--seal)] text-[var(--ink)] font-medium'
              : 'border-transparent text-[var(--ink-muted)] hover:text-[var(--ink)]',
          ]"
          @click="jump(item.id)"
        >
          {{ item.text }}
        </button>
      </li>
    </ul>
  </nav>
</template>
