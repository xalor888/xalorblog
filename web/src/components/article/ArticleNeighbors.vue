<script setup lang="ts">
import { ArrowLeft, ArrowRight } from 'lucide-vue-next';

defineProps<{
  prev: Record<string, unknown> | null;
  next: Record<string, unknown> | null;
}>();
</script>

<template>
  <nav v-if="prev || next" class="grid sm:grid-cols-2 gap-4 py-8 border-b border-[var(--rule)]" aria-label="上下篇">
    <router-link
      v-if="prev"
      :to="`/article/${encodeURIComponent(String(prev.slug))}`"
      class="group p-4 rounded-[var(--r-md)] border border-[var(--rule)] hover:border-[var(--rule-strong)] no-underline transition-colors"
    >
      <span class="inline-flex items-center gap-1 text-xs text-[var(--ink-muted)]">
        <ArrowLeft class="w-3.5 h-3.5" /> 上一篇
      </span>
      <p class="mt-1.5 font-display text-base text-[var(--ink)] group-hover:text-[var(--seal)] transition-colors m-0 line-clamp-1">
        {{ prev.title }}
      </p>
    </router-link>
    <div v-else />

    <router-link
      v-if="next"
      :to="`/article/${encodeURIComponent(String(next.slug))}`"
      class="group p-4 rounded-[var(--r-md)] border border-[var(--rule)] hover:border-[var(--rule-strong)] no-underline text-right transition-colors"
    >
      <span class="inline-flex items-center gap-1 text-xs text-[var(--ink-muted)] justify-end w-full">
        下一篇 <ArrowRight class="w-3.5 h-3.5" />
      </span>
      <p class="mt-1.5 font-display text-base text-[var(--ink)] group-hover:text-[var(--seal)] transition-colors m-0 line-clamp-1">
        {{ next.title }}
      </p>
    </router-link>
  </nav>
</template>
