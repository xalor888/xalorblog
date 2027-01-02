<script setup lang="ts">
import { h, onMounted, ref } from 'vue';
import type { ColumnDef } from '@tanstack/vue-table';
import { Trash2 } from 'lucide-vue-next';
import { toast } from 'vue-sonner';
import { auditApi } from '@/api';
import { isCanceledError } from '@/utils/format';
import { askConfirm } from '@/utils/confirm';
import { formatShortDate } from '@/utils/format';
import DataTable from '@/components/admin/ui/DataTable.vue';
import UiButton from '@/components/admin/ui/UiButton.vue';
import XErrorState from '@/components/ui/XErrorState.vue';

const items = ref<Array<Record<string, unknown>>>([]);
const total = ref(0);
const page = ref(1);
const pageSize = 30;
const loading = ref(true);
const error = ref('');

async function load(p = 1) {
  loading.value = true;
  error.value = '';
  try {
    const res = await auditApi.list({ page: p, pageSize });
    items.value = Array.isArray(res?.items) ? res.items : [];
    total.value = Number(res?.total || items.value.length);
    page.value = p;
  } catch (e) {
    if (isCanceledError(e)) return;
    error.value = (e as Error).message || '审计日志加载失败';
  } finally {
    loading.value = false;
  }
}

async function clearAll() {
  if (!(await askConfirm({ title: '清空审计日志', message: '确认清空所有审计日志吗？此操作无法撤销。', destructive: true }))) return;
  try {
    await auditApi.clear();
    toast.success('已清空');
    await load(1);
  } catch { /* handled */ }
}

const columns: ColumnDef<Record<string, unknown>, any>[] = [
  {
    accessorKey: 'action',
    header: '操作',
    cell: ({ row }) => h('span', { class: 'font-data text-xs font-medium text-[var(--ink)]' }, String(row.original.action || '')),
  },
  {
    accessorKey: 'username',
    header: '操作者',
    cell: ({ row }) => h('span', { class: 'text-xs' }, String(row.original.username || '—')),
  },
  {
    accessorKey: 'detail',
    header: '详情',
    enableSorting: false,
    cell: ({ row }) => h('span', { class: 'text-xs text-[var(--ink-soft)] line-clamp-1 max-w-sm block' }, String(row.original.detail || '—')),
  },
  {
    accessorKey: 'ip',
    header: 'IP',
    cell: ({ row }) => h('span', { class: 'font-data text-xs text-[var(--ink-muted)]' }, String(row.original.ip || '—')),
  },
  {
    id: 'time',
    accessorFn: (r) => String(r.created_at || ''),
    header: '时间',
    cell: ({ row }) => h('span', { class: 'font-data text-xs text-[var(--ink-muted)] whitespace-nowrap' }, formatShortDate(row.original.created_at as string)),
  },
];

onMounted(() => load(1));
</script>

<template>
  <div class="space-y-6">
    <div class="flex flex-wrap items-center justify-between gap-4">
      <div class="flex items-baseline gap-2.5">
        <h1 class="font-display text-2xl sm:text-3xl font-normal tracking-tight">审计日志</h1>
        <span class="font-data text-xs text-[var(--ink-muted)] tabular-nums">{{ total }} 条</span>
      </div>
      <UiButton variant="destructive" size="sm" @click="clearAll"><Trash2 class="w-4 h-4" /> 清空日志</UiButton>
    </div>

    <XErrorState v-if="error" :message="error" @retry="load(page)" />
    <DataTable
      v-else
      :data="items"
      :columns="columns"
      :loading="loading"
      searchable
      search-placeholder="筛选操作或 IP…"
      empty-text="暂无审计记录"
      :server-pagination="{ page, pageSize, total }"
      @page-change="load"
    />
  </div>
</template>
