<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { articleApi } from '@/api';
import { formatShortDate, isCanceledError } from '@/utils/format';
import XSkeleton from '@/components/ui/XSkeleton.vue';
import XErrorState from '@/components/ui/XErrorState.vue';
import XEmptyState from '@/components/ui/XEmptyState.vue';

const items = ref<Array<Record<string, unknown>>>([]);
const loading = ref(true);
const error = ref('');

const grouped = computed(() => {
  const map = new Map<string, Array<Record<string, unknown>>>();
  for (const a of items.value) {
    const year = String(a.published_at || a.created_at || '').slice(0, 4) || '未归档';
    if (!map.has(year)) map.set(year, []);
    map.get(year)!.push(a);
  }
  return [...map.entries()].sort((a, b) => b[0].localeCompare(a[0]));
});

async function load() {
  loading.value = true;
  error.value = '';
  try {
    const res = await articleApi.archive();
    items.value = Array.isArray(res) ? res : [];
  } catch (e) {
    if (isCanceledError(e)) return;
    error.value = (e as Error).message || '归档加载失败';
  } finally {
    loading.value = false;
  }
}

onMounted(load);
</script>

<template>
  <section class="editorial-container py-14 sm:py-20 max-w-3xl">
    <div class="pb-6 border-b border-[var(--rule-strong)]">
      <h1 class="section-heading">归档</h1>
      <p class="mt-2 text-sm text-[var(--ink-muted)] m-0">按年份整理的全部公开文章（{{ items.length }} 篇）。</p>
    </div>

    <XSkeleton v-if="loading" :rows="6" height="48px" class="mt-6" />
    <XErrorState v-else-if="error" :message="error" class="mt-6" @retry="load" />
    <XEmptyState v-else-if="!items.length" title="还没有归档文章" description="文章发布后会按年份排列在这里。" class="mt-6" />
    <div v-else class="mt-10 space-y-12 border-l border-[var(--rule)] pl-6 sm:pl-8 ml-2">
      <div v-for="[year, list] in grouped" :key="year" class="relative">
        <span
          aria-hidden="true"
          class="absolute -left-[29px] sm:-left-[37px] top-3 w-2.5 h-2.5 rounded-full bg-[var(--seal)] ring-4 ring-[var(--paper)]"
        />
        <h2 class="font-display text-3xl font-normal text-[var(--ink)] pb-2 border-b border-[var(--rule)] flex items-baseline justify-between">
          <span>{{ year }}</span>
          <span class="font-data text-xs text-[var(--ink-muted)]">{{ list.length }} 篇</span>
        </h2>
        <ul class="divide-y divide-[var(--rule)] p-0 m-0 list-none">
          <li v-for="a in list" :key="String(a.id)">
            <router-link :to="`/article/${encodeURIComponent(String(a.slug))}`" class="prose-list-row">
              <span class="prose-list-title">{{ a.title }}</span>
              <span class="prose-list-meta">{{ formatShortDate(a.published_at as string) }}</span>
            </router-link>
          </li>
        </ul>
      </div>
    </div>
  </section>
</template>
