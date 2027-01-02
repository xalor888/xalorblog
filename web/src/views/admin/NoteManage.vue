<script setup lang="ts">
import { h, onMounted, ref } from 'vue';
import { RouterLink, useRouter } from 'vue-router';
import type { ColumnDef } from '@tanstack/vue-table';
import { Plus, MoreHorizontal, Edit3, Trash2, Check, FileMinus } from 'lucide-vue-next';
import { toast } from 'vue-sonner';
import { noteApi } from '@/api';
import { isCanceledError } from '@/utils/format';
import { askConfirm } from '@/utils/confirm';
import { adminHref } from '@/utils/adminPath';
import { formatShortDate } from '@/utils/format';
import DataTable from '@/components/admin/ui/DataTable.vue';
import UiSelect from '@/components/admin/ui/UiSelect.vue';
import UiBadge from '@/components/admin/ui/UiBadge.vue';
import UiButton from '@/components/admin/ui/UiButton.vue';
import UiDropdownMenu from '@/components/admin/ui/UiDropdownMenu.vue';
import XErrorState from '@/components/ui/XErrorState.vue';

const router = useRouter();
const items = ref<Array<Record<string, unknown>>>([]);
const total = ref(0);
const page = ref(1);
const pageSize = 15;
const status = ref('');
const loading = ref(true);
const error = ref('');
let reqId = 0;

const statusOptions = [
  { value: '', label: '全部状态' },
  { value: 'published', label: '已发布' },
  { value: 'draft', label: '草稿' },
];

async function load(p = 1) {
  const current = ++reqId;
  loading.value = true;
  error.value = '';
  try {
    const res = await noteApi.adminList({ page: p, pageSize, ...(status.value ? { status: status.value } : {}) });
    if (current !== reqId) return;
    items.value = Array.isArray(res?.items) ? res.items : [];
    total.value = Number(res?.total || 0);
    page.value = p;
  } catch (e) {
    if (current !== reqId || isCanceledError(e)) return;
    error.value = (e as Error).message || '手记列表加载失败';
  } finally {
    if (current === reqId) loading.value = false;
  }
}

async function onRemove(id: number) {
  if (!(await askConfirm({ title: '删除手记', message: '确认删除这条手记吗？删除后无法恢复。', destructive: true }))) return;
  try {
    await noteApi.remove(id);
    toast.success('已删除');
    await load(page.value);
  } catch { /* handled */ }
}

async function onBatchDelete(rows: Array<Record<string, unknown>>, clear: () => void) {
  const ids = rows.map((r) => Number(r.id)).filter(Boolean);
  if (!ids.length) return;
  if (!(await askConfirm({ title: '批量删除手记', message: `确认删除选中的 ${ids.length} 条手记吗？`, destructive: true }))) return;
  try {
    await noteApi.batchDelete(ids);
    toast.success(`已删除 ${ids.length} 条`);
    clear();
    await load(1);
  } catch { /* handled */ }
}

async function onBatchStatus(rows: Array<Record<string, unknown>>, action: 'publish' | 'draft', clear: () => void) {
  const ids = rows.map((r) => Number(r.id)).filter(Boolean);
  if (!ids.length) return;
  try {
    await noteApi.batchUpdate(ids, action);
    toast.success(action === 'publish' ? `已发布 ${ids.length} 条` : `已转草稿 ${ids.length} 条`);
    clear();
    await load(page.value);
  } catch { /* handled */ }
}

const columns: ColumnDef<Record<string, unknown>, any>[] = [
  {
    accessorKey: 'excerpt',
    header: '摘要',
    cell: ({ row }) =>
      h(
        RouterLink,
        {
          to: adminHref(`notes/${row.original.id}`),
          class: 'text-[var(--ink)] hover:text-[var(--seal)] no-underline line-clamp-1 min-w-[220px] block',
        },
        () => String(row.original.excerpt || '（无正文）'),
      ),
  },
  {
    accessorKey: 'status',
    header: '状态',
    cell: ({ row }) =>
      h(UiBadge, { variant: row.original.status === 'published' ? 'ok' : 'neutral' }, () => (row.original.status === 'published' ? '已发布' : '草稿')),
  },
  {
    id: 'mood',
    header: '心情 / 地点',
    enableSorting: false,
    cell: ({ row }) =>
      h('span', { class: 'text-xs text-[var(--ink-muted)]' }, [row.original.mood, row.original.location].filter(Boolean).join(' · ') || '—'),
  },
  {
    id: 'time',
    accessorFn: (r) => String(r.published_at || r.created_at || ''),
    header: '发布时间',
    cell: ({ row }) =>
      h('span', { class: 'font-data text-xs text-[var(--ink-muted)] whitespace-nowrap' }, formatShortDate((row.original.published_at || row.original.created_at) as string)),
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
            { label: '编辑', icon: Edit3, onSelect: () => router.push(adminHref(`notes/${row.original.id}`)) },
            { separator: true },
            { label: '删除', icon: Trash2, danger: true, onSelect: () => onRemove(Number(row.original.id)) },
          ],
        },
        {
          default: () => h(UiButton, { variant: 'ghost', size: 'icon', 'aria-label': '手记操作' }, () => h(MoreHorizontal, { class: 'w-4 h-4' })),
        },
      ),
  },
];

onMounted(() => load(1));
</script>

<template>
  <div class="space-y-6">
    <div class="flex flex-wrap items-center justify-between gap-4">
      <div class="flex items-baseline gap-2.5">
        <h1 class="font-display text-2xl sm:text-3xl font-normal tracking-tight">手记管理</h1>
        <span class="font-data text-xs text-[var(--ink-muted)] tabular-nums">{{ total }} 条</span>
      </div>
      <router-link :to="adminHref('notes/new')" class="no-underline">
        <UiButton size="sm"><Plus class="w-4 h-4" /> 新建手记</UiButton>
      </router-link>
    </div>

    <XErrorState v-if="error" :message="error" @retry="load(page)" />
    <DataTable
      v-else
      :data="items"
      :columns="columns"
      :loading="loading"
      selectable
      empty-text="暂无手记"
      :server-pagination="{ page, pageSize, total }"
      @page-change="load"
    >
      <template #toolbar>
        <UiSelect v-model="status" :options="statusOptions" class="!w-[126px]" aria-label="筛选手记状态" @update:model-value="load(1)" />
      </template>

      <template #batch-actions="{ rows, clear }">
        <UiButton variant="secondary" size="sm" @click="onBatchStatus(rows, 'publish', clear)"><Check class="w-3.5 h-3.5" /> 批量发布</UiButton>
        <UiButton variant="secondary" size="sm" @click="onBatchStatus(rows, 'draft', clear)"><FileMinus class="w-3.5 h-3.5" /> 转草稿</UiButton>
        <UiButton variant="seal" size="sm" @click="onBatchDelete(rows, clear)"><Trash2 class="w-3.5 h-3.5" /> 批量删除</UiButton>
      </template>
    </DataTable>
  </div>
</template>
