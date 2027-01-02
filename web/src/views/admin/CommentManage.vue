<script setup lang="ts">
import { h, onMounted, ref } from 'vue';
import type { ColumnDef } from '@tanstack/vue-table';
import { Check, Sparkles, X as XIcon, Trash2, MoreHorizontal } from 'lucide-vue-next';
import { toast } from 'vue-sonner';
import { aiApi, commentApi } from '@/api';
import { isCanceledError } from '@/utils/format';
import { askConfirm } from '@/utils/confirm';
import { formatShortDate } from '@/utils/format';
import DataTable from '@/components/admin/ui/DataTable.vue';
import UiBadge from '@/components/admin/ui/UiBadge.vue';
import UiButton from '@/components/admin/ui/UiButton.vue';
import UiTabs from '@/components/admin/ui/UiTabs.vue';
import UiDropdownMenu from '@/components/admin/ui/UiDropdownMenu.vue';
import XErrorState from '@/components/ui/XErrorState.vue';

const items = ref<Array<Record<string, unknown>>>([]);
const total = ref(0);
const page = ref(1);
const pageSize = 20;
const status = ref('');
const loading = ref(true);
const error = ref('');
const statusLabel: Record<string, string> = { approved: '已通过', pending: '待审', rejected: '已拒绝' };
const statusTabs = [
  { value: '', label: '全部' },
  { value: 'pending', label: '待审' },
  { value: 'approved', label: '已通过' },
  { value: 'rejected', label: '已拒绝' },
];

async function load(p = 1) {
  loading.value = true;
  error.value = '';
  try {
    const res = await commentApi.adminList({ page: p, pageSize, ...(status.value ? { status: status.value } : {}) });
    items.value = Array.isArray(res?.items) ? res.items : [];
    total.value = Number(res?.total || items.value.length);
    page.value = p;
  } catch (e) {
    if (isCanceledError(e)) return;
    error.value = (e as Error).message || '评论列表加载失败';
  } finally {
    loading.value = false;
  }
}

async function setStatus(id: number, s: string) {
  try {
    await commentApi.updateStatus(id, s);
    toast.success('已更新');
    await load(page.value);
  } catch { /* handled */ }
}

const aiChecking = ref(false);

async function runAiReview() {
  if (aiChecking.value) return;
  aiChecking.value = true;
  try {
    const res = await aiApi.runPendingModeration(false);
    toast.success(`AI 复核完成：${res.checked} 条（通过 ${res.approved} / 待审 ${res.pending} / 拒绝 ${res.rejected}）`);
    await load(1);
  } catch { /* handled */ } finally {
    aiChecking.value = false;
  }
}

async function approveAll() {
  try {
    const res = await commentApi.approveAll();
    toast.success(`已放行 ${res.affected} 条待审评论`);
    await load(1);
  } catch { /* handled */ }
}

async function remove(id: number) {
  if (!(await askConfirm({ title: '删除评论', message: '确认删除这条评论吗？', destructive: true }))) return;
  try {
    await commentApi.remove(id);
    toast.success('已删除');
    await load(page.value);
  } catch { /* handled */ }
}

async function batchStatus(rows: Array<Record<string, unknown>>, next: string, clear: () => void) {
  const ids = rows.map((r) => Number(r.id)).filter(Boolean);
  if (!ids.length) return;
  try {
    await commentApi.batchStatus(ids, next);
    toast.success(`已更新 ${ids.length} 条评论`);
    clear();
    await load(page.value);
  } catch { /* handled */ }
}

async function batchDelete(rows: Array<Record<string, unknown>>, clear: () => void) {
  const ids = rows.map((r) => Number(r.id)).filter(Boolean);
  if (!ids.length) return;
  if (!(await askConfirm({ title: '批量删除评论', message: `确认删除选中的 ${ids.length} 条评论吗？`, destructive: true }))) return;
  try {
    await commentApi.batchDelete(ids);
    toast.success(`已删除 ${ids.length} 条`);
    clear();
    await load(1);
  } catch { /* handled */ }
}

