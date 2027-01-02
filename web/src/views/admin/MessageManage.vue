<script setup lang="ts">
import { h, onMounted, ref } from 'vue';
import type { ColumnDef } from '@tanstack/vue-table';
import { Check, Reply, Trash2, MoreHorizontal } from 'lucide-vue-next';
import { toast } from 'vue-sonner';
import { messageApi } from '@/api';
import { isCanceledError } from '@/utils/format';
import { askConfirm } from '@/utils/confirm';
import { formatShortDate } from '@/utils/format';
import XDialog from '@/components/ui/XDialog.vue';
import XErrorState from '@/components/ui/XErrorState.vue';
import DataTable from '@/components/admin/ui/DataTable.vue';
import UiBadge from '@/components/admin/ui/UiBadge.vue';
import UiButton from '@/components/admin/ui/UiButton.vue';
import UiDropdownMenu from '@/components/admin/ui/UiDropdownMenu.vue';

const items = ref<Array<Record<string, unknown>>>([]);
const total = ref(0);
const page = ref(1);
const pageSize = 20;
const loading = ref(true);
const error = ref('');
const replyOpen = ref(false);
const replyTargetId = ref<number | null>(null);
const replyText = ref('');
const savingReply = ref(false);
const statusLabel: Record<string, string> = { approved: '已通过', pending: '待审', rejected: '已拒绝' };

async function load(p = 1) {
  loading.value = true;
  error.value = '';
  try {
    const res = await messageApi.adminList({ page: p, pageSize });
    items.value = Array.isArray(res?.items) ? res.items : [];
    total.value = Number(res?.total || items.value.length);
    page.value = p;
  } catch (e) {
    if (isCanceledError(e)) return;
    error.value = (e as Error).message || '留言列表加载失败';
  } finally {
    loading.value = false;
  }
}

async function setStatus(id: number, s: string) {
  try {
    await messageApi.updateStatus(id, s);
    toast.success('已更新');
    await load(page.value);
  } catch { /* handled */ }
}

async function approveAll() {
  try {
    const res = await messageApi.approveAll();
    toast.success(`已放行 ${res.affected} 条待审留言`);
    await load(1);
  } catch { /* handled */ }
}

function openReply(m: Record<string, unknown>) {
  replyTargetId.value = Number(m.id);
  replyText.value = String(m.reply || '');
  replyOpen.value = true;
}

async function saveReply() {
  if (!replyTargetId.value || savingReply.value) return;
  savingReply.value = true;
  try {
    await messageApi.reply(replyTargetId.value, replyText.value.trim());
    toast.success('已回复');
    replyOpen.value = false;
    await load(page.value);
  } catch { /* handled */ } finally {
    savingReply.value = false;
  }
}

async function remove(id: number) {
  if (!(await askConfirm({ title: '删除留言', message: '确认删除这条留言吗？', destructive: true }))) return;
  try {
    await messageApi.remove(id);
    toast.success('已删除');
    await load(page.value);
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
    header: '留言 / 回复',
    enableSorting: false,
    cell: ({ row }) => {
      const reason = String(row.original.ai_reason || '').trim();
      return h('div', { class: 'max-w-md space-y-1 text-xs' }, [
        h('div', { class: 'text-[var(--ink-soft)] line-clamp-2' }, String(row.original.content || '')),
        row.original.reply ? h('div', { class: 'text-[var(--seal)] line-clamp-1' }, `站长回复：${row.original.reply}`) : null,
        reason ? h('span', { class: 'inline-block font-data text-[10px] text-[var(--ink-muted)] bg-[var(--paper-wash)] px-1.5 py-0.5 rounded' }, reason.startsWith('AI') ? reason : `AI · ${reason}`) : null,
      ]);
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
            { label: '回复', icon: Reply, onSelect: () => openReply(row.original) },
            ...(row.original.status !== 'approved' ? [{ label: '通过', icon: Check, onSelect: () => setStatus(Number(row.original.id), 'approved') }] : []),
            { separator: true },
            { label: '删除', icon: Trash2, danger: true, onSelect: () => remove(Number(row.original.id)) },
          ],
        },
        { default: () => h(UiButton, { variant: 'ghost', size: 'icon', 'aria-label': '留言操作' }, () => h(MoreHorizontal, { class: 'w-4 h-4' })) },
      ),
  },
];

onMounted(() => load(1));
</script>

<template>
  <div class="space-y-6">
    <div class="flex flex-wrap items-center justify-between gap-4">
      <div class="flex items-baseline gap-2.5">
        <h1 class="font-display text-2xl sm:text-3xl font-normal tracking-tight">留言审核</h1>
        <span class="font-data text-xs text-[var(--ink-muted)] tabular-nums">{{ total }} 条</span>
      </div>
      <UiButton variant="outline" size="sm" @click="approveAll"><Check class="w-4 h-4" /> 全部放行</UiButton>
    </div>

    <XErrorState v-if="error" :message="error" @retry="load(page)" />
    <DataTable
      v-else
      :data="items"
      :columns="columns"
      :loading="loading"
      searchable
      search-placeholder="搜索昵称或留言…"
      empty-text="暂无留言记录"
      :server-pagination="{ page, pageSize, total }"
      @page-change="load"
    />

    <XDialog v-model:open="replyOpen" title="回复留言">
      <form class="space-y-4" @submit.prevent="saveReply">
        <textarea v-model="replyText" rows="4" class="field-textarea" placeholder="写下站长回复…" />
        <div class="flex justify-end gap-2">
          <UiButton variant="outline" @click="replyOpen = false">取消</UiButton>
          <UiButton type="submit" :disabled="savingReply">{{ savingReply ? '保存中…' : '保存回复' }}</UiButton>
        </div>
      </form>
    </XDialog>
  </div>
</template>
