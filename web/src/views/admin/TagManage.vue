<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { Plus, Trash2 } from 'lucide-vue-next';
import { toast } from 'vue-sonner';
import { tagApi } from '@/api';
import { askConfirm } from '@/utils/confirm';
import { isCanceledError } from '@/utils/format';
import XSkeleton from '@/components/ui/XSkeleton.vue';
import XErrorState from '@/components/ui/XErrorState.vue';
import XEmptyState from '@/components/ui/XEmptyState.vue';

const items = ref<Array<Record<string, unknown>>>([]);
const name = ref('');
const loading = ref(true);
const error = ref('');
const saving = ref(false);

async function load() {
  loading.value = true;
  error.value = '';
  try {
    const res = await tagApi.list();
    items.value = Array.isArray(res) ? res : [];
  } catch (e) {
    if (isCanceledError(e)) return;
    error.value = (e as Error).message || '标签列表加载失败';
  } finally {
    loading.value = false;
  }
}

async function add() {
  if (saving.value || !name.value.trim()) return;
  saving.value = true;
  try {
    await tagApi.create({ name: name.value.trim() });
    name.value = '';
    toast.success('已添加');
    await load();
  } catch { /* handled */ } finally {
    saving.value = false;
  }
}

async function remove(id: number) {
  if (!(await askConfirm({ title: '删除标签', message: '确认删除该标签？', destructive: true }))) return;
  try {
    await tagApi.remove(id);
    toast.success('已删除');
    await load();
  } catch { /* handled */ }
}

onMounted(load);
</script>

<template>
  <div class="space-y-6 max-w-3xl">
    <h1 class="font-display text-2xl sm:text-3xl font-normal">标签管理</h1>

    <form class="flex gap-3" @submit.prevent="add">
      <input v-model="name" class="field-input max-w-xs" placeholder="输入新标签名…" aria-label="新标签名" required />
      <button type="submit" class="btn-ink" :disabled="saving"><Plus class="w-4 h-4" /> 添加</button>
    </form>

    <XSkeleton v-if="loading" :rows="2" height="44px" />
    <XErrorState v-else-if="error" :message="error" @retry="load" />
    <XEmptyState v-else-if="!items.length" title="暂无标签" description="在上方输入名称添加第一个标签。" />
    <div v-else class="flex flex-wrap gap-2.5">
      <div
        v-for="t in items"
        :key="String(t.id)"
        class="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full border border-[var(--rule-strong)] bg-[var(--paper-raised)] text-sm"
      >
        <span>{{ t.name }}</span>
        <span class="font-data text-xs text-[var(--ink-muted)]">{{ t.article_count ?? t.count ?? 0 }}</span>
        <button
          type="button"
          class="text-[var(--ink-muted)] hover:text-[var(--danger)] bg-transparent border-0 p-0 cursor-pointer"
          :aria-label="`删除标签 ${t.name}`"
          @click="remove(Number(t.id))"
        >
          <Trash2 class="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  </div>
</template>
