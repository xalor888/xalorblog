<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { Plus, Trash2, Edit3 } from 'lucide-vue-next';
import { toast } from 'vue-sonner';
import { projectApi } from '@/api';
import { askConfirm } from '@/utils/confirm';
import { isCanceledError } from '@/utils/format';
import XDialog from '@/components/ui/XDialog.vue';
import XSkeleton from '@/components/ui/XSkeleton.vue';
import XErrorState from '@/components/ui/XErrorState.vue';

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
  const payload = {
    ...form.value,
    tech_stack: form.value.tech_stack.split(/[,，]/).map((s) => s.trim()).filter(Boolean),
    highlights: form.value.highlights.split('\n').map((s) => s.trim()).filter(Boolean),
  };
  try {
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

onMounted(load);
</script>

<template>
  <div class="space-y-6">
    <div class="flex flex-wrap items-center justify-between gap-4">
      <div>
        <h1 class="font-display text-2xl sm:text-3xl font-normal">项目展示</h1>
        <p class="text-sm text-[var(--ink-muted)] mt-1 m-0">控制个人主页黑曜石章节的联动作品舞台。</p>
      </div>
      <button type="button" class="btn-ink" @click="openCreate"><Plus class="w-4 h-4" /> 新增项目</button>
    </div>

    <XSkeleton v-if="loading" :rows="3" height="58px" />
    <XErrorState v-else-if="error" :message="error" @retry="load" />
    <div v-else class="admin-table-wrap">
      <table class="admin-table">
        <thead><tr><th>名称</th><th>标语</th><th>状态</th><th>排序</th><th class="text-right">操作</th></tr></thead>
        <tbody>
          <tr v-for="row in items" :key="String(row.id)">
            <td class="font-medium">{{ row.title }}</td>
            <td class="text-xs text-[var(--ink-muted)]">{{ row.tagline }}</td>
            <td><span class="badge-soft" :class="row.status === 'published' ? 'badge-ok' : 'badge-neutral'">{{ row.status === 'published' ? '展示中' : '草稿' }}</span></td>
            <td class="font-data text-xs">{{ row.sort }}</td>
            <td class="text-right space-x-2">
              <button type="button" class="btn-ghost !py-1 !px-2 !text-xs" aria-label="编辑项目" title="编辑项目" @click="openEdit(row)"><Edit3 class="w-3.5 h-3.5" /></button>
              <button type="button" class="btn-ghost !py-1 !px-2 !text-xs !text-[var(--danger)]" aria-label="删除项目" title="删除项目" @click="remove(Number(row.id))"><Trash2 class="w-3.5 h-3.5" /></button>
            </td>
          </tr>
          <tr v-if="!items.length"><td colspan="5" class="text-center text-xs text-[var(--ink-muted)] py-8">暂无项目展示位</td></tr>
        </tbody>
      </table>
    </div>

    <XDialog v-model:open="open" :title="editingId ? '编辑项目' : '新增项目'" max-width="620px">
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
          <div><label class="field-label">状态</label><select v-model="form.status" class="field-select"><option value="published">展示中</option><option value="draft">草稿</option></select></div>
          <div><label class="field-label">排序</label><input v-model.number="form.sort" type="number" class="field-input" /></div>
        </div>
        <div class="flex justify-end gap-2 pt-2">
          <button type="button" class="btn-ghost" @click="open = false">取消</button>
          <button type="submit" class="btn-ink" :disabled="saving">{{ saving ? '保存中…' : '保存' }}</button>
        </div>
      </form>
    </XDialog>
  </div>
</template>
