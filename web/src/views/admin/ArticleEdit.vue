<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  ArrowLeft,
  Bold,
  Code2,
  Heading2,
  Heading3,
  ImagePlus,
  Italic,
  Link2,
  List,
  Quote,
  Save,
  SlidersHorizontal,
  Upload,
} from 'lucide-vue-next';
import { toast } from 'vue-sonner';
import { articleApi, categoryApi, draftApi, tagApi, uploadApi } from '@/api';
import { adminHref } from '@/utils/adminPath';
import { estimateReadingStats, isCanceledError, safeCover } from '@/utils/format';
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
const articleId = computed(() => Number(route.params.id || 0));

const editorRef = ref<InstanceType<typeof CodeMirrorEditor> | null>(null);
const title = ref('');
const slug = ref('');
const summary = ref('');
const cover = ref('');
const content = ref('');
const status = ref<'draft' | 'published'>('draft');
const isTop = ref(false);
const allowComment = ref(true);
const categoryId = ref<string>('');
const selectedTagIds = ref<number[]>([]);
const categories = ref<Array<Record<string, unknown>>>([]);
const tags = ref<Array<Record<string, unknown>>>([]);

const editorMode = ref<EditorMode>('split');
const showMetaInSplit = ref(true);
const previewHtml = ref('');
const renderingPreview = ref(false);
const saving = ref(false);
const uploadingInline = ref(false);
const loading = ref(true);
const error = ref('');

let previewTimer: ReturnType<typeof setTimeout> | null = null;
let previewSeq = 0;

const modeTabs = [
  { value: 'edit', label: '编辑' },
  { value: 'split', label: '分屏' },
  { value: 'preview', label: '预览' },
];

const statusOptions = [
  { value: 'draft', label: '草稿' },
  { value: 'published', label: '已发布' },
];

const categoryOptions = computed(() => [
  { value: '', label: '未分类' },
  ...categories.value.map((c) => ({ value: String(c.id), label: String(c.name || '') })),
]);

const readingStats = computed(() => estimateReadingStats(content.value));

async function refreshPreview() {
  const seq = ++previewSeq;
  renderingPreview.value = true;
  try {
    const html = (await renderMarkdown(content.value || '')).html;
    if (seq === previewSeq) previewHtml.value = html;
  } catch {
    if (seq === previewSeq) toast.error('预览渲染失败');
  } finally {
    if (seq === previewSeq) renderingPreview.value = false;
  }
}

watch([content, editorMode], ([, mode]) => {
  if (mode === 'edit') return;
  if (previewTimer) clearTimeout(previewTimer);
  previewTimer = setTimeout(() => {
    void refreshPreview();
  }, mode === 'preview' ? 0 : 180);
});

function formatAction(action: 'h2' | 'h3' | 'bold' | 'italic' | 'link' | 'quote' | 'code' | 'list') {
  if (!editorRef.value) return;
  if (action === 'h2') editorRef.value.wrapSelection('\n## ', '', '二级标题');
  else if (action === 'h3') editorRef.value.wrapSelection('\n### ', '', '三级标题');
  else if (action === 'bold') editorRef.value.wrapSelection('**', '**', '加粗文字');
  else if (action === 'italic') editorRef.value.wrapSelection('*', '*', '斜体文字');
  else if (action === 'link') editorRef.value.wrapSelection('[', '](https://)', '链接文字');
  else if (action === 'quote') editorRef.value.wrapSelection('\n> ', '', '引用内容');
  else if (action === 'code') editorRef.value.wrapSelection('\n```ts\n', '\n```\n', '// code');
  else if (action === 'list') editorRef.value.wrapSelection('\n- ', '', '列表项');
}

async function onUploadCover(e: Event) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  try {
    const res = await uploadApi.upload(file);
    cover.value = res.url;
    toast.success('封面已上传');
  } catch { /* handled */ } finally {
    input.value = '';
  }
}

async function onUploadInlineImage(e: Event) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  uploadingInline.value = true;
  try {
    const res = await uploadApi.upload(file);
    const alt = file.name.replace(/\.[^.]+$/, '').replace(/[\[\]]/g, '') || '图片';
    editorRef.value?.insertBlock(`\n![${alt}](${res.url})\n`);
    toast.success('图片已插入正文');
  } catch { /* handled */ } finally {
    uploadingInline.value = false;
    input.value = '';
  }
}

