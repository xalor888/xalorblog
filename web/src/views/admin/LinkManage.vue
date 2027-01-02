<script setup lang="ts">
import { h, onMounted, ref } from 'vue';
import type { ColumnDef } from '@tanstack/vue-table';
import { Check, X as XIcon, Trash2, MoreHorizontal, ArrowUpRight } from 'lucide-vue-next';
import { toast } from 'vue-sonner';
import { linkApi } from '@/api';
import { isCanceledError } from '@/utils/format';
import { askConfirm } from '@/utils/confirm';
import { safeHttpUrl } from '@/utils/format';
import DataTable from '@/components/admin/ui/DataTable.vue';
import UiBadge from '@/components/admin/ui/UiBadge.vue';
import UiButton from '@/components/admin/ui/UiButton.vue';
import UiDropdownMenu from '@/components/admin/ui/UiDropdownMenu.vue';
import XErrorState from '@/components/ui/XErrorState.vue';

const items = ref<Array<Record<string, unknown>>>([]);
const loading = ref(true);
const error = ref('');
const statusLabel: Record<string, string> = { approved: '已通过', pending: '待审', rejected: '已拒绝' };

async function load() {
  loading.value = true;
  error.value = '';
  try {
    const res = await linkApi.adminList({ page: 1, pageSize: 100 });
    items.value = Array.isArray(res?.items) ? res.items : [];
  } catch (e) {
    if (isCanceledError(e)) return;
    error.value = (e as Error).message || '友链列表加载失败';
  } finally {
    loading.value = false;
  }
}

async function setStatus(id: number, status: string) {
  try {
    await linkApi.updateStatus(id, { status });
    toast.success('已更新');
    await load();
  } catch { /* handled */ }
}

async function approveAll() {
  try {
    const res = await linkApi.approveAll();
    toast.success(`已放行 ${res.affected} 条友链`);
    await load();
  } catch { /* handled */ }
}

async function remove(id: number) {
  if (!(await askConfirm({ title: '删除友链', message: '确认删除这条友链吗？', destructive: true }))) return;
  try {
    await linkApi.remove(id);
    toast.success('已删除');
    await load();
  } catch { /* handled */ }
}

const columns: ColumnDef<Record<string, unknown>, any>[] = [
  {
    accessorKey: 'name',
    header: '站点',
    cell: ({ row }) => h('span', { class: 'font-medium text-[var(--ink)]' }, String(row.original.name || '')),
  },
  {
    accessorKey: 'url',
    header: '链接',
    enableSorting: false,
    cell: ({ row }) => {
      const href = safeHttpUrl(row.original.url);
      if (!href) return h('span', { class: 'text-xs text-[var(--ink-muted)]' }, String(row.original.url || '—'));
      return h(
        'a',
        { href, target: '_blank', rel: 'noopener noreferrer', class: 'inline-flex items-center gap-1 font-data text-xs text-[var(--ink-soft)] hover:text-[var(--seal)] no-underline truncate max-w-xs' },
        [String(row.original.url), h(ArrowUpRight, { class: 'w-3 h-3 shrink-0' })],
      );
    },
  },
  {
    accessorKey: 'status',
    header: '状态',
    cell: ({ row }) => {
      const s = String(row.original.status || '');
      return h(UiBadge, { variant: s === 'approved' ? 'ok' : s === 'pending' ? 'warn' : 'danger' }, () => statusLabel[s] || s);
    },
  },
  {
    id: 'actions',
    enableSorting: false,
    meta: { align: 'right' },
    header: '操作',
    cell: ({ row }) =>
      h(
        UiDropdownMenu,
        {
          items: [
            ...(row.original.status !== 'approved' ? [{ label: '通过', icon: Check, onSelect: () => setStatus(Number(row.original.id), 'approved') }] : []),
            ...(row.original.status !== 'rejected' ? [{ label: '拒绝', icon: XIcon, onSelect: () => setStatus(Number(row.original.id), 'rejected') }] : []),
            { separator: true },
            { label: '删除', icon: Trash2, danger: true, onSelect: () => remove(Number(row.original.id)) },
          ],
        },
        { default: () => h(UiButton, { variant: 'ghost', size: 'icon', 'aria-label': '友链操作' }, () => h(MoreHorizontal, { class: 'w-4 h-4' })) },
      ),
  },
];

onMounted(load);
</script>

<template>
  <div class="space-y-6">
    <div class="flex flex-wrap items-center justify-between gap-4">
      <div class="flex items-baseline gap-2.5">
        <h1 class="font-display text-2xl sm:text-3xl font-normal tracking-tight">友链管理</h1>
        <span class="font-data text-xs text-[var(--ink-muted)] tabular-nums">{{ items.length }} 条</span>
      </div>
      <UiButton variant="outline" size="sm" @click="approveAll"><Check class="w-4 h-4" /> 全部放行</UiButton>
    </div>

    <XErrorState v-if="error" :message="error" @retry="load" />
    <DataTable v-else :data="items" :columns="columns" :loading="loading" searchable search-placeholder="搜索站点名称…" empty-text="暂无友链申请" />
  </div>
</template>
