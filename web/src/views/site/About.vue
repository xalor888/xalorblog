<script setup lang="ts">
import { ref, watch } from 'vue';
import { useSiteStore } from '@/stores/site';
import { renderMarkdown } from '@/utils/markdown';

const site = useSiteStore();
const html = ref('');
let renderSeq = 0;

watch(
  () => String(site.settings.about_content || '还没写自我介绍。'),
  async (raw) => {
    const seq = ++renderSeq;
    const md = raw.replace(/^\s*#\s+关于[^\n]*\n+/, '');
    try {
      const rendered = await renderMarkdown(md);
      if (seq === renderSeq) html.value = rendered.html;
    } catch {
      if (seq === renderSeq) html.value = '';
    }
  },
  { immediate: true },
);
</script>

<template>
  <article class="editorial-container py-14 sm:py-20 max-w-3xl">
    <div class="pb-6 border-b border-[var(--rule-strong)]">
      <h1 class="section-heading">关于</h1>
    </div>
    <div class="prose-article mt-8" v-html="html" />
  </article>
</template>
