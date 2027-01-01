<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { Plus, Trash2, Edit3 } from 'lucide-vue-next';
import { toast } from 'vue-sonner';
import { categoryApi } from '@/api';
import { askConfirm } from '@/utils/confirm';
import XDialog from '@/components/ui/XDialog.vue';

const items = ref<Array<Record<string, unknown>>>([]);
const open = ref(false);
const editingId = ref<number | null>(null);
const dirty = ref(false);
const form = ref({ name: '', slug: '', description: '', color: '#b84426', sort: 0 });

async function load() {
  items.value = await categoryApi.list().catch(() => []);
}

function openCreate() {
  editingId.value = null;
  form.value = { name: '', slug: '', description: '', color: '#b84426', sort: items.value.length };
  dirty.value = false;
  open.value = true;
}

function openEdit(c: Record<string, unknown>) {
  editingId.value = Number(c.id);
  form.value = {
    name: String(c.name || ''),
    slug: String(c.slug || ''),
    description: String(c.description || ''),
    color: String(c.color || '#b84426'),
    sort: Number(c.sort || 0),
  };
  dirty.value = false;
  open.value = true;
}

async function handleOpenChange(next: boolean) {
  if (!next && dirty.value && !(await askConfirm({ title: '放弃未保存修改', message: '有未保存的修改，确定关闭吗？' }))) return;
  open.value = next;
}

async function save() {
  if (!form.value.name.trim()) return;
  if (editingId.value) await categoryApi.update(editingId.value, form.value);
  else await categoryApi.create(form.value);
  toast.success('已保存');
  dirty.value = false;
  open.value = false;
  await load();
}

async function remove(id: number) {
  if (!(await askConfirm({ title: '删除分类', message: '确认删除该分类？其下文章将变为未分类。', destructive: true }))) return;
  await categoryApi.remove(id);
  toast.success('已删除');
  await load();
}

onMounted(load);
</script>

<template>
  <div class="space-y-6">
    <div class="flex items-center justify-between gap-4">
      <h1 class="font-display text-2xl sm:text-3xl font-normal">分类管理</h1>
      <button type="button" class="btn-ink" @click="openCreate"><Plus class="w-4 h-4" /> 新建分类</button>
    </div>

    <div class="admin-table-wrap">
      <table class="admin-table">
        <thead><tr><th>名称</th><th>Slug</th><th>文章数</th><th class="text-right">操作</th></tr></thead>
        <tbody>
          <tr v-for="c in items" :key="String(c.id)">
            <td class="font-medium">{{ c.name }}</td>
            <td class="font-data text-xs text-[var(--ink-muted)]">{{ c.slug }}</td>
            <td class="font-data text-xs">{{ c.count ?? 0 }}</td>
            <td class="text-right space-x-2">
              <button type="button" class="btn-ghost !py-1 !px-2 !text-xs" aria-label="编辑分类" title="编辑分类" @click="openEdit(c)"><Edit3 class="w-3.5 h-3.5" /></button>
              <button type="button" class="btn-ghost !py-1 !px-2 !text-xs !text-[var(--danger)]" aria-label="删除分类" title="删除分类" @click="remove(Number(c.id))"><Trash2 class="w-3.5 h-3.5" /></button>
            </td>
          </tr>
          <tr v-if="!items.length"><td colspan="4" class="text-center text-xs text-[var(--ink-muted)] py-8">暂无分类</td></tr>
        </tbody>
      </table>
    </div>

    <XDialog :open="open" :title="editingId ? '编辑分类' : '新建分类'" @update:open="handleOpenChange">
      <form class="space-y-4" @input="dirty = true" @submit.prevent="save">
        <div><label class="field-label">名称 *</label><input v-model="form.name" class="field-input" required /></div>
        <div><label class="field-label">Slug</label><input v-model="form.slug" class="field-input font-mono text-xs" /></div>
        <div><label class="field-label">描述</label><input v-model="form.description" class="field-input" /></div>
        <div class="flex justify-end gap-2 pt-2">
          <button type="button" class="btn-ghost" @click="handleOpenChange(false)">取消</button>
          <button type="submit" class="btn-ink">保存</button>
        </div>
      </form>
    </XDialog>
  </div>
</template>
