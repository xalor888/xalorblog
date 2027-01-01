<script setup lang="ts">
import { ref, watchEffect } from 'vue';
import { useSiteStore } from '@/stores/site';
import { renderMarkdown } from '@/utils/markdown';

const site = useSiteStore();
const html = ref('');

watchEffect(async () => {
  const raw = String(site.settings.about_content || '这里正在整理中。');
  const md = raw.replace(/^\s*#\s+关于[^\n]*\n+/, '');
  const rendered = await renderMarkdown(md);
  html.value = rendered.html;
});
</script>

<template>
  <article class="editorial-container py-14 sm:py-20 max-w-3xl">
    <div class="pb-6 border-b border-[var(--rule-strong)]">
      <h1 class="section-heading">关于</h1>
    </div>
    <div class="prose-article mt-8" v-html="html" />
  </article>
</template>
