<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { Check, Trash2 } from 'lucide-vue-next';
import { toast } from 'vue-sonner';
import { linkApi } from '@/api';
import { askConfirm } from '@/utils/confirm';

const statusLabel: Record<string, string> = { approved: '已通过', pending: '待审', rejected: '已拒绝' };

const items = ref<Array<Record<string, unknown>>>([]);

async function load() {
  const res = await linkApi.adminList({ page: 1, pageSize: 50 });
  items.value = Array.isArray(res?.items) ? res.items : [];
}

async function setStatus(id: number, status: string) {
  await linkApi.updateStatus(id, { status });
  toast.success('已更新');
  await load();
}

async function approveAll() {
  const res = await linkApi.approveAll();
  toast.success(`已放行 ${res.affected} 条友链`);
  await load();
}

async function remove(id: number) {
  if (!(await askConfirm({ title: '删除友链', message: '确认删除这条友链吗？', destructive: true }))) return;
  await linkApi.remove(id);
  toast.success('已删除');
  await load();
}

onMounted(load);
</script>

<template>
  <div class="space-y-6">
    <div class="flex items-center justify-between gap-4">
      <h1 class="font-display text-2xl sm:text-3xl font-normal">友链管理</h1>
      <button type="button" class="btn-ghost" @click="approveAll"><Check class="w-4 h-4" /> 全部放行</button>
    </div>

    <div class="admin-table-wrap">
      <table class="admin-table">
        <thead><tr><th>站点</th><th>链接</th><th>状态</th><th class="text-right">操作</th></tr></thead>
        <tbody>
          <tr v-for="l in items" :key="String(l.id)">
            <td class="font-medium">{{ l.name }}</td>
            <td class="font-data text-xs text-[var(--ink-muted)] truncate max-w-xs">{{ l.url }}</td>
            <td><span class="badge-soft" :class="l.status === 'approved' ? 'badge-ok' : l.status === 'pending' ? 'badge-warn' : 'badge-danger'">{{ statusLabel[String(l.status)] || l.status }}</span></td>
            <td class="text-right whitespace-nowrap space-x-1.5">
              <button v-if="l.status !== 'approved'" type="button" class="btn-ghost !py-1 !px-2 !text-xs" @click="setStatus(Number(l.id), 'approved')">通过</button>
              <button v-if="l.status !== 'rejected'" type="button" class="btn-ghost !py-1 !px-2 !text-xs" @click="setStatus(Number(l.id), 'rejected')">拒绝</button>
              <button type="button" class="btn-ghost !py-1 !px-2 !text-xs !text-[var(--danger)]" aria-label="删除友链" title="删除友链" @click="remove(Number(l.id))"><Trash2 class="w-3.5 h-3.5" /></button>
            </td>
          </tr>
          <tr v-if="!items.length"><td colspan="4" class="text-center text-xs text-[var(--ink-muted)] py-8">暂无友链申请</td></tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
