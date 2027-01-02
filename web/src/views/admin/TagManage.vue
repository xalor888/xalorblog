<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { GitMerge, Plus, Tag, Trash2, X } from 'lucide-vue-next';
import {
  DialogContent,
  DialogOverlay,
  DialogPortal,
  DialogRoot,
  DialogTitle,
} from 'reka-ui';
import { toast } from 'vue-sonner';
import { tagApi } from '@/api';
import { askConfirm } from '@/utils/confirm';
import { isCanceledError } from '@/utils/format';
import UiButton from '@/components/admin/ui/UiButton.vue';
import UiSelect from '@/components/admin/ui/UiSelect.vue';
import XSkeleton from '@/components/ui/XSkeleton.vue';
import XErrorState from '@/components/ui/XErrorState.vue';
import XEmptyState from '@/components/ui/XEmptyState.vue';

const items = ref<Array<Record<string, unknown>>>([]);
const name = ref('');
const loading = ref(true);
const error = ref('');
const saving = ref(false);

const mergeOpen = ref(false);
const mergeFrom = ref('');
const mergeTo = ref('');
const merging = ref(false);

const totalRefs = computed(() =>
  items.value.reduce((acc, t) => acc + Number(t.article_count ?? t.count ?? 0), 0),
);

const tagOptions = computed(() =>
  items.value.map((t) => ({
    value: String(t.id),
    label: `${String(t.name)}（${Number(t.article_count ?? t.count ?? 0)} 篇）`,
  })),
);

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

async function remove(id: number, label: string) {
  if (!(await askConfirm({ title: '删除标签', message: `确认删除「${label}」？已关联文章将自动移除该标签。`, destructive: true }))) return;
  try {
    await tagApi.remove(id);
    toast.success('已删除');
    await load();
  } catch { /* handled */ }
}

function openMerge() {
  mergeFrom.value = items.value[0] ? String(items.value[0].id) : '';
  mergeTo.value = items.value[1] ? String(items.value[1].id) : '';
  mergeOpen.value = true;
}

async function confirmMerge() {
  if (merging.value) return;
  const fromId = Number(mergeFrom.value);
  const toId = Number(mergeTo.value);
  if (!fromId || !toId || fromId === toId) {
    toast.warning('请选择两个不同的标签');
    return;
  }
  merging.value = true;
  try {
    await tagApi.merge(fromId, toId);
    toast.success('标签已合并');
    mergeOpen.value = false;
    await load();
  } catch { /* handled */ } finally {
    merging.value = false;
  }
}

onMounted(load);
</script>

<template>
  <div class="space-y-6 max-w-4xl">
    <div class="flex flex-wrap items-center justify-between gap-4">
      <div class="flex items-baseline gap-3">
        <h1 class="font-display text-2xl sm:text-3xl font-normal">标签管理</h1>
        <span v-if="!loading" class="text-xs font-data text-[var(--ink-muted)] tabular-nums">
          {{ items.length }} 个标签 · {{ totalRefs }} 次引用
        </span>
      </div>
      <UiButton v-if="items.length >= 2" variant="outline" size="sm" @click="openMerge">
        <GitMerge class="w-4 h-4" /> 合并标签
      </UiButton>
    </div>

    <form class="flex flex-wrap gap-3 p-4 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper-raised)]" @submit.prevent="add">
      <input
        v-model="name"
        class="field-input flex-1 min-w-[200px] max-w-xs"
        placeholder="输入新标签名…"
        aria-label="新标签名"
        required
      />
      <UiButton type="submit" :disabled="saving">
        <Plus class="w-4 h-4" /> {{ saving ? '添加中…' : '添加标签' }}
      </UiButton>
    </form>

    <XSkeleton v-if="loading" :rows="2" height="48px" />
    <XErrorState v-else-if="error" :message="error" @retry="load" />
    <XEmptyState v-else-if="!items.length" title="暂无标签" description="在上方输入名称添加第一个标签。" />
    <div v-else class="p-5 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper-raised)] flex flex-wrap gap-2.5">
      <div
        v-for="t in items"
        :key="String(t.id)"
        class="group inline-flex items-center gap-2 pl-3 pr-2 py-1.5 rounded-full border border-[var(--rule-strong)] bg-[var(--paper)] text-sm hover:border-[var(--ink)]/35 transition-colors"
      >
        <Tag class="w-3.5 h-3.5 text-[var(--ink-muted)] shrink-0" />
        <span>{{ t.name }}</span>
        <span class="font-data text-[11px] px-1.5 py-0.5 rounded-full bg-[var(--paper-wash)] text-[var(--ink-muted)] tabular-nums">
          {{ t.article_count ?? t.count ?? 0 }}
        </span>
        <button
          type="button"
          class="p-1 rounded-full text-[var(--ink-muted)] hover:text-[var(--danger)] hover:bg-[var(--danger-soft)] bg-transparent border-0 cursor-pointer transition-colors"
          :aria-label="`删除标签 ${t.name}`"
          @click="remove(Number(t.id), String(t.name))"
        >
          <Trash2 class="w-3.5 h-3.5" />
        </button>
      </div>
    </div>

    <!-- 合并标签弹窗 -->
    <DialogRoot v-model:open="mergeOpen">
      <DialogPortal>
        <DialogOverlay class="fixed inset-0 z-[170] bg-black/45 backdrop-blur-[2px]" />
        <DialogContent
          class="fixed left-1/2 top-1/2 z-[171] w-[calc(100vw-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-[var(--r-lg)] border border-[var(--rule)] bg-[var(--paper-raised)] p-6 shadow-[var(--shadow-float)] space-y-5"
        >
          <div class="flex items-center justify-between">
            <DialogTitle class="font-display text-lg font-normal">合并标签</DialogTitle>
            <button
              type="button"
              class="p-1 rounded hover:bg-[var(--paper-wash)] bg-transparent border-0 text-[var(--ink-muted)] cursor-pointer"
              aria-label="关闭"
              @click="mergeOpen = false"
            >
              <X class="w-4 h-4" />
            </button>
          </div>
          <div class="space-y-4">
            <div>
              <label class="field-label">源标签（合并后删除）</label>
              <UiSelect v-model="mergeFrom" :options="tagOptions" placeholder="选择源标签" aria-label="源标签" />
            </div>
            <div>
              <label class="field-label">目标标签（保留并累加引用）</label>
              <UiSelect v-model="mergeTo" :options="tagOptions" placeholder="选择目标标签" aria-label="目标标签" />
            </div>
          </div>
          <div class="flex justify-end gap-2 pt-2">
            <UiButton variant="outline" @click="mergeOpen = false">取消</UiButton>
            <UiButton variant="seal" :disabled="merging || !mergeFrom || !mergeTo || mergeFrom === mergeTo" @click="confirmMerge">
              <GitMerge class="w-4 h-4" /> {{ merging ? '合并中…' : '确认合并' }}
            </UiButton>
          </div>
        </DialogContent>
      </DialogPortal>
    </DialogRoot>
  </div>
</template>
