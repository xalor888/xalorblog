<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { Plus, Trash2 } from 'lucide-vue-next';
import { toast } from 'vue-sonner';
import { tagApi } from '@/api';
import { askConfirm } from '@/utils/confirm';

const items = ref<Array<Record<string, unknown>>>([]);
const name = ref('');

async function load() {
  items.value = await tagApi.list().catch(() => []);
}

async function add() {
  if (!name.value.trim()) return;
  await tagApi.create({ name: name.value.trim() });
  name.value = '';
  toast.success('已添加');
  await load();
}

async function remove(id: number) {
  if (!(await askConfirm({ title: '删除标签', message: '确认删除该标签？', destructive: true }))) return;
  await tagApi.remove(id);
  toast.success('已删除');
  await load();
}

onMounted(load);
</script>

<template>
  <div class="space-y-6 max-w-3xl">
    <h1 class="font-display text-2xl sm:text-3xl font-normal">标签管理</h1>

    <form class="flex gap-3" @submit.prevent="add">
      <input v-model="name" class="field-input max-w-xs" placeholder="输入新标签名…" required />
      <button type="submit" class="btn-ink"><Plus class="w-4 h-4" /> 添加</button>
    </form>

    <div class="flex flex-wrap gap-2.5">
      <div
        v-for="t in items"
        :key="String(t.id)"
        class="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full border border-[var(--rule-strong)] bg-[var(--paper-raised)] text-sm"
      >
        <span>{{ t.name }}</span>
        <span class="font-data text-xs text-[var(--ink-muted)]">{{ t.count ?? 0 }}</span>
        <button
          type="button"
          class="text-[var(--ink-muted)] hover:text-[var(--danger)] bg-transparent border-0 p-0 cursor-pointer"
          aria-label="删除标签"
          @click="remove(Number(t.id))"
        >
          <Trash2 class="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  </div>
</template>
