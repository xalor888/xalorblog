<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { Plus, Trash2 } from 'lucide-vue-next';
import { toast } from 'vue-sonner';
import { noteApi } from '@/api';
import { askConfirm } from '@/utils/confirm';
import { adminHref } from '@/utils/adminPath';
import { formatShortDate, isCanceledError } from '@/utils/format';
import XSkeleton from '@/components/ui/XSkeleton.vue';
import XErrorState from '@/components/ui/XErrorState.vue';

const items = ref<Array<Record<string, unknown>>>([]);
const total = ref(0);
const page = ref(1);
const pageSize = 15;
const status = ref('');
const loading = ref(true);
const error = ref('');

async function load(p = 1) {
  loading.value = true;
  error.value = '';
  try {
    const res = await noteApi.adminList({ page: p, pageSize, ...(status.value ? { status: status.value } : {}) });
    items.value = Array.isArray(res?.items) ? res.items : [];
    total.value = Number(res?.total || 0);
    page.value = p;
  } catch (e) {
    if (isCanceledError(e)) return;
    error.value = (e as Error).message || '手记列表加载失败';
  } finally {
    loading.value = false;
  }
}

async function onRemove(id: number) {
  if (!(await askConfirm({ title: '删除手记', message: '确认删除这条手记吗？删除后无法恢复。', destructive: true }))) return;
  try {
    await noteApi.remove(id);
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
      <h1 class="font-display text-2xl sm:text-3xl font-normal">手记管理（{{ total }}）</h1>
      <router-link :to="adminHref('notes/new')" class="btn-ink"><Plus class="w-4 h-4" /> 新建手记</router-link>
    </div>

    <div class="flex items-center gap-3">
      <select v-model="status" class="field-select max-w-[140px]" @change="load(1)">
        <option value="">全部状态</option>
        <option value="published">已发布</option>
        <option value="draft">草稿</option>
      </select>
    </div>

    <XSkeleton v-if="loading" :rows="4" height="52px" />
    <XErrorState v-else-if="error" :message="error" @retry="load(page)" />
    <div v-else class="admin-table-wrap">
      <table class="admin-table">
        <thead>
          <tr><th>摘要</th><th>状态</th><th>心情 / 地点</th><th>发布时间</th><th class="text-right">操作</th></tr>
        </thead>
        <tbody>
          <tr v-for="row in items" :key="String(row.id)">
            <td class="min-w-[220px]">
              <router-link :to="adminHref(`notes/${row.id}`)" class="text-[var(--ink)] hover:text-[var(--seal)] no-underline line-clamp-1">
                {{ row.excerpt || '（无正文）' }}
              </router-link>
            </td>
            <td><span class="badge-soft" :class="row.status === 'published' ? 'badge-ok' : 'badge-neutral'">{{ row.status === 'published' ? '已发布' : '草稿' }}</span></td>
            <td class="text-xs text-[var(--ink-muted)]">{{ [row.mood, row.location].filter(Boolean).join(' · ') || '—' }}</td>
            <td class="font-data text-xs text-[var(--ink-muted)]">{{ formatShortDate((row.published_at || row.created_at) as string) }}</td>
            <td class="text-right">
              <button type="button" class="btn-ghost !py-1 !px-2 !text-xs !text-[var(--danger)]" aria-label="删除手记" title="删除手记" @click="onRemove(Number(row.id))">
                <Trash2 class="w-3.5 h-3.5" />
              </button>
            </td>
          </tr>
          <tr v-if="!items.length"><td colspan="5" class="text-center text-xs text-[var(--ink-muted)] py-8">暂无手记</td></tr>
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
