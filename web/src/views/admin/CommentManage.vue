<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { Check, Trash2 } from 'lucide-vue-next';
import { toast } from 'vue-sonner';
import { commentApi } from '@/api';
import { askConfirm } from '@/utils/confirm';
import { formatShortDate } from '@/utils/format';

const statusLabel: Record<string, string> = { approved: '已通过', pending: '待审', rejected: '已拒绝' };

const items = ref<Array<Record<string, unknown>>>([]);
const status = ref('');

async function load() {
  const res = await commentApi.adminList({ page: 1, pageSize: 40, ...(status.value ? { status: status.value } : {}) });
  items.value = Array.isArray(res?.items) ? res.items : [];
}

async function setStatus(id: number, s: string) {
  await commentApi.updateStatus(id, s);
  toast.success('已更新');
  await load();
}

async function approveAll() {
  const res = await commentApi.approveAll();
  toast.success(`已放行 ${res.affected} 条待审评论`);
  await load();
}

async function remove(id: number) {
  if (!(await askConfirm({ title: '删除评论', message: '确认删除这条评论吗？', destructive: true }))) return;
  await commentApi.remove(id);
  toast.success('已删除');
  await load();
}

onMounted(load);
</script>

<template>
  <div class="space-y-6">
    <div class="flex flex-wrap items-center justify-between gap-4">
      <h1 class="font-display text-2xl sm:text-3xl font-normal">评论审核</h1>
      <div class="flex items-center gap-3">
        <select v-model="status" class="field-select max-w-[140px]" @change="load">
          <option value="">全部</option>
          <option value="pending">待审</option>
          <option value="approved">已通过</option>
          <option value="rejected">已拒绝</option>
        </select>
        <button type="button" class="btn-ghost" @click="approveAll"><Check class="w-4 h-4" /> 全部放行</button>
      </div>
    </div>

    <div class="admin-table-wrap">
      <table class="admin-table">
        <thead><tr><th>昵称</th><th>内容</th><th>状态</th><th>时间</th><th class="text-right">操作</th></tr></thead>
        <tbody>
          <tr v-for="c in items" :key="String(c.id)">
            <td class="whitespace-nowrap font-medium">{{ c.nickname }}</td>
            <td class="max-w-md text-xs text-[var(--ink-soft)]">{{ c.content }}</td>
            <td><span class="badge-soft" :class="c.status === 'approved' ? 'badge-ok' : c.status === 'pending' ? 'badge-warn' : 'badge-danger'">{{ statusLabel[String(c.status)] || c.status }}</span></td>
            <td class="font-data text-xs text-[var(--ink-muted)]">{{ formatShortDate(c.created_at as string) }}</td>
            <td class="text-right whitespace-nowrap space-x-1.5">
              <button v-if="c.status !== 'approved'" type="button" class="btn-ghost !py-1 !px-2 !text-xs" @click="setStatus(Number(c.id), 'approved')">通过</button>
              <button v-if="c.status !== 'rejected'" type="button" class="btn-ghost !py-1 !px-2 !text-xs" @click="setStatus(Number(c.id), 'rejected')">拒绝</button>
              <button type="button" class="btn-ghost !py-1 !px-2 !text-xs !text-[var(--danger)]" aria-label="删除评论" title="删除评论" @click="remove(Number(c.id))"><Trash2 class="w-3.5 h-3.5" /></button>
            </td>
          </tr>
          <tr v-if="!items.length"><td colspan="5" class="text-center text-xs text-[var(--ink-muted)] py-8">暂无评论记录</td></tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
