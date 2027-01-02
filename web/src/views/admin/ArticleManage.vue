<script setup lang="ts">
import { computed, h, onMounted, ref } from 'vue';
import { RouterLink, useRouter } from 'vue-router';
import type { ColumnDef } from '@tanstack/vue-table';
import { formatNumber } from '@xalor/shared';
import { Plus, MoreHorizontal, Copy, Trash2, Edit3, Check, FileMinus } from 'lucide-vue-next';
import { toast } from 'vue-sonner';
import { articleApi, categoryApi } from '@/api';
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
const categories = ref<Array<Record<string, unknown>>>([]);
const total = ref(0);
const page = ref(1);
const pageSize = 15;
const status = ref('');
const categoryId = ref('');
const keyword = ref('');
const loading = ref(true);
const error = ref('');
let reqId = 0;

const statusOptions = [
  { value: '', label: '全部状态' },
  { value: 'published', label: '已发布' },
  { value: 'draft', label: '草稿' },
];

const categoryOptions = computed(() => [
  { value: '', label: '全部分类' },
  { value: '0', label: '未分类' },
  ...categories.value.map((c) => ({ value: String(c.id), label: String(c.name) })),
]);

async function load(p = 1) {
  const current = ++reqId;
  loading.value = true;
  error.value = '';
  try {
    const res = await articleApi.adminList({
      page: p,
      pageSize,
      ...(keyword.value.trim() ? { keyword: keyword.value.trim() } : {}),
      ...(status.value ? { status: status.value } : {}),
      ...(categoryId.value !== '' ? { category_id: categoryId.value } : {}),
    });
    if (current !== reqId) return;
    items.value = Array.isArray(res?.items) ? res.items : [];
    total.value = Number(res?.total || 0);
    page.value = p;
  } catch (e) {
    if (current !== reqId || isCanceledError(e)) return;
    error.value = (e as Error).message || '文章列表加载失败';
  } finally {
    if (current === reqId) loading.value = false;
  }
}

async function onDuplicate(id: number) {
  try {
    await articleApi.duplicate(id);
    toast.success('已复制为草稿');
    await load(page.value);
  } catch { /* handled */ }
}

async function onRemove(id: number) {
  if (!(await askConfirm({ title: '删除文章', message: '确认删除这篇文章吗？删除后无法恢复。', destructive: true }))) return;
  try {
    await articleApi.remove(id);
    toast.success('已删除');
    await load(page.value);
  } catch { /* handled */ }
}

async function onBatchDelete(rows: Array<Record<string, unknown>>, clear: () => void) {
  const ids = rows.map((r) => Number(r.id)).filter(Boolean);
  if (!ids.length) return;
  if (!(await askConfirm({ title: '批量删除文章', message: `确认删除选中的 ${ids.length} 篇文章吗？无法恢复。`, destructive: true }))) return;
  try {
    await articleApi.batchDelete(ids);
    toast.success(`已删除 ${ids.length} 篇`);
    clear();
    await load(1);
  } catch { /* handled */ }
}

async function onBatchStatus(rows: Array<Record<string, unknown>>, action: 'publish' | 'draft', clear: () => void) {
  const ids = rows.map((r) => Number(r.id)).filter(Boolean);
  if (!ids.length) return;
  try {
    await articleApi.batchUpdate(ids, action);
    toast.success(action === 'publish' ? `已发布 ${ids.length} 篇` : `已转草稿 ${ids.length} 篇`);
    clear();
    await load(page.value);
  } catch { /* handled */ }
}

