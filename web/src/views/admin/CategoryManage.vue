<script setup lang="ts">
import { h, onMounted, ref } from 'vue';
import type { ColumnDef } from '@tanstack/vue-table';
import { Plus, Edit3, Trash2, MoreHorizontal } from 'lucide-vue-next';
import { toast } from 'vue-sonner';
import { categoryApi } from '@/api';
import { isCanceledError } from '@/utils/format';
import { askConfirm } from '@/utils/confirm';
import XDialog from '@/components/ui/XDialog.vue';
import XErrorState from '@/components/ui/XErrorState.vue';
import DataTable from '@/components/admin/ui/DataTable.vue';
import UiButton from '@/components/admin/ui/UiButton.vue';
import UiDropdownMenu from '@/components/admin/ui/UiDropdownMenu.vue';

const items = ref<Array<Record<string, unknown>>>([]);
const loading = ref(true);
const error = ref('');
const open = ref(false);
const saving = ref(false);
const editingId = ref<number | null>(null);
const dirty = ref(false);
const form = ref({ name: '', slug: '', description: '', color: '#b84426', sort: 0 });

async function load() {
  loading.value = true;
  error.value = '';
  try {
    const res = await categoryApi.list();
    items.value = Array.isArray(res) ? res : [];
  } catch (e) {
    if (isCanceledError(e)) return;
    error.value = (e as Error).message || '分类加载失败';
  } finally {
    loading.value = false;
  }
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
  if (!form.value.name.trim() || saving.value) return;
  saving.value = true;
  try {
    if (editingId.value) await categoryApi.update(editingId.value, form.value);
    else await categoryApi.create(form.value);
    toast.success('已保存');
    dirty.value = false;
    open.value = false;
    await load();
  } catch { /* handled */ } finally {
    saving.value = false;
  }
}

async function remove(id: number) {
  if (!(await askConfirm({ title: '删除分类', message: '确认删除该分类？其下文章将变为未分类。', destructive: true }))) return;
  try {
    await categoryApi.remove(id);
    toast.success('已删除');
    await load();
  } catch { /* handled */ }
}

const columns: ColumnDef<Record<string, unknown>, any>[] = [
  {
    accessorKey: 'name',
    header: '名称',
    cell: ({ row }) => h('span', { class: 'font-medium text-[var(--ink)]' }, String(row.original.name || '')),
  },
  {
    accessorKey: 'slug',
    header: 'Slug',
    cell: ({ row }) => h('span', { class: 'font-data text-xs text-[var(--ink-muted)]' }, String(row.original.slug || '')),
  },
  {
    id: 'article_count',
    accessorFn: (r) => Number(r.article_count ?? r.count ?? 0),
    header: '文章数',
    cell: ({ row }) => h('span', { class: 'font-data text-xs tabular-nums' }, String(row.original.article_count ?? row.original.count ?? 0)),
  },
  {
    id: 'actions',
    enableSorting: false,
    meta: { align: 'right' },
    header: '操作',
    cell: ({ row }) =>
      h(
        UiDropdownMenu,
        {
          items: [
            { label: '编辑', icon: Edit3, onSelect: () => openEdit(row.original) },
            { separator: true },
            { label: '删除', icon: Trash2, danger: true, onSelect: () => remove(Number(row.original.id)) },
          ],
        },
        { default: () => h(UiButton, { variant: 'ghost', size: 'icon', 'aria-label': '分类操作' }, () => h(MoreHorizontal, { class: 'w-4 h-4' })) },
      ),
  },
];

onMounted(load);
</script>

<template>
  <div class="space-y-6">
    <div class="flex items-center justify-between gap-4">
      <div class="flex items-baseline gap-2.5">
        <h1 class="font-display text-2xl sm:text-3xl font-normal tracking-tight">分类管理</h1>
        <span class="font-data text-xs text-[var(--ink-muted)] tabular-nums">{{ items.length }} 个</span>
      </div>
      <UiButton size="sm" @click="openCreate"><Plus class="w-4 h-4" /> 新建分类</UiButton>
    </div>

    <XErrorState v-if="error" :message="error" @retry="load" />
    <DataTable v-else :data="items" :columns="columns" :loading="loading" searchable search-placeholder="搜索分类…" empty-text="暂无分类" />

    <XDialog :open="open" :title="editingId ? '编辑分类' : '新建分类'" @update:open="handleOpenChange">
      <form class="space-y-4" @input="dirty = true" @submit.prevent="save">
        <div><label class="field-label">名称 *</label><input v-model="form.name" class="field-input" required /></div>
        <div><label class="field-label">Slug</label><input v-model="form.slug" class="field-input font-mono text-xs" /></div>
        <div><label class="field-label">描述</label><input v-model="form.description" class="field-input" /></div>
        <div class="flex justify-end gap-2 pt-2">
          <UiButton variant="outline" @click="handleOpenChange(false)">取消</UiButton>
          <UiButton type="submit" :disabled="saving">{{ saving ? '保存中…' : '保存' }}</UiButton>
        </div>
      </form>
    </XDialog>
  </div>
</template>