function toggleTag(id: number) {
  const idx = selectedTagIds.value.indexOf(id);
  if (idx >= 0) selectedTagIds.value.splice(idx, 1);
  else selectedTagIds.value.push(id);
}

async function save() {
  if (saving.value || loading.value || error.value) return;
  if (!title.value.trim() || !content.value.trim()) {
    toast.warning('标题与正文不能为空');
    return;
  }
  saving.value = true;
  const payload = {
    title: title.value.trim(),
    slug: slug.value.trim() || undefined,
    summary: summary.value.trim(),
    cover: cover.value.trim(),
    content: content.value,
    status: status.value,
    is_top: isTop.value,
    allow_comment: allowComment.value,
    category_id: categoryId.value === '' ? null : Number(categoryId.value),
    tags: selectedTagIds.value,
  };
  try {
    if (isEdit.value) {
      await articleApi.update(articleId.value, payload);
      await draftApi.remove(articleId.value).catch(() => {});
      toast.success('已更新');
    } else {
      const res = await articleApi.create(payload);
      toast.success('已创建');
      router.replace(adminHref(`articles/${res.id}`));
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
  try {
    const [cats, tgs] = await Promise.all([categoryApi.list().catch(() => []), tagApi.list().catch(() => [])]);
    categories.value = Array.isArray(cats) ? cats : [];
    tags.value = Array.isArray(tgs) ? tgs : [];
    if (isEdit.value) {
      const d = await articleApi.adminDetail(articleId.value);
      title.value = String(d.title || '');
      slug.value = String(d.slug || '');
      summary.value = String(d.summary || '');
      cover.value = String(d.cover || '');
      content.value = String(d.content || '');
      status.value = d.status === 'published' ? 'published' : 'draft';
      isTop.value = Boolean(d.is_top);
      allowComment.value = d.allow_comment !== false;
      categoryId.value = d.category_id ? String(d.category_id) : '';
      selectedTagIds.value = Array.isArray(d.tags)
        ? (d.tags as Array<number | { id: number }>).map((t) => (typeof t === 'number' ? t : Number(t.id))).filter((n) => Number.isFinite(n) && n > 0)
        : [];
    }
    if (editorMode.value !== 'edit') void refreshPreview();
  } catch (e) {
    if (isCanceledError(e)) return;
    error.value = (e as Error).message || '文章加载失败';
  } finally {
    loading.value = false;
  }
}

onMounted(() => {
  if (window.innerWidth < 1024) editorMode.value = 'edit';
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
    <!-- 顶部工具栏 -->
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div class="flex items-center gap-3 min-w-0">
        <router-link :to="adminHref('articles')" class="no-underline">
          <UiButton variant="outline" size="sm">
            <ArrowLeft class="w-4 h-4" /> 返回
          </UiButton>
        </router-link>
        <div class="flex items-center gap-2.5 min-w-0">
          <h1 class="font-display text-xl sm:text-2xl font-normal truncate">{{ isEdit ? '编辑文章' : '新建文章' }}</h1>
          <UiBadge :variant="status === 'published' ? 'ok' : 'warn'">
            {{ status === 'published' ? '已发布' : '草稿' }}
          </UiBadge>
        </div>
      </div>

      <div v-if="!loading && !error" class="flex flex-wrap items-center gap-2">
        <UiTabs v-model="editorMode" :items="modeTabs" variant="pill" />
        <UiTooltip text="显示 / 隐藏文章属性">
          <UiButton
            v-if="editorMode === 'split'"
            :variant="showMetaInSplit ? 'secondary' : 'outline'"
            size="icon"
            class="!h-9 !w-9 hidden xl:inline-flex"
            aria-label="切换文章属性栏"
            @click="showMetaInSplit = !showMetaInSplit"
          >
            <SlidersHorizontal class="w-4 h-4" />
          </UiButton>
        </UiTooltip>
        <UiButton variant="default" :disabled="saving" @click="save">
          <Save class="w-4 h-4" /> {{ saving ? '保存中…' : '保存' }}
        </UiButton>
      </div>
    </div>

    <XSkeleton v-if="loading" :rows="6" height="64px" />
    <XErrorState v-else-if="error" :message="error" @retry="load" />
    <div
      v-else
      class="grid gap-5"
      :class="editorMode === 'split' && !showMetaInSplit ? 'grid-cols-1' : 'xl:grid-cols-[minmax(0,1fr)_316px]'"
    >
      <!-- 主写作区 -->
      <div class="space-y-3 min-w-0">
        <input
          v-model="title"
          type="text"
          class="w-full h-12 px-4 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper-raised)] font-display text-xl sm:text-2xl text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:outline-none focus:border-[var(--seal)] focus:ring-2 focus:ring-[var(--seal-soft)] transition-all"
          placeholder="输入文章标题…"
          aria-label="文章标题"
        />

        <!-- Markdown 快捷栏 -->
        <div
          v-if="editorMode !== 'preview'"
          class="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper-raised)]"
        >
          <div class="flex flex-wrap items-center gap-0.5">
            <UiTooltip text="二级标题" side="top">
              <UiButton variant="ghost" size="icon" aria-label="二级标题" @click="formatAction('h2')"><Heading2 class="w-4 h-4" /></UiButton>
            </UiTooltip>
            <UiTooltip text="三级标题" side="top">
              <UiButton variant="ghost" size="icon" aria-label="三级标题" @click="formatAction('h3')"><Heading3 class="w-4 h-4" /></UiButton>
            </UiTooltip>
            <span class="mx-1 h-4 w-px bg-[var(--rule)]" />
            <UiTooltip text="加粗" side="top">
              <UiButton variant="ghost" size="icon" aria-label="加粗" @click="formatAction('bold')"><Bold class="w-4 h-4" /></UiButton>
            </UiTooltip>
            <UiTooltip text="斜体" side="top">
              <UiButton variant="ghost" size="icon" aria-label="斜体" @click="formatAction('italic')"><Italic class="w-4 h-4" /></UiButton>
            </UiTooltip>
            <UiTooltip text="引用" side="top">
              <UiButton variant="ghost" size="icon" aria-label="引用" @click="formatAction('quote')"><Quote class="w-4 h-4" /></UiButton>
            </UiTooltip>
            <UiTooltip text="列表" side="top">
              <UiButton variant="ghost" size="icon" aria-label="列表" @click="formatAction('list')"><List class="w-4 h-4" /></UiButton>
            </UiTooltip>
            <span class="mx-1 h-4 w-px bg-[var(--rule)]" />
            <UiTooltip text="链接" side="top">
              <UiButton variant="ghost" size="icon" aria-label="插入链接" @click="formatAction('link')"><Link2 class="w-4 h-4" /></UiButton>
            </UiTooltip>
            <UiTooltip text="代码块" side="top">
              <UiButton variant="ghost" size="icon" aria-label="插入代码块" @click="formatAction('code')"><Code2 class="w-4 h-4" /></UiButton>
            </UiTooltip>
            <label
              class="inline-flex h-8 items-center gap-1.5 px-2.5 rounded-[var(--r-sm)] text-xs text-[var(--ink-soft)] hover:bg-[var(--paper-wash)] hover:text-[var(--ink)] cursor-pointer transition-colors"
              :class="{ 'opacity-50 pointer-events-none': uploadingInline }"
            >
              <ImagePlus class="w-4 h-4" />
              <span class="hidden sm:inline">{{ uploadingInline ? '上传中…' : '插入图片' }}</span>
              <input type="file" accept="image/*" class="hidden" :disabled="uploadingInline" @change="onUploadInlineImage" />
            </label>
          </div>
          <span class="text-[11px] font-data text-[var(--ink-muted)] hidden sm:inline px-1.5">⌘S 保存</span>
        </div>

        <!-- 编辑 / 分屏 / 预览主体 -->
        <div
          class="grid gap-4 items-stretch"
          :class="editorMode === 'split' ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1'"
        >
          <CodeMirrorEditor
            v-show="editorMode !== 'preview'"
            ref="editorRef"
            v-model="content"
            min-height="520px"
            class="min-w-0 h-[520px] xl:h-[calc(100vh-290px)] overflow-y-auto"
          />
          <div
            v-if="editorMode !== 'edit'"
            class="split-preview rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper-raised)] p-5 sm:p-6 h-[520px] xl:h-[calc(100vh-290px)] overflow-y-auto min-w-0"
          >
            <div class="flex items-center justify-between pb-3 mb-4 border-b border-[var(--rule)] text-[11px] font-data text-[var(--ink-muted)]">
              <span>实时预览</span>
              <span v-if="renderingPreview">更新中…</span>
            </div>
            <div v-if="previewHtml" class="prose-article text-[14.5px]" v-html="previewHtml" />
            <p v-else class="text-sm text-[var(--ink-muted)] m-0">正文内容将在这里实时渲染…</p>
          </div>
        </div>

        <!-- 底部字数与阅读时长 -->
        <div class="flex flex-wrap items-center justify-between gap-2 px-1 text-xs font-data text-[var(--ink-muted)] tabular-nums">
          <span>{{ readingStats.words }} 字 · 约 {{ readingStats.minutes }} 分钟阅读</span>
          <span v-if="slug">/{{ slug }}</span>
        </div>
      </div>

      <!-- 文章属性侧栏 -->
      <aside
        v-show="!(editorMode === 'split' && !showMetaInSplit)"
        class="space-y-4 p-5 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper-raised)] h-fit"
      >
        <div class="text-xs font-medium text-[var(--ink-muted)] pb-2 border-b border-[var(--rule)]">文章属性</div>

        <div class="grid sm:grid-cols-2 xl:grid-cols-1 gap-4">
          <div>
            <label class="field-label">发布状态</label>
            <UiSelect v-model="status" :options="statusOptions" aria-label="发布状态" />
          </div>
          <div>
            <label class="field-label">分类</label>
            <UiSelect v-model="categoryId" :options="categoryOptions" placeholder="选择分类" aria-label="分类" />
          </div>
        </div>

        <div>
          <label class="field-label" for="art-slug">URL Slug（可选）</label>
          <input id="art-slug" v-model="slug" type="text" class="field-input font-mono text-xs" placeholder="my-article" />
        </div>

        <div>
          <label class="field-label" for="art-cover">封面图 URL</label>
          <div class="flex gap-2">
            <input id="art-cover" v-model="cover" type="text" class="field-input flex-1 text-xs min-w-0" placeholder="/uploads/..." />
            <label class="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--r-sm)] border border-[var(--rule-strong)] bg-[var(--paper-raised)] hover:bg-[var(--paper-wash)] cursor-pointer transition-colors" title="上传封面">
              <Upload class="w-4 h-4 text-[var(--ink-soft)]" />
              <input type="file" accept="image/*" class="hidden" @change="onUploadCover" />
            </label>
          </div>
          <img
            v-if="safeCover(cover)"
            :src="safeCover(cover)"
            alt="封面预览"
            class="mt-2.5 w-full h-32 object-cover rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--paper-wash)]"
          />
        </div>

        <div>
          <label class="field-label" for="art-summary">摘要</label>
          <textarea id="art-summary" v-model="summary" rows="3" class="field-textarea text-sm" placeholder="简短描述这篇文章…" />
        </div>

        <div v-if="tags.length">
          <label class="field-label">标签</label>
          <div class="flex flex-wrap gap-1.5">
            <button
              v-for="t in tags"
              :key="String(t.id)"
              type="button"
              class="px-2.5 py-1 rounded-full text-xs border transition-colors cursor-pointer"
              :class="selectedTagIds.includes(Number(t.id))
                ? 'border-[var(--seal)] bg-[var(--seal-soft)] text-[var(--seal)] font-medium'
                : 'border-[var(--rule-strong)] bg-transparent text-[var(--ink-soft)] hover:text-[var(--ink)] hover:border-[var(--ink)]/35'"
              @click="toggleTag(Number(t.id))"
            >
              {{ t.name }}
            </button>
          </div>
        </div>

        <div class="space-y-3 pt-3 border-t border-[var(--rule)]">
          <div class="flex items-center justify-between text-sm">
            <label for="art-top" class="cursor-pointer text-[var(--ink-soft)]">置顶文章</label>
            <UiSwitch id="art-top" v-model="isTop" aria-label="置顶文章" />
          </div>
          <div class="flex items-center justify-between text-sm">
            <label for="art-cmt" class="cursor-pointer text-[var(--ink-soft)]">允许评论</label>
            <UiSwitch id="art-cmt" v-model="allowComment" aria-label="允许评论" />
          </div>
        </div>
      </aside>
    </div>
  </div>
</template>

<style scoped>
.split-preview :deep(.prose-article h1) {
  font-size: 1.55rem;
  line-height: 1.3;
  margin-top: 0;
}
.split-preview :deep(.prose-article h2) {
  font-size: 1.25rem;
  line-height: 1.35;
}
</style>
