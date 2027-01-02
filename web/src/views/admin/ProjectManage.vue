<script setup lang="ts">
import { h, onMounted, ref } from 'vue';
import type { ColumnDef } from '@tanstack/vue-table';
import { Plus, MoreHorizontal, Edit3, Trash2 } from 'lucide-vue-next';
import { toast } from 'vue-sonner';
import { projectApi } from '@/api';
import { isCanceledError } from '@/utils/format';
import { askConfirm } from '@/utils/confirm';
import XDialog from '@/components/ui/XDialog.vue';
import XErrorState from '@/components/ui/XErrorState.vue';
import DataTable from '@/components/admin/ui/DataTable.vue';
import UiBadge from '@/components/admin/ui/UiBadge.vue';
import UiButton from '@/components/admin/ui/UiButton.vue';
import UiSelect from '@/components/admin/ui/UiSelect.vue';
import UiDropdownMenu from '@/components/admin/ui/UiDropdownMenu.vue';

const items = ref<Array<Record<string, unknown>>>([]);
const loading = ref(true);
const error = ref('');
const open = ref(false);
const saving = ref(false);
const editingId = ref<number | null>(null);

const form = ref({
  slug: '',
  title: '',
  tagline: '',
  description: '',
  tech_stack: '',
  highlights: '',
  cover: '',
  demo_url: '',
  repo_url: '',
  status: 'published',
  sort: 0,
});

async function load() {
  loading.value = true;
  error.value = '';
  try {
    const res = await projectApi.adminList();
    items.value = Array.isArray(res) ? res : [];
  } catch (e) {
    if (isCanceledError(e)) return;
    error.value = (e as Error).message || '项目列表加载失败';
  } finally {
    loading.value = false;
  }
}

function openCreate() {
  editingId.value = null;
  form.value = { slug: '', title: '', tagline: '', description: '', tech_stack: '', highlights: '', cover: '', demo_url: '', repo_url: '', status: 'published', sort: items.value.length };
  open.value = true;
}

function openEdit(row: Record<string, unknown>) {
  editingId.value = Number(row.id);
  form.value = {
    slug: String(row.slug || ''),
    title: String(row.title || ''),
    tagline: String(row.tagline || ''),
    description: String(row.description || ''),
    tech_stack: Array.isArray(row.tech_stack) ? row.tech_stack.join(', ') : '',
    highlights: Array.isArray(row.highlights) ? row.highlights.join('\n') : '',
    cover: String(row.cover || ''),
    demo_url: String(row.demo_url || ''),
    repo_url: String(row.repo_url || ''),
    status: String(row.status || 'published'),
    sort: Number(row.sort || 0),
  };
  open.value = true;
}

async function save() {
  if (saving.value) return;
  if (!form.value.title.trim()) {
    toast.warning('请填写项目名称');
    return;
  }
  saving.value = true;
  try {
    const payload = {
      ...form.value,
      tech_stack: form.value.tech_stack.split(/[,，]/).map((s) => s.trim()).filter(Boolean),
      highlights: form.value.highlights.split('\n').map((s) => s.trim()).filter(Boolean),
    };
    if (editingId.value) await projectApi.update(editingId.value, payload);
    else await projectApi.create(payload);
    toast.success('已保存');
    open.value = false;
    await load();
  } catch { /* handled */ } finally {
    saving.value = false;
  }
}

async function remove(id: number) {
  if (!(await askConfirm({ title: '删除项目', message: '确认删除该项目展示位？前台舞台将同步移除。', destructive: true }))) return;
  try {
    await projectApi.remove(id);
    toast.success('已删除');
    await load();
  } catch { /* handled */ }
}

const columns: ColumnDef<Record<string, unknown>, any>[] = [
  {
    accessorKey: 'title',
    header: '项目名称',
    cell: ({ row }) => h('span', { class: 'font-medium text-[var(--ink)]' }, String(row.original.title || '')),
  },
  {
    accessorKey: 'tagline',
    header: '标语',
    cell: ({ row }) => h('span', { class: 'text-xs text-[var(--ink-muted)] line-clamp-1' }, String(row.original.tagline || '—')),
  },
  {
    accessorKey: 'status',
    header: '状态',
    cell: ({ row }) =>
      h(UiBadge, { variant: row.original.status === 'published' ? 'ok' : 'neutral' }, () => (row.original.status === 'published' ? '展示中' : '草稿')),
  },
  {
    accessorKey: 'sort',
    header: '排序',
    cell: ({ row }) => h('span', { class: 'font-data text-xs tabular-nums' }, String(row.original.sort ?? 0)),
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
        {
          default: () => h(UiButton, { variant: 'ghost', size: 'icon', 'aria-label': '项目操作' }, () => h(MoreHorizontal, { class: 'w-4 h-4' })),
        },
      ),
  },
];

onMounted(load);
</script>

<template>
  <div class="space-y-6">
    <div class="flex flex-wrap items-center justify-between gap-4">
      <div class="flex items-baseline gap-2.5">
        <h1 class="font-display text-2xl sm:text-3xl font-normal tracking-tight">项目展示</h1>
        <span class="font-data text-xs text-[var(--ink-muted)] tabular-nums">{{ items.length }} 件</span>
      </div>
      <UiButton size="sm" @click="openCreate"><Plus class="w-4 h-4" /> 新增项目</UiButton>
    </div>

    <XErrorState v-if="error" :message="error" @retry="load" />
    <DataTable v-else :data="items" :columns="columns" :loading="loading" searchable search-placeholder="搜索项目…" empty-text="暂无项目展示位" />

    <XDialog v-model:open="open" :title="editingId ? '编辑项目' : '新增项目'" max-width="640px">
      <form class="space-y-4" @submit.prevent="save">
        <div class="grid sm:grid-cols-2 gap-3">
          <div><label class="field-label">项目名称 *</label><input v-model="form.title" class="field-input" required /></div>
          <div><label class="field-label">Slug</label><input v-model="form.slug" class="field-input font-mono text-xs" placeholder="my-project" /></div>
        </div>
        <div><label class="field-label">一句话简介</label><input v-model="form.tagline" class="field-input" /></div>
        <div><label class="field-label">详细介绍</label><textarea v-model="form.description" rows="3" class="field-textarea" /></div>
        <div><label class="field-label">技术栈（逗号分隔）</label><input v-model="form.tech_stack" class="field-input" placeholder="Vue 3, Fastify, Drizzle" /></div>
        <div><label class="field-label">亮点（每行一条）</label><textarea v-model="form.highlights" rows="3" class="field-textarea" /></div>
        <div class="grid sm:grid-cols-2 gap-3">
          <div><label class="field-label">演示链接</label><input v-model="form.demo_url" class="field-input" /></div>
          <div><label class="field-label">仓库链接</label><input v-model="form.repo_url" class="field-input" /></div>
        </div>
        <div class="grid sm:grid-cols-3 gap-3">
          <div><label class="field-label">封面 URL</label><input v-model="form.cover" class="field-input" /></div>
          <div>
            <label class="field-label">状态</label>
            <UiSelect v-model="form.status" :options="[{ value: 'published', label: '展示中' }, { value: 'draft', label: '草稿' }]" aria-label="项目状态" />
          </div>
          <div><label class="field-label">排序</label><input v-model.number="form.sort" type="number" class="field-input" /></div>
        </div>
        <div class="flex justify-end gap-2 pt-2">
          <UiButton variant="outline" @click="open = false">取消</UiButton>
          <UiButton type="submit" :disabled="saving">{{ saving ? '保存中…' : '保存' }}</UiButton>
        </div>
      </form>
    </XDialog>
  </div>
</template>
