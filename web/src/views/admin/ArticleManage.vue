<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { Plus, Trash2, Copy } from 'lucide-vue-next';
import { toast } from 'vue-sonner';
import { formatNumber } from '@xalor/shared';
import { articleApi, categoryApi } from '@/api';
import { askConfirm } from '@/utils/confirm';
import { adminHref } from '@/utils/adminPath';
import { formatShortDate, isCanceledError } from '@/utils/format';
import XSkeleton from '@/components/ui/XSkeleton.vue';
import XErrorState from '@/components/ui/XErrorState.vue';

const items = ref<Array<Record<string, unknown>>>([]);
const categories = ref<Array<Record<string, unknown>>>([]);
const total = ref(0);
const page = ref(1);
const pageSize = 15;
const keyword = ref('');
const status = ref('');
const categoryId = ref('');
const loading = ref(true);
const error = ref('');

async function load(p = 1) {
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
    items.value = Array.isArray(res?.items) ? res.items : [];
    total.value = Number(res?.total || 0);
    page.value = p;
  } catch (e) {
    if (isCanceledError(e)) return;
    error.value = (e as Error).message || '文章列表加载失败';
  } finally {
    loading.value = false;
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
    const nextPage = items.value.length <= 1 && page.value > 1 ? page.value - 1 : page.value;
    await load(nextPage);
  } catch { /* handled */ }
}

onMounted(async () => {
  categories.value = await categoryApi.list().catch(() => []);
  await load(1);
});
</script>

<template>
  <div class="space-y-6">
    <div class="flex flex-wrap items-center justify-between gap-4">
      <h1 class="font-display text-2xl sm:text-3xl font-normal">文章管理（{{ total }}）</h1>
      <router-link :to="adminHref('articles/new')" class="btn-ink">
        <Plus class="w-4 h-4" /> 新建文章
      </router-link>
    </div>

    <div class="flex flex-wrap items-center gap-3">
      <input v-model="keyword" type="search" class="field-input max-w-xs" placeholder="搜索标题…" @keyup.enter="load(1)" />
      <select v-model="status" class="field-select max-w-[140px]" @change="load(1)">
        <option value="">全部状态</option>
        <option value="published">已发布</option>
        <option value="draft">草稿</option>
      </select>
      <select v-model="categoryId" class="field-select max-w-[160px]" @change="load(1)">
        <option value="">全部分类</option>
        <option value="0">未分类</option>
        <option v-for="c in categories" :key="String(c.id)" :value="String(c.id)">{{ c.name }}</option>
      </select>
      <button type="button" class="btn-ghost" @click="load(1)">查询</button>
    </div>

    <XSkeleton v-if="loading" :rows="5" height="52px" />
    <XErrorState v-else-if="error" :message="error" @retry="load(page)" />
    <div v-else class="admin-table-wrap">
      <table class="admin-table">
        <thead>
          <tr>
            <th>标题</th>
            <th>状态</th>
            <th>分类</th>
            <th>浏览</th>
            <th>时间</th>
            <th class="text-right">操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in items" :key="String(row.id)">
            <td class="min-w-[200px]">
              <router-link :to="adminHref(`articles/${row.id}`)" class="font-medium text-[var(--ink)] hover:text-[var(--seal)] no-underline">
                {{ row.title }}
              </router-link>
            </td>
            <td>
              <span class="badge-soft" :class="row.status === 'published' ? 'badge-ok' : 'badge-neutral'">
                {{ row.status === 'published' ? '已发布' : '草稿' }}
              </span>
            </td>
            <td class="text-[var(--ink-muted)]">{{ row.category_name || '未分类' }}</td>
            <td class="font-data text-xs">{{ formatNumber(row.views || 0) }}</td>
            <td class="font-data text-xs text-[var(--ink-muted)]">{{ formatShortDate((row.published_at || row.created_at) as string) }}</td>
            <td class="text-right whitespace-nowrap space-x-2">
              <button type="button" class="btn-ghost !py-1 !px-2 !text-xs" aria-label="复制为草稿" title="复制为草稿" @click="onDuplicate(Number(row.id))">
                <Copy class="w-3.5 h-3.5" />
              </button>
              <button type="button" class="btn-ghost !py-1 !px-2 !text-xs !text-[var(--danger)]" aria-label="删除文章" title="删除文章" @click="onRemove(Number(row.id))">
                <Trash2 class="w-3.5 h-3.5" />
              </button>
            </td>
          </tr>
          <tr v-if="!items.length"><td colspan="6" class="text-center text-xs text-[var(--ink-muted)] py-8">暂无文章</td></tr>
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
