<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { Check, Trash2, Reply } from 'lucide-vue-next';
import { toast } from 'vue-sonner';
import { messageApi } from '@/api';
import { askConfirm } from '@/utils/confirm';
import { formatShortDate, isCanceledError } from '@/utils/format';
import XDialog from '@/components/ui/XDialog.vue';
import XSkeleton from '@/components/ui/XSkeleton.vue';
import XErrorState from '@/components/ui/XErrorState.vue';

const statusLabel: Record<string, string> = { approved: '已通过', pending: '待审', rejected: '已拒绝' };

const items = ref<Array<Record<string, unknown>>>([]);
const total = ref(0);
const page = ref(1);
const pageSize = 20;
const status = ref('');
const loading = ref(true);
const error = ref('');
const replyOpen = ref(false);
const replySaving = ref(false);
const replyTargetId = ref<number | null>(null);
const replyText = ref('');

async function load(p = 1) {
  loading.value = true;
  error.value = '';
  try {
    const res = await messageApi.adminList({ page: p, pageSize, ...(status.value ? { status: status.value } : {}) });
    items.value = Array.isArray(res?.items) ? res.items : [];
    total.value = Number(res?.total || 0);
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
    toast.success(`已放行 ${res?.affected ?? 0} 条待审留言`);
    await load(1);
  } catch { /* handled */ }
}

function openReply(m: Record<string, unknown>) {
  replyTargetId.value = Number(m.id);
  replyText.value = String(m.reply || '');
  replyOpen.value = true;
}

async function saveReply() {
  if (!replyTargetId.value || replySaving.value) return;
  replySaving.value = true;
  try {
    await messageApi.reply(replyTargetId.value, replyText.value.trim());
    toast.success('已回复');
    replyOpen.value = false;
    await load(page.value);
  } catch { /* handled */ } finally {
    replySaving.value = false;
  }
}

async function remove(id: number) {
  if (!(await askConfirm({ title: '删除留言', message: '确认删除这条留言吗？', destructive: true }))) return;
  try {
    await messageApi.remove(id);
    toast.success('已删除');
    const nextPage = items.value.length <= 1 && page.value > 1 ? page.value - 1 : page.value;
    await load(nextPage);
  } catch { /* handled */ }
}

onMounted(() => load(1));
</script>

<template>
  <div class="space-y-6">
    <div class="flex flex-wrap items-center justify-between gap-4">
      <h1 class="font-display text-2xl sm:text-3xl font-normal">留言审核（{{ total }}）</h1>
      <div class="flex items-center gap-3">
        <select v-model="status" class="field-select max-w-[140px]" aria-label="按状态筛选留言" @change="load(1)">
          <option value="">全部</option>
          <option value="pending">待审</option>
          <option value="approved">已通过</option>
          <option value="rejected">已拒绝</option>
        </select>
        <button type="button" class="btn-ghost" @click="approveAll"><Check class="w-4 h-4" /> 全部放行</button>
      </div>
    </div>

    <XSkeleton v-if="loading" :rows="5" height="52px" />
    <XErrorState v-else-if="error" :message="error" @retry="load(page)" />
    <div v-else class="admin-table-wrap">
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

    <div v-if="total > pageSize" class="flex items-center justify-between text-sm">
      <button type="button" class="btn-ghost" :disabled="page <= 1" @click="load(page - 1)">上一页</button>
      <span class="font-data text-xs text-[var(--ink-muted)]">第 {{ page }} / {{ Math.ceil(total / pageSize) }} 页</span>
      <button type="button" class="btn-ghost" :disabled="page * pageSize >= total" @click="load(page + 1)">下一页</button>
    </div>

    <XDialog v-model:open="replyOpen" title="回复留言">
      <form class="space-y-4" @submit.prevent="saveReply">
        <textarea v-model="replyText" rows="4" class="field-textarea" placeholder="写下站长回复…" aria-label="回复内容" />
        <div class="flex justify-end gap-2">
          <button type="button" class="btn-ghost" @click="replyOpen = false">取消</button>
          <button type="submit" class="btn-ink" :disabled="replySaving">{{ replySaving ? '保存中…' : '保存回复' }}</button>
        </div>
      </form>
    </XDialog>
  </div>
</template>
