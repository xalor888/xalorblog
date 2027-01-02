<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { tagApi } from '@/api';
import { isCanceledError } from '@/utils/format';
import XSkeleton from '@/components/ui/XSkeleton.vue';
import XErrorState from '@/components/ui/XErrorState.vue';
import XEmptyState from '@/components/ui/XEmptyState.vue';

const tags = ref<Array<Record<string, unknown>>>([]);
const loading = ref(true);
const error = ref('');

const sortedTags = computed(() =>
  [...tags.value].sort((a, b) => Number(b.article_count ?? b.count ?? 0) - Number(a.article_count ?? a.count ?? 0)),
);

async function load() {
  loading.value = true;
  error.value = '';
  try {
    const res = await tagApi.list();
    tags.value = Array.isArray(res) ? res : [];
  } catch (e) {
    if (isCanceledError(e)) return;
    error.value = (e as Error).message || '标签加载失败';
  } finally {
    loading.value = false;
  }
}

onMounted(load);
</script>

<template>
  <section class="editorial-container py-14 sm:py-20 max-w-3xl">
    <div class="pb-6 border-b border-[var(--rule-strong)]">
      <h1 class="section-heading">标签</h1>
    </div>

    <XSkeleton v-if="loading" :rows="3" height="54px" class="mt-6" />
    <XErrorState v-else-if="error" :message="error" class="mt-6" @retry="load" />
    <XEmptyState v-else-if="!tags.length" title="暂无标签" class="mt-6" />
    <div v-else class="mt-8 flex flex-wrap gap-3">
      <router-link
        v-for="t in sortedTags"
        :key="String(t.id)"
        :to="`/articles?tag=${encodeURIComponent(String(t.slug))}`"
        class="inline-flex items-baseline gap-2 px-4 py-2 rounded-full border border-[var(--rule-strong)] bg-[var(--paper-raised)] text-[var(--ink)] hover:border-[var(--seal)] hover:text-[var(--seal)] transition-colors no-underline"
        :class="Number(t.article_count ?? t.count ?? 0) === 0 ? 'opacity-55 hover:opacity-100' : ''"
      >
        <span class="font-display text-base">{{ t.name }}</span>
        <span class="font-data text-xs text-[var(--ink-muted)]">{{ t.article_count ?? t.count ?? 0 }}</span>
      </router-link>
    </div>
  </section>
</template>
