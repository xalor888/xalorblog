<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { Trash2 } from 'lucide-vue-next';
import { toast } from 'vue-sonner';
import { auditApi } from '@/api';
import { askConfirm } from '@/utils/confirm';
import { formatShortDate, isCanceledError } from '@/utils/format';
import XSkeleton from '@/components/ui/XSkeleton.vue';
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

onMounted(() => load(1));
</script>

<template>
  <div class="space-y-6">
    <div class="flex items-center justify-between gap-4">
      <h1 class="font-display text-2xl sm:text-3xl font-normal">审计日志（{{ total }}）</h1>
      <button type="button" class="btn-ghost !text-[var(--danger)]" @click="clearAll"><Trash2 class="w-4 h-4" /> 清空日志</button>
    </div>

    <XSkeleton v-if="loading" :rows="6" height="48px" />
    <XErrorState v-else-if="error" :message="error" @retry="load(page)" />
    <div v-else class="admin-table-wrap">
      <table class="admin-table">
        <thead><tr><th>操作</th><th>操作者</th><th>详情</th><th>IP</th><th>时间</th></tr></thead>
        <tbody>
          <tr v-for="l in items" :key="String(l.id)">
            <td class="font-data text-xs font-medium">{{ l.action }}</td>
            <td class="text-xs">{{ l.username || '—' }}</td>
            <td class="text-xs text-[var(--ink-soft)]">{{ l.detail || '—' }}</td>
            <td class="font-data text-xs text-[var(--ink-muted)]">{{ l.ip || '—' }}</td>
            <td class="font-data text-xs text-[var(--ink-muted)]">{{ formatShortDate(l.created_at as string) }}</td>
          </tr>
          <tr v-if="!items.length"><td colspan="5" class="text-center text-xs text-[var(--ink-muted)] py-8">暂无审计记录</td></tr>
        </tbody>
      </table>
    </div>

    <div v-if="total > pageSize" class="flex items-center justify-between text-sm">
      <button type="button" class="btn-ghost" :disabled="page <= 1" @click="load(page - 1)">上一页</button>
      <span class="font-data text-xs text-[var(--ink-muted)]">第 {{ page }} / {{ Math.ceil(total / pageSize) }} 页</span>
      <button type="button" class="btn-ghost" :disabled="page * pageSize >= total" @click="load(page + 1)">下一页</button>
    </div>
  </div>
</template>
