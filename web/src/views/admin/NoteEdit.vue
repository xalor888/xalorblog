<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  ArrowLeft,
  Bold,
  Code2,
  ImagePlus,
  Italic,
  Link2,
  List,
  Quote,
  Save,
  Upload,
  X,
} from 'lucide-vue-next';
import { toast } from 'vue-sonner';
import { noteApi, uploadApi } from '@/api';
import { adminHref } from '@/utils/adminPath';
import { estimateReadingStats, isCanceledError } from '@/utils/format';
import { renderMarkdown } from '@/utils/markdown';
import CodeMirrorEditor from '@/components/admin/CodeMirrorEditor.vue';
import UiButton from '@/components/admin/ui/UiButton.vue';
import UiBadge from '@/components/admin/ui/UiBadge.vue';
import UiSelect from '@/components/admin/ui/UiSelect.vue';
import UiSwitch from '@/components/admin/ui/UiSwitch.vue';
import UiTabs from '@/components/admin/ui/UiTabs.vue';
import UiTooltip from '@/components/admin/ui/UiTooltip.vue';
import XSkeleton from '@/components/ui/XSkeleton.vue';
import XErrorState from '@/components/ui/XErrorState.vue';

type EditorMode = 'edit' | 'split' | 'preview';

const route = useRoute();
const router = useRouter();
const isEdit = computed(() => Boolean(route.params.id));
const noteId = computed(() => Number(route.params.id || 0));
const draftKey = computed(() => `xalor_note_draft_${noteId.value || 'new'}`);

const editorRef = ref<InstanceType<typeof CodeMirrorEditor> | null>(null);
const content = ref('');
const mood = ref('');
const location = ref('');
const status = ref<'draft' | 'published'>('published');
const isPinned = ref(false);
const images = ref<string[]>([]);
const editorMode = ref<EditorMode>('edit');
const previewHtml = ref('');
const draftSavedAt = ref('');
const saving = ref(false);
const uploading = ref(false);
const loading = ref(true);
const error = ref('');
const ready = ref(false);

let previewTimer: ReturnType<typeof setTimeout> | null = null;
let previewSeq = 0;

const modeTabs = [
  { value: 'edit', label: '编辑' },
  { value: 'split', label: '分屏' },
  { value: 'preview', label: '预览' },
];

const statusOptions = [
  { value: 'published', label: '已发布' },
  { value: 'draft', label: '草稿' },
];

const readingStats = computed(() => estimateReadingStats(content.value));

watch([content, mood, location], () => {
  if (!ready.value) return;
  try {
    sessionStorage.setItem(draftKey.value, JSON.stringify({ content: content.value, mood: mood.value, location: location.value }));
    const now = new Date();
    draftSavedAt.value = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  } catch { /* ignore */ }
});

watch([content, editorMode], ([, mode]) => {
  if (mode === 'edit') return;
  if (previewTimer) clearTimeout(previewTimer);
  previewTimer = setTimeout(async () => {
    const seq = ++previewSeq;
    try {
      const html = (await renderMarkdown(content.value || '')).html;
      if (seq === previewSeq) previewHtml.value = html;
    } catch { /* ignore */ }
  }, mode === 'preview' ? 0 : 180);
});

function formatAction(action: 'bold' | 'italic' | 'link' | 'quote' | 'code' | 'list') {
  if (!editorRef.value) return;
  if (action === 'bold') editorRef.value.wrapSelection('**', '**', '加粗文字');
  else if (action === 'italic') editorRef.value.wrapSelection('*', '*', '斜体文字');
  else if (action === 'link') editorRef.value.wrapSelection('[', '](https://)', '链接');
  else if (action === 'quote') editorRef.value.wrapSelection('\n> ', '', '引用');
  else if (action === 'code') editorRef.value.wrapSelection('`', '`', 'code');
  else if (action === 'list') editorRef.value.wrapSelection('\n- ', '', '条目');
}

async function onUpload(e: Event, insertToBody = false) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  if (!insertToBody && images.value.length >= 9) {
    toast.warning('最多上传 9 张配图');
    input.value = '';
    return;
  }
  uploading.value = true;
  try {
    const res = await uploadApi.upload(file);
    if (insertToBody) {
      editorRef.value?.insertBlock(`\n![图片](${res.url})\n`);
      toast.success('已插入正文');
    } else {
      images.value.push(res.url);
      toast.success('配图已上传');
    }
  } catch { /* handled */ } finally {
    uploading.value = false;
    input.value = '';
  }
}

