<script setup lang="ts">
import { Eye, Heart, Pin } from 'lucide-vue-next';
import { formatNumber } from '@xalor/shared';
import { cleanSummary, formatShortDate } from '@/utils/format';

defineProps<{
  article: Record<string, unknown>;
}>();
</script>

<template>
  <router-link
    :to="`/article/${encodeURIComponent(String(article.slug))}`"
    class="group block py-6 border-b border-[var(--rule)] no-underline"
  >
    <div class="flex flex-col sm:flex-row sm:items-start justify-between gap-5">
      <div class="min-w-0 flex-1">
        <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-data text-[var(--ink-muted)] mb-2">
          <time>{{ formatShortDate(article.published_at as string) }}</time>
          <span v-if="article.category_name">{{ article.category_name }}</span>
          <span v-if="article.is_top" class="inline-flex items-center gap-1 text-[var(--seal)]">
            <Pin class="w-3 h-3" /> 置顶
          </span>
        </div>
        <h3 class="font-display text-xl sm:text-2xl font-normal text-[var(--ink)] group-hover:text-[var(--seal)] transition-colors m-0 leading-snug [text-wrap:pretty]">
          {{ article.title }}
        </h3>
        <p v-if="article.summary" class="mt-2 text-sm text-[var(--ink-soft)] line-clamp-2 m-0 leading-relaxed">
          {{ cleanSummary(article.summary) }}
        </p>
        <div class="mt-3 flex items-center gap-4 text-xs font-data text-[var(--ink-muted)]">
          <span class="inline-flex items-center gap-1"><Eye class="w-3.5 h-3.5" /> {{ formatNumber(article.views || 0) }}</span>
          <span v-if="article.likes" class="inline-flex items-center gap-1"><Heart class="w-3.5 h-3.5" /> {{ article.likes }}</span>
        </div>
      </div>

      <img
        v-if="article.cover"
        :src="String(article.cover)"
        :alt="String(article.title)"
        class="w-full sm:w-44 h-40 sm:h-28 rounded-[var(--r-md)] object-cover shrink-0 bg-[var(--paper-wash)]"
        loading="lazy"
      />
    </div>
  </router-link>
</template>
