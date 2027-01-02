<script setup lang="ts">
import { onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { articleApi } from '@/api';
import { useSiteStore } from '@/stores/site';
import { isCanceledError } from '@/utils/format';
import ArticleCard from '@/components/article/ArticleCard.vue';
import XSkeleton from '@/components/ui/XSkeleton.vue';
import XErrorState from '@/components/ui/XErrorState.vue';
import XEmptyState from '@/components/ui/XEmptyState.vue';

const route = useRoute();
const router = useRouter();
const site = useSiteStore();

const items = ref<Array<Record<string, unknown>>>([]);
const total = ref(0);
const page = ref(1);
const pageSize = 12;
const loading = ref(true);
const error = ref('');
const keyword = ref(String(route.query.keyword || ''));
const category = ref(String(route.query.category || ''));
const tag = ref(String(route.query.tag || ''));
let reqId = 0;

async function load(p = 1) {
  const currentReq = ++reqId;
  loading.value = true;
  error.value = '';
  try {
    const res = await articleApi.list({
      page: p,
      pageSize,
      ...(keyword.value.trim() ? { keyword: keyword.value.trim() } : {}),
      ...(category.value ? { category: category.value } : {}),
      ...(tag.value ? { tag: tag.value } : {}),
    });
    if (currentReq !== reqId) return;
    items.value = Array.isArray(res?.items) ? res.items : [];
    total.value = Number(res?.total || 0);
    page.value = p;
  } catch (e) {
    if (currentReq !== reqId || isCanceledError(e)) return;
    error.value = (e as Error).message || '文章列表加载失败';
  } finally {
    if (currentReq === reqId) loading.value = false;
  }
}

function applyFilter() {
  router.replace({
    query: {
      ...(keyword.value.trim() ? { keyword: keyword.value.trim() } : {}),
      ...(category.value ? { category: category.value } : {}),
      ...(tag.value ? { tag: tag.value } : {}),
    },
  });
}

watch(
  () => route.query,
  (q) => {
    keyword.value = String(q.keyword || '');
    category.value = String(q.category || '');
    tag.value = String(q.tag || '');
    void load(1);
  },
);
onMounted(() => load(1));
</script>

<template>
  <section class="editorial-container py-14 sm:py-20">
    <div class="pb-6 border-b border-[var(--rule-strong)]">
      <h1 class="section-heading">文章</h1>
      <p class="mt-2 text-sm text-[var(--ink-muted)] m-0">
        共 {{ total }} 篇
        <span v-if="tag">· 标签：{{ tag }}</span>
      </p>
    </div>

    <form class="mt-6 flex flex-wrap items-center gap-3" @submit.prevent="applyFilter">
      <input v-model="keyword" type="search" class="field-input max-w-xs" placeholder="搜索标题或摘要…" aria-label="搜索文章" />
      <select v-model="category" class="field-select max-w-[180px]" aria-label="按分类筛选" @change="applyFilter">
        <option value="">全部分类</option>
        <option v-for="c in site.categories" :key="String(c.id)" :value="String(c.slug)">{{ c.name }}</option>
      </select>
      <button type="submit" class="btn-ink">筛选</button>
      <button
        v-if="keyword || category || tag"
        type="button"
        class="btn-ghost"
        @click="keyword = ''; category = ''; tag = ''; applyFilter();"
      >
        重置
      </button>
    </form>

    <div class="mt-6">
      <XSkeleton v-if="loading" :rows="5" height="96px" />
      <XErrorState v-else-if="error" :message="error" @retry="load(page)" />
      <XEmptyState v-else-if="!items.length" title="没有匹配的文章" description="试试调整关键词或清空筛选条件。" />
      <template v-else>
        <ArticleCard v-for="a in items" :key="String(a.id)" :article="a" />
        <div v-if="total > pageSize" class="mt-10 flex items-center justify-between text-sm">
          <button type="button" class="btn-ghost" :disabled="page <= 1" @click="load(page - 1)">上一页</button>
          <span class="font-data text-xs text-[var(--ink-muted)]">第 {{ page }} / {{ Math.ceil(total / pageSize) }} 页</span>
          <button type="button" class="btn-ghost" :disabled="page * pageSize >= total" @click="load(page + 1)">下一页</button>
        </div>
      </template>
    </div>
  </section>
</template>