async function save() {
  if (saving.value || loading.value || error.value) return;
  if (!content.value.trim()) {
    toast.warning('手记内容不能为空');
    return;
  }
  saving.value = true;
  const keyToClear = draftKey.value;
  const payload = {
    content: content.value,
    mood: mood.value.trim(),
    location: location.value.trim(),
    status: status.value,
    is_pinned: isPinned.value,
    images: images.value,
  };
  try {
    if (isEdit.value) {
      await noteApi.update(noteId.value, payload);
      sessionStorage.removeItem(keyToClear);
      draftSavedAt.value = '';
      toast.success('已更新');
    } else {
      const res = await noteApi.create(payload);
      sessionStorage.removeItem(keyToClear);
      draftSavedAt.value = '';
      toast.success('已发布');
      router.replace(adminHref(`notes/${res.id}`));
    }
  } catch { /* handled */ } finally {
    saving.value = false;
  }
}

function onKeydown(e: KeyboardEvent) {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
    e.preventDefault();
    void save();
  }
}

async function load() {
  loading.value = true;
  error.value = '';
  ready.value = false;
  try {
    if (isEdit.value) {
      const d = await noteApi.adminDetail(noteId.value);
      content.value = String(d.content || '');
      mood.value = String(d.mood || '');
      location.value = String(d.location || '');
      status.value = d.status === 'published' ? 'published' : 'draft';
      isPinned.value = Boolean(d.is_pinned);
      images.value = Array.isArray(d.images) ? d.images.map(String) : [];
    } else {
      try {
        const raw = JSON.parse(sessionStorage.getItem(draftKey.value) || 'null') as { content?: string; mood?: string; location?: string } | null;
        if (raw?.content) {
          content.value = raw.content;
          mood.value = raw.mood || '';
          location.value = raw.location || '';
        }
      } catch { /* ignore */ }
    }
    ready.value = true;
  } catch (e) {
    if (isCanceledError(e)) return;
    error.value = (e as Error).message || '手记加载失败';
  } finally {
    loading.value = false;
  }
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown);
  void load();
});

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown);
  if (previewTimer) clearTimeout(previewTimer);
});
</script>

