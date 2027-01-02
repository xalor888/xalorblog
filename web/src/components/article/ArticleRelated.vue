<script setup lang="ts">
import { formatShortDate } from '@/utils/format';

defineProps<{ items: Array<Record<string, unknown>> }>();
</script>

<template>
  <section v-if="items.length" class="py-8 border-b border-[var(--rule)]">
    <h2 class="font-display text-xl font-normal mb-4">相关阅读</h2>
    <ul class="divide-y divide-[var(--rule)] p-0 m-0 list-none">
      <li v-for="item in items" :key="String(item.id)">
        <router-link :to="`/article/${encodeURIComponent(String(item.slug))}`" class="flex items-baseline justify-between gap-4 py-3 no-underline group">
          <span class="text-sm text-[var(--ink)] group-hover:text-[var(--seal)] transition-colors truncate">
            {{ item.title }}
          </span>
          <span class="font-data text-xs text-[var(--ink-muted)] shrink-0">
            {{ formatShortDate(item.published_at as string) }}
          </span>
        </router-link>
      </li>
    </ul>
  </section>
</template>
