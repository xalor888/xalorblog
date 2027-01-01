<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { Check, Trash2, Reply } from 'lucide-vue-next';
import { toast } from 'vue-sonner';
import { messageApi } from '@/api';
import { askConfirm } from '@/utils/confirm';
import { formatShortDate } from '@/utils/format';
import XDialog from '@/components/ui/XDialog.vue';

const statusLabel: Record<string, string> = { approved: '已通过', pending: '待审', rejected: '已拒绝' };

const items = ref<Array<Record<string, unknown>>>([]);
const replyOpen = ref(false);
const replyTargetId = ref<number | null>(null);
const replyText = ref('');

async function load() {
  const res = await messageApi.adminList({ page: 1, pageSize: 40 });
  items.value = Array.isArray(res?.items) ? res.items : [];
}

async function setStatus(id: number, s: string) {
  await messageApi.updateStatus(id, s);
  toast.success('已更新');
  await load();
}

async function approveAll() {
  const res = await messageApi.approveAll();
  toast.success(`已放行 ${res.affected} 条待审留言`);
  await load();
}

function openReply(m: Record<string, unknown>) {
  replyTargetId.value = Number(m.id);
  replyText.value = String(m.reply || '');
  replyOpen.value = true;
}

async function saveReply() {
  if (!replyTargetId.value) return;
  await messageApi.reply(replyTargetId.value, replyText.value.trim());
  toast.success('已回复');
  replyOpen.value = false;
  await load();
}

async function remove(id: number) {
  if (!(await askConfirm({ title: '删除留言', message: '确认删除这条留言吗？', destructive: true }))) return;
  await messageApi.remove(id);
  toast.success('已删除');
  await load();
}

onMounted(load);
</script>

<template>
  <div class="space-y-6">
    <div class="flex items-center justify-between gap-4">
      <h1 class="font-display text-2xl sm:text-3xl font-normal">留言审核</h1>
      <button type="button" class="btn-ghost" @click="approveAll"><Check class="w-4 h-4" /> 全部放行</button>
    </div>

    <div class="admin-table-wrap">
      <table class="admin-table">
        <thead><tr><th>昵称</th><th>内容 / 回复</th><th>状态</th><th>时间</th><th class="text-right">操作</th></tr></thead>
        <tbody>
          <tr v-for="m in items" :key="String(m.id)">
            <td class="whitespace-nowrap font-medium">{{ m.nickname }}</td>
            <td class="max-w-md text-xs">
              <div class="text-[var(--ink-soft)]">{{ m.content }}</div>
              <div v-if="m.reply" class="text-[var(--seal)] mt-1">回复：{{ m.reply }}</div>
            </td>
            <td><span class="badge-soft" :class="m.status === 'approved' ? 'badge-ok' : m.status === 'pending' ? 'badge-warn' : 'badge-danger'">{{ statusLabel[String(m.status)] || m.status }}</span></td>
            <td class="font-data text-xs text-[var(--ink-muted)]">{{ formatShortDate(m.created_at as string) }}</td>
            <td class="text-right whitespace-nowrap space-x-1.5">
              <button type="button" class="btn-ghost !py-1 !px-2 !text-xs" aria-label="回复留言" title="回复留言" @click="openReply(m)"><Reply class="w-3.5 h-3.5" /></button>
              <button v-if="m.status !== 'approved'" type="button" class="btn-ghost !py-1 !px-2 !text-xs" @click="setStatus(Number(m.id), 'approved')">通过</button>
              <button type="button" class="btn-ghost !py-1 !px-2 !text-xs !text-[var(--danger)]" aria-label="删除留言" title="删除留言" @click="remove(Number(m.id))"><Trash2 class="w-3.5 h-3.5" /></button>
            </td>
          </tr>
          <tr v-if="!items.length"><td colspan="5" class="text-center text-xs text-[var(--ink-muted)] py-8">暂无留言记录</td></tr>
        </tbody>
      </table>
    </div>

    <XDialog v-model:open="replyOpen" title="回复留言">
      <form class="space-y-4" @submit.prevent="saveReply">
        <textarea v-model="replyText" rows="4" class="field-textarea" placeholder="写下站长回复…" />
        <div class="flex justify-end gap-2">
          <button type="button" class="btn-ghost" @click="replyOpen = false">取消</button>
          <button type="submit" class="btn-ink">保存回复</button>
        </div>
      </form>
    </XDialog>
  </div>
</template>