const columns: ColumnDef<Record<string, unknown>, any>[] = [
  {
    accessorKey: 'title',
    header: '标题',
    cell: ({ row }) =>
      h(
        RouterLink,
        {
          to: adminHref(`articles/${row.original.id}`),
          class: 'font-medium text-[var(--ink)] hover:text-[var(--seal)] no-underline line-clamp-1 min-w-[200px] block',
        },
        () => String(row.original.title || '（无标题）'),
      ),
  },
  {
    accessorKey: 'status',
    header: '状态',
    cell: ({ row }) =>
      h(
        UiBadge,
        { variant: row.original.status === 'published' ? 'ok' : 'neutral' },
        () => (row.original.status === 'published' ? '已发布' : '草稿'),
      ),
  },
  {
    accessorKey: 'category_name',
    header: '分类',
    cell: ({ row }) => h('span', { class: 'text-xs text-[var(--ink-muted)]' }, String(row.original.category_name || '未分类')),
  },
  {
    accessorKey: 'views',
    header: '浏览',
    cell: ({ row }) => h('span', { class: 'font-data text-xs tabular-nums' }, formatNumber(row.original.views || 0)),
  },
  {
    id: 'time',
    accessorFn: (r) => String(r.published_at || r.created_at || ''),
    header: '时间',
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
            { label: '编辑', icon: Edit3, onSelect: () => router.push(adminHref(`articles/${row.original.id}`)) },
            { label: '复制为草稿', icon: Copy, onSelect: () => onDuplicate(Number(row.original.id)) },
            { separator: true },
            { label: '删除', icon: Trash2, danger: true, onSelect: () => onRemove(Number(row.original.id)) },
          ],
        },
        {
          default: () =>
            h(
              UiButton,
              { variant: 'ghost', size: 'icon', 'aria-label': '文章操作' },
              () => h(MoreHorizontal, { class: 'w-4 h-4' }),
            ),
        },
      ),
  },
];

onMounted(async () => {
  categories.value = await categoryApi.list().catch(() => []);
  await load(1);
});
</script>

<template>
  <div class="space-y-6">
    <div class="flex flex-wrap items-center justify-between gap-4">
      <div class="flex items-baseline gap-2.5">
        <h1 class="font-display text-2xl sm:text-3xl font-normal tracking-tight">文章管理</h1>
        <span class="font-data text-xs text-[var(--ink-muted)] tabular-nums">{{ total }} 篇</span>
      </div>
      <router-link :to="adminHref('articles/new')" class="no-underline">
        <UiButton size="sm"><Plus class="w-4 h-4" /> 新建文章</UiButton>
      </router-link>
    </div>

    <XErrorState v-if="error" :message="error" @retry="load(page)" />
    <DataTable
      v-else
      :data="items"
      :columns="columns"
      :loading="loading"
      selectable
      empty-text="没有匹配的文章"
      :server-pagination="{ page, pageSize, total }"
      @page-change="load"
    >
      <template #toolbar>
        <form class="flex flex-wrap items-center gap-2.5" @submit.prevent="load(1)">
          <input
            v-model="keyword"
            type="search"
            class="field-input !h-9 w-full sm:w-56 !text-sm"
            placeholder="搜索标题…"
            aria-label="搜索文章标题"
          />
          <UiSelect v-model="status" :options="statusOptions" class="!w-[120px]" aria-label="按状态筛选" @update:model-value="load(1)" />
          <UiSelect v-model="categoryId" :options="categoryOptions" class="!w-[136px]" aria-label="按分类筛选" @update:model-value="load(1)" />
          <UiButton type="submit" variant="outline" size="sm" class="!h-9">查询</UiButton>
        </form>
      </template>

      <template #batch-actions="{ rows, clear }">
        <UiButton variant="secondary" size="sm" @click="onBatchStatus(rows, 'publish', clear)">
          <Check class="w-3.5 h-3.5" /> 批量发布
        </UiButton>
        <UiButton variant="secondary" size="sm" @click="onBatchStatus(rows, 'draft', clear)">
          <FileMinus class="w-3.5 h-3.5" /> 转为草稿
        </UiButton>
        <UiButton variant="seal" size="sm" @click="onBatchDelete(rows, clear)">
          <Trash2 class="w-3.5 h-3.5" /> 批量删除
        </UiButton>
      </template>
    </DataTable>
  </div>
</template>
