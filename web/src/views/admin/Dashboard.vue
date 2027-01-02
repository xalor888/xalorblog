<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { formatNumber } from '@xalor/shared';
import { statsApi } from '@/api';
import { adminHref } from '@/utils/adminPath';
import { isCanceledError } from '@/utils/format';
import TrafficChart from '@/components/admin/TrafficChart.vue';
import XSkeleton from '@/components/ui/XSkeleton.vue';
import XErrorState from '@/components/ui/XErrorState.vue';

const data = ref<Record<string, unknown> | null>(null);
const days = ref(14);
const loading = ref(true);
const error = ref('');
let reqId = 0;

async function load() {
  const currentReq = ++reqId;
  loading.value = true;
  error.value = '';
  try {
    const res = await statsApi.dashboard(days.value);
    if (currentReq !== reqId) return;
    data.value = res;
  } catch (e) {
    if (currentReq !== reqId || isCanceledError(e)) return;
    error.value = (e as Error).message || '仪表盘数据加载失败';
    data.value = null; // 绝不伪造 0 指标
  } finally {
    if (currentReq === reqId) loading.value = false;
  }
}

onMounted(load);
</script>

<template>
  <div class="space-y-8">
    <div class="flex flex-wrap items-center justify-between gap-4">
      <h1 class="font-display text-2xl sm:text-3xl font-normal">概览</h1>
      <div class="flex items-center gap-2">
        <button
          v-for="d in [7, 14, 30]"
          :key="d"
          type="button"
          class="btn-ghost !py-1.5 !px-3 !text-xs"
          :class="{ '!bg-[var(--ink)] !text-[var(--paper)] !border-[var(--ink)]': days === d }"
          @click="days = d; load()"
        >
          近 {{ d }} 天
        </button>
      </div>
    </div>

    <XSkeleton v-if="loading" :rows="3" height="84px" />
    <XErrorState v-else-if="error" :message="error" @retry="load" />
    <template v-else-if="data">
      <div class="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div
          v-for="card in [
            { label: '已发布文章', value: formatNumber((data.totals as any)?.articles ?? 0), to: adminHref('articles') },
            { label: '已发布手记', value: formatNumber((data.totals as any)?.notes ?? 0), to: adminHref('notes') },
            { label: '待审评论', value: formatNumber((data.pending as any)?.comments ?? 0), to: adminHref('comments') },
            { label: '待审留言 / 友链', value: `${formatNumber((data.pending as any)?.messages ?? 0)} / ${formatNumber((data.pending as any)?.links ?? 0)}`, to: adminHref('messages') },
          ]"
          :key="card.label"
          class="p-5 rounded-[var(--r-md)] bg-[var(--paper-raised)] shadow-[var(--shadow-sheet)]"
        >
          <div class="text-xs text-[var(--ink-muted)]">{{ card.label }}</div>
          <router-link :to="card.to" class="mt-2 block font-display text-3xl font-normal text-[var(--ink)] no-underline hover:text-[var(--seal)] tabular-nums">
            {{ card.value ?? '—' }}
          </router-link>
        </div>
      </div>

      <section class="p-6 rounded-[var(--r-md)] bg-[var(--paper-raised)] shadow-[var(--shadow-sheet)]">
        <h2 class="font-display text-lg font-normal mb-4">访问趋势</h2>
        <TrafficChart :series="((data.visits || data.trend || []) as any[])" />
      </section>
    </template>
  </div>
</template>
