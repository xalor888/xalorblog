<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { Trash2 } from 'lucide-vue-next';
import { articleApi } from '@/api';
import { clearBookmarks, listBookmarks, pruneStaleRefs, type SavedArticleRef } from '@/utils/localStorageSets';
import { formatShortDate } from '@/utils/format';
import XEmptyState from '@/components/ui/XEmptyState.vue';

const items = ref<SavedArticleRef[]>(listBookmarks());

async function syncStale() {
  if (!items.value.length) return;
  try {
    const archive = await articleApi.archive();
    const valid = new Set(archive.map((a) => String(a.slug)));
    items.value = pruneStaleRefs('bookmarks', valid);
  } catch { /* ignore */ }
}

function clearAll() {
  clearBookmarks();
  items.value = [];
}

onMounted(syncStale);
</script>

<template>
  <section class="editorial-container py-14 sm:py-20 max-w-3xl">
    <div class="pb-6 border-b border-[var(--rule-strong)] flex items-baseline justify-between gap-4">
      <h1 class="section-heading">收藏</h1>
      <button v-if="items.length" type="button" class="btn-ghost !text-xs" @click="clearAll">
        <Trash2 class="w-3.5 h-3.5" /> 清空
      </button>
    </div>

    <XEmptyState v-if="!items.length" title="还没有收藏文章" description="阅读时点击收藏，内容保存在本地浏览器。" class="mt-8" />
    <ul v-else class="divide-y divide-[var(--rule)] p-0 m-0 list-none mt-4">
      <li v-for="item in items" :key="item.slug">
        <router-link :to="`/article/${encodeURIComponent(item.slug)}`" class="prose-list-row">
          <span class="prose-list-title">{{ item.title }}</span>
          <span class="prose-list-meta">{{ formatShortDate(new Date(item.savedAt)) }}</span>
        </router-link>
      </li>
    </ul>
  </section>
</template>
