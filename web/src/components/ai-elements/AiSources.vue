<script setup lang="ts">
/**
 * 改编自开源组件 vuepont/ai-elements-vue (Sources / Source)，使用 Reka UI Collapsible。
 */
import { ref } from 'vue';
import { CollapsibleContent, CollapsibleRoot, CollapsibleTrigger } from 'reka-ui';
import { BookOpen, ChevronDown, ExternalLink, FileText } from 'lucide-vue-next';
import { safeHttpUrl } from '@/utils/format';

export interface AiCitation {
  kind?: 'article' | 'web';
  title: string;
  url?: string;
  slug?: string;
  snippet?: string;
}

defineProps<{ items: AiCitation[] }>();
const open = ref(true);

function resolveHref(c: AiCitation): string {
  if (c.slug) return `/index.html#/article/${encodeURIComponent(c.slug)}`;
  if (c.url && c.url.startsWith('/article/')) return `/index.html#${c.url}`;
  return safeHttpUrl(c.url || '') || '#';
}
</script>

<template>
  <CollapsibleRoot v-if="items.length" v-model:open="open" class="mt-3 pt-2.5 border-t border-[var(--rule)]">
    <CollapsibleTrigger
      class="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--ink-muted)] hover:text-[var(--ink)] bg-transparent border-0 p-0 cursor-pointer transition-colors"
    >
      <BookOpen class="w-3.5 h-3.5" />
      <span>参考来源（{{ items.length }}）</span>
      <ChevronDown class="w-3 h-3 transition-transform duration-200" :class="{ 'rotate-180': open }" />
    </CollapsibleTrigger>
    <CollapsibleContent class="mt-2 flex flex-wrap gap-1.5">
      <a
        v-for="(c, i) in items"
        :key="`${c.slug || c.url || i}`"
        :href="resolveHref(c)"
        :target="c.kind === 'web' ? '_blank' : undefined"
        :rel="c.kind === 'web' ? 'noopener noreferrer' : undefined"
        class="inline-flex items-center gap-1.5 max-w-full rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--paper-raised)] px-2.5 py-1 text-[11px] text-[var(--ink-soft)] hover:text-[var(--ink)] hover:border-[var(--seal)]/50 no-underline transition-colors"
        :title="c.snippet || c.title"
      >
        <ExternalLink v-if="c.kind === 'web'" class="w-3 h-3 shrink-0 text-[var(--ink-muted)]" />
        <FileText v-else class="w-3 h-3 shrink-0 text-[var(--seal)]" />
        <span class="truncate max-w-[200px]">{{ c.title }}</span>
      </a>
    </CollapsibleContent>
  </CollapsibleRoot>
</template>