<template>
  <div class="space-y-5">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div class="flex items-center gap-3 min-w-0">
        <router-link :to="adminHref('notes')" class="no-underline">
          <UiButton variant="outline" size="sm"><ArrowLeft class="w-4 h-4" /> 返回</UiButton>
        </router-link>
        <h1 class="font-display text-xl sm:text-2xl font-normal">{{ isEdit ? '编辑手记' : '新建手记' }}</h1>
        <UiBadge :variant="status === 'published' ? 'ok' : 'warn'">{{ status === 'published' ? '已发布' : '草稿' }}</UiBadge>
      </div>
      <div v-if="!loading && !error" class="flex items-center gap-2">
        <UiTabs v-model="editorMode" :items="modeTabs" variant="pill" />
        <UiButton variant="default" :disabled="saving" @click="save">
          <Save class="w-4 h-4" /> {{ saving ? '保存中…' : '保存' }}
        </UiButton>
      </div>
    </div>

    <XSkeleton v-if="loading" :rows="4" height="60px" />
    <XErrorState v-else-if="error" :message="error" @retry="load" />
    <div v-else class="grid xl:grid-cols-[minmax(0,1fr)_316px] gap-5">
      <div class="space-y-3 min-w-0">
        <div
          v-if="editorMode !== 'preview'"
          class="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper-raised)]"
        >
          <div class="flex items-center gap-0.5">
            <UiTooltip text="加粗" side="top"><UiButton variant="ghost" size="icon" aria-label="加粗" @click="formatAction('bold')"><Bold class="w-4 h-4" /></UiButton></UiTooltip>
            <UiTooltip text="斜体" side="top"><UiButton variant="ghost" size="icon" aria-label="斜体" @click="formatAction('italic')"><Italic class="w-4 h-4" /></UiButton></UiTooltip>
            <UiTooltip text="引用" side="top"><UiButton variant="ghost" size="icon" aria-label="引用" @click="formatAction('quote')"><Quote class="w-4 h-4" /></UiButton></UiTooltip>
            <UiTooltip text="列表" side="top"><UiButton variant="ghost" size="icon" aria-label="列表" @click="formatAction('list')"><List class="w-4 h-4" /></UiButton></UiTooltip>
            <UiTooltip text="链接" side="top"><UiButton variant="ghost" size="icon" aria-label="链接" @click="formatAction('link')"><Link2 class="w-4 h-4" /></UiButton></UiTooltip>
            <UiTooltip text="行内代码" side="top"><UiButton variant="ghost" size="icon" aria-label="行内代码" @click="formatAction('code')"><Code2 class="w-4 h-4" /></UiButton></UiTooltip>
            <label class="inline-flex h-8 items-center gap-1.5 px-2.5 rounded-[var(--r-sm)] text-xs text-[var(--ink-soft)] hover:bg-[var(--paper-wash)] hover:text-[var(--ink)] cursor-pointer transition-colors">
              <ImagePlus class="w-4 h-4" />
              <span class="hidden sm:inline">插图</span>
              <input type="file" accept="image/*" class="hidden" :disabled="uploading" @change="onUpload($event, true)" />
            </label>
          </div>
          <span v-if="draftSavedAt" class="text-[11px] font-data text-[var(--ink-muted)] px-1.5">本地暂存 {{ draftSavedAt }}</span>
        </div>

        <div class="grid gap-4" :class="editorMode === 'split' ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1'">
          <CodeMirrorEditor
            v-show="editorMode !== 'preview'"
            ref="editorRef"
            v-model="content"
            placeholder="记下此刻的想法…"
            min-height="360px"
            class="min-w-0"
          />
          <div
            v-if="editorMode !== 'edit'"
            class="rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper-raised)] p-5 min-h-[360px] max-h-[560px] overflow-y-auto min-w-0"
          >
            <div class="text-[11px] font-data text-[var(--ink-muted)] pb-2.5 mb-3 border-b border-[var(--rule)]">实时预览</div>
            <div v-if="previewHtml" class="prose-article text-[15px]" v-html="previewHtml" />
            <p v-else class="text-sm text-[var(--ink-muted)] m-0">在这里查看渲染后的手记效果…</p>
          </div>
        </div>

        <div class="px-1 text-xs font-data text-[var(--ink-muted)] tabular-nums">
          {{ readingStats.words }} 字 · ⌘S 保存
        </div>
      </div>

      <aside class="space-y-4 p-5 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper-raised)] h-fit">
        <div class="text-xs font-medium text-[var(--ink-muted)] pb-2 border-b border-[var(--rule)]">手记属性</div>
        <div>
          <label class="field-label">发布状态</label>
          <UiSelect v-model="status" :options="statusOptions" aria-label="发布状态" />
        </div>
        <div>
          <label class="field-label" for="note-mood">心情</label>
          <input id="note-mood" v-model="mood" type="text" class="field-input" placeholder="如：平静 / 晴朗" />
        </div>
        <div>
          <label class="field-label" for="note-loc">地点</label>
          <input id="note-loc" v-model="location" type="text" class="field-input" placeholder="如：上海" />
        </div>
        <div class="flex items-center justify-between text-sm pt-2 border-t border-[var(--rule)]">
          <label for="note-pin" class="cursor-pointer text-[var(--ink-soft)]">置顶手记</label>
          <UiSwitch id="note-pin" v-model="isPinned" aria-label="置顶手记" />
        </div>
        <div class="pt-2 border-t border-[var(--rule)]">
          <div class="flex items-center justify-between mb-2">
            <span class="field-label !mb-0">配图</span>
            <span class="text-xs font-data text-[var(--ink-muted)] tabular-nums">{{ images.length }} / 9</span>
          </div>
          <label
            class="inline-flex h-9 w-full items-center justify-center gap-2 rounded-[var(--r-sm)] border border-dashed border-[var(--rule-strong)] text-xs text-[var(--ink-soft)] hover:bg-[var(--paper-wash)] hover:text-[var(--ink)] cursor-pointer transition-colors"
            :class="{ 'opacity-45 pointer-events-none': images.length >= 9 || uploading }"
          >
            <Upload class="w-3.5 h-3.5" /> {{ uploading ? '上传中…' : '上传配图' }}
            <input type="file" accept="image/*" class="hidden" :disabled="images.length >= 9 || uploading" @change="onUpload($event, false)" />
          </label>
          <div v-if="images.length" class="grid grid-cols-3 gap-2 mt-3">
            <div v-for="(img, idx) in images" :key="`${img}-${idx}`" class="relative group aspect-square rounded-[var(--r-sm)] overflow-hidden border border-[var(--rule)] bg-[var(--paper-wash)]">
              <img :src="img" :alt="`配图 ${idx + 1}`" class="w-full h-full object-cover" />
              <button
                type="button"
                class="absolute top-1 right-1 bg-black/70 hover:bg-black text-white rounded-full w-5 h-5 inline-flex items-center justify-center border-0 cursor-pointer transition-opacity"
                :aria-label="`移除第 ${idx + 1} 张配图`"
                @click="images.splice(idx, 1)"
              >
                <X class="w-3 h-3" />
              </button>
            </div>
          </div>
        </div>
      </aside>
    </div>
  </div>
</template>
