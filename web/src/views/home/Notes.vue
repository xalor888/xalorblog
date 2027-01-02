<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { noteApi } from '@/api';
import { isCanceledError } from '@/utils/format';
import NoteCard from '@/components/home/NoteCard.vue';
import XSkeleton from '@/components/ui/XSkeleton.vue';
import XErrorState from '@/components/ui/XErrorState.vue';
import XEmptyState from '@/components/ui/XEmptyState.vue';

const items = ref<Array<Record<string, unknown>>>([]);
const total = ref(0);
const page = ref(1);
const pageSize = 12;
const loading = ref(true);
const error = ref('');

async function load(p = 1) {
  loading.value = true;
  error.value = '';
  try {
    const res = await noteApi.list({ page: p, pageSize });
    items.value = Array.isArray(res?.items) ? res.items : [];
    total.value = Number(res?.total || 0);
    page.value = p;
  } catch (e) {
    if (isCanceledError(e)) return;
    error.value = (e as Error).message || '手记列表加载失败';
  } finally {
    loading.value = false;
  }
}

onMounted(() => load(1));
</script>

<template>
  <section class="editorial-container py-14 sm:py-20">
    <div class="pb-6 border-b border-[var(--rule-strong)]">
      <h1 class="section-heading">手记</h1>
      <p class="mt-2 text-sm text-[var(--ink-muted)] m-0">零碎想法、现场切片与未成篇的记录。</p>
    </div>

    <div class="mt-6">
      <XSkeleton v-if="loading" :rows="5" height="92px" />
      <XErrorState v-else-if="error" :message="error" @retry="load(page)" />
      <XEmptyState v-else-if="!items.length" title="还没有手记" description="过段时间再来看看吧。" />
      <template v-else>
        <NoteCard v-for="n in items" :key="String(n.id)" :note="n as never" />
        <div v-if="total > pageSize" class="mt-10 flex items-center justify-between text-sm">
          <button type="button" class="btn-ghost" :disabled="page <= 1" @click="load(page - 1)">上一页</button>
          <span class="font-data text-xs text-[var(--ink-muted)]">第 {{ page }} / {{ Math.ceil(total / pageSize) }} 页</span>
          <button type="button" class="btn-ghost" :disabled="page * pageSize >= total" @click="load(page + 1)">下一页</button>
        </div>
      </template>
    </div>
  </section>
</template>