const columns: ColumnDef<Record<string, unknown>, any>[] = [
  {
    accessorKey: 'nickname',
    header: '昵称',
    cell: ({ row }) => h('span', { class: 'font-medium text-[var(--ink)] whitespace-nowrap' }, String(row.original.nickname || '')),
  },
  {
    accessorKey: 'content',
    header: '内容',
    enableSorting: false,
    cell: ({ row }) => {
      const reason = String(row.original.ai_reason || '').trim();
      return h('div', { class: 'max-w-md space-y-1 text-xs' }, [
        h('span', { class: 'text-[var(--ink-soft)] line-clamp-2 block' }, String(row.original.content || '')),
        reason ? h('span', { class: 'inline-block font-data text-[10px] text-[var(--ink-muted)] bg-[var(--paper-wash)] px-1.5 py-0.5 rounded' }, reason.startsWith('AI') ? reason : `AI · ${reason}`) : null,
      ]);
    },
  },
  {
    accessorKey: 'status',
    header: '状态',
    cell: ({ row }) => {
      const s = String(row.original.status || '');
      const variant = s === 'approved' ? 'ok' : s === 'pending' ? 'warn' : 'danger';
      return h(UiBadge, { variant }, () => statusLabel[s] || s);
    },
  },
  {
    id: 'time',
    accessorFn: (r) => String(r.created_at || ''),
    header: '时间',
    cell: ({ row }) => h('span', { class: 'font-data text-xs text-[var(--ink-muted)] whitespace-nowrap' }, formatShortDate(row.original.created_at as string)),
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
        { default: () => h(UiButton, { variant: 'ghost', size: 'icon', 'aria-label': '评论操作' }, () => h(MoreHorizontal, { class: 'w-4 h-4' })) },
      ),
  },
];

onMounted(() => load(1));
</script>

<template>
  <div class="space-y-6">
    <div class="flex flex-wrap items-center justify-between gap-4">
      <div class="flex items-baseline gap-2.5">
        <h1 class="font-display text-2xl sm:text-3xl font-normal tracking-tight">评论审核</h1>
        <span class="font-data text-xs text-[var(--ink-muted)] tabular-nums">{{ total }} 条</span>
      </div>
      <div class="flex items-center gap-2">
        <UiButton variant="outline" size="sm" :disabled="aiChecking" @click="runAiReview">
          <Sparkles class="w-4 h-4 text-[var(--seal)]" /> {{ aiChecking ? '复核中…' : 'AI 复核待审' }}
        </UiButton>
        <UiButton variant="outline" size="sm" @click="approveAll"><Check class="w-4 h-4" /> 全部放行</UiButton>
      </div>
    </div>

    <XErrorState v-if="error" :message="error" @retry="load(page)" />
    <DataTable
      v-else
      :data="items"
      :columns="columns"
      :loading="loading"
      selectable
      empty-text="暂无评论记录"
      :server-pagination="{ page, pageSize, total }"
      @page-change="load"
    >
      <template #toolbar>
        <UiTabs v-model="status" :items="statusTabs" @update:model-value="load(1)" />
      </template>
      <template #batch-actions="{ rows, clear }">
        <UiButton variant="secondary" size="sm" @click="batchStatus(rows, 'approved', clear)"><Check class="w-3.5 h-3.5" /> 批量通过</UiButton>
        <UiButton variant="secondary" size="sm" @click="batchStatus(rows, 'rejected', clear)"><XIcon class="w-3.5 h-3.5" /> 批量拒绝</UiButton>
        <UiButton variant="seal" size="sm" @click="batchDelete(rows, clear)"><Trash2 class="w-3.5 h-3.5" /> 批量删除</UiButton>
      </template>
    </DataTable>
  </div>
</template>
