<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { Trash2 } from 'lucide-vue-next';
import { toast } from 'vue-sonner';
import { auditApi } from '@/api';
import { formatShortDate } from '@/utils/format';

const items = ref<Array<Record<string, unknown>>>([]);

async function load() {
  const res = await auditApi.list({ page: 1, pageSize: 60 }).catch(() => ({ items: [] }));
  items.value = Array.isArray(res?.items) ? res.items : [];
}

async function clearAll() {
  if (!window.confirm('确认清空所有审计日志吗？')) return;
  await auditApi.clear();
  toast.success('已清空');
  await load();
}

onMounted(load);
</script>

<template>
  <div class="space-y-6">
    <div class="flex items-center justify-between gap-4">
      <h1 class="font-display text-2xl sm:text-3xl font-normal">审计日志</h1>
      <button type="button" class="btn-ghost !text-[var(--danger)]" @click="clearAll"><Trash2 class="w-4 h-4" /> 清空日志</button>
    </div>

    <div class="admin-table-wrap">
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
        </tbody>
      </table>
    </div>
  </div>
</template>
