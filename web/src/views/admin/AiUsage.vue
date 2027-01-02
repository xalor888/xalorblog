<script setup lang="ts">
import { computed, h, onMounted, ref } from 'vue';
import type { ColumnDef } from '@tanstack/vue-table';
import { formatNumber } from '@xalor/shared';
import { aiApi } from '@/api';
import { formatShortDate, isCanceledError } from '@/utils/format';
import DataTable from '@/components/admin/ui/DataTable.vue';
import UiBadge from '@/components/admin/ui/UiBadge.vue';
import UiTabs from '@/components/admin/ui/UiTabs.vue';
import XSkeleton from '@/components/ui/XSkeleton.vue';
import XErrorState from '@/components/ui/XErrorState.vue';

interface UsageRow {
  id?: string | number;
  created_at?: string;
  date?: string;
  model?: string;
  action?: string;
  total_tokens?: number;
  tokens?: number;
  calls?: number;
  ok?: boolean;
  status?: string;
  duration_ms?: number;
  avg_ms?: number;
}

const data = ref<Record<string, unknown> | null>(null);
const days = ref('14');
const loading = ref(true);
const error = ref('');
let reqId = 0;

const dayTabs = [
  { value: '7', label: '近 7 天' },
  { value: '14', label: '近 14 天' },
  { value: '30', label: '近 30 天' },
];

const totals = computed(() => (data.value?.totals as Record<string, unknown>) || {});

const rows = computed<UsageRow[]>(() => {
  const raw = data.value?.list ?? data.value?.items ?? data.value?.rows ?? [];
  return Array.isArray(raw) ? (raw as UsageRow[]) : [];
});

const columns: ColumnDef<UsageRow, any>[] = [
  {
    id: 'time',
    header: '日期 / 时间',
    accessorFn: (r) => r.date || r.created_at || '',
    cell: ({ row }) =>
      h('span', { class: 'font-data text-xs text-[var(--ink-muted)] tabular-nums' }, formatShortDate(row.original.date || row.original.created_at || '') || '—'),
  },
  {
    accessorKey: 'model',
    header: '模型 / 动作',
    cell: ({ row }) => h('span', { class: 'font-mono text-xs' }, row.original.model || row.original.action || '—'),
  },
  {
    id: 'tokens',
    header: 'Tokens',
    accessorFn: (r) => Number(r.total_tokens ?? r.tokens ?? 0),
    cell: ({ row }) => h('span', { class: 'font-data text-xs tabular-nums' }, formatNumber(Number(row.original.total_tokens ?? row.original.tokens ?? 0))),
  },
  {
    id: 'ms',
    header: '耗时',
    accessorFn: (r) => Number(r.duration_ms ?? r.avg_ms ?? 0),
    cell: ({ row }) => h('span', { class: 'font-data text-xs text-[var(--ink-muted)] tabular-nums' }, `${formatNumber(Number(row.original.duration_ms ?? row.original.avg_ms ?? 0))} ms`),
  },
  {
    id: 'status',
    header: '状态',
    cell: ({ row }) => {
      const ok = row.original.ok !== false && row.original.status !== 'error';
      return h(UiBadge, { variant: ok ? 'ok' : 'danger' }, { default: () => (ok ? '成功' : '失败') });
    },
  },
];

async function load() {
  const currentReq = ++reqId;
  loading.value = true;
  error.value = '';
  try {
    const res = await aiApi.usage(Number(days.value) || 14);
    if (currentReq !== reqId) return;
    data.value = res;
  } catch (e) {
    if (currentReq !== reqId || isCanceledError(e)) return;
    error.value = (e as Error).message || 'AI 用量加载失败';
    data.value = null;
  } finally {
    if (currentReq === reqId) loading.value = false;
  }
}

function onDaysChange(v: string) {
  days.value = v;
  void load();
}

onMounted(load);
</script>

<template>
  <div class="space-y-6">
    <div class="flex flex-wrap items-center justify-between gap-4">
      <h1 class="font-display text-2xl sm:text-3xl font-normal">AI 用量</h1>
      <UiTabs :model-value="days" :items="dayTabs" variant="pill" @update:model-value="onDaysChange" />
    </div>

    <XSkeleton v-if="loading" :rows="2" height="84px" />
    <XErrorState v-else-if="error" :message="error" @retry="load" />
    <template v-else-if="data">
      <div class="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div class="p-5 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper-raised)]">
          <div class="text-xs text-[var(--ink-muted)]">请求次数</div>
          <div class="mt-2 font-display text-3xl tabular-nums">{{ formatNumber(Number(totals.calls ?? data.total_calls ?? 0)) }}</div>
        </div>
        <div class="p-5 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper-raised)]">
          <div class="text-xs text-[var(--ink-muted)]">总 Tokens</div>
          <div class="mt-2 font-display text-3xl tabular-nums">{{ formatNumber(Number(totals.total_tokens ?? data.total_tokens ?? 0)) }}</div>
        </div>
        <div class="p-5 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper-raised)]">
          <div class="text-xs text-[var(--ink-muted)]">成功次数</div>
          <div class="mt-2 font-display text-3xl tabular-nums">{{ formatNumber(Number(totals.ok_calls ?? 0)) }}</div>
        </div>
        <div class="p-5 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper-raised)]">
          <div class="text-xs text-[var(--ink-muted)]">平均耗时</div>
          <div class="mt-2 font-display text-3xl tabular-nums">{{ formatNumber(Number(totals.avg_ms ?? 0)) }} ms</div>
        </div>
      </div>

      <DataTable
        :data="rows"
        :columns="columns"
        searchable
        search-placeholder="筛选模型或记录…"
        empty-text="该时间范围内暂无调用明细"
      />
    </template>
  </div>
</template>
