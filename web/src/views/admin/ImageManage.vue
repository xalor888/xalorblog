<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { Copy, Maximize2, Search, Sparkles, Trash2, Upload, X } from 'lucide-vue-next';
import { DialogContent, DialogOverlay, DialogPortal, DialogRoot, DialogTitle } from 'reka-ui';
import { toast } from 'vue-sonner';
import { uploadApi } from '@/api';
import { askConfirm } from '@/utils/confirm';
import { isCanceledError } from '@/utils/format';
import UiButton from '@/components/admin/ui/UiButton.vue';
import UiTabs from '@/components/admin/ui/UiTabs.vue';
import XSkeleton from '@/components/ui/XSkeleton.vue';
import XErrorState from '@/components/ui/XErrorState.vue';
import XEmptyState from '@/components/ui/XEmptyState.vue';

interface MediaItem {
  name: string;
  rel?: string;
  url: string;
  size: number;
  mtime: string;
  subdir?: string;
}

const items = ref<MediaItem[]>([]);
const activeDir = ref<'all' | 'regular' | 'ai'>('all');
const query = ref('');
const dragging = ref(false);
const uploading = ref(false);
const previewItem = ref<MediaItem | null>(null);
const loading = ref(true);
const error = ref('');

function isAiItem(img: MediaItem): boolean {
  const key = (img.subdir || img.rel || '').toLowerCase();
  return key === 'ai' || key.startsWith('ai/');
}

const aiCount = computed(() => items.value.filter(isAiItem).length);
const regularCount = computed(() => items.value.length - aiCount.value);

const dirTabs = computed(() => [
  { value: 'all', label: '全部', count: items.value.length },
  { value: 'regular', label: '常规', count: regularCount.value },
  { value: 'ai', label: 'AI', count: aiCount.value },
]);

const filtered = computed(() => {
  const q = query.value.trim().toLowerCase();
  return items.value.filter((img) => {
    if (activeDir.value === 'ai' && !isAiItem(img)) return false;
    if (activeDir.value === 'regular' && isAiItem(img)) return false;
    if (q && !(img.rel || img.name).toLowerCase().includes(q)) return false;
    return true;
  });
});

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

async function load() {
  loading.value = true;
  error.value = '';
  try {
    const res = await uploadApi.list();
    items.value = Array.isArray(res) ? res : [];
  } catch (e) {
    if (isCanceledError(e)) return;
    error.value = (e as Error).message || '媒体库加载失败';
  } finally {
    loading.value = false;
  }
}

async function uploadFiles(files: FileList | null) {
  if (!files?.length || uploading.value) return;
  uploading.value = true;
  let ok = 0;
  try {
    for (const file of Array.from(files)) {
      if (!file.type.startsWith('image/')) continue;
      await uploadApi.upload(file);
      ok += 1;
    }
    if (ok > 0) {
      toast.success(`已上传 ${ok} 张图片`);
      await load();
    }
  } catch { /* handled */ } finally {
    uploading.value = false;
  }
}

function onInputChange(e: Event) {
  const input = e.target as HTMLInputElement;
  void uploadFiles(input.files).finally(() => {
    input.value = '';
  });
}

function onDrop(e: DragEvent) {
  e.preventDefault();
  dragging.value = false;
  void uploadFiles(e.dataTransfer?.files || null);
}

async function copyUrl(url: string) {
  try {
    await navigator.clipboard.writeText(url);
    toast.success('链接已复制');
  } catch {
    toast.error('复制失败，请手动复制');
  }
}

async function remove(img: MediaItem) {
  const target = img.rel || img.name;
  if (!(await askConfirm({ title: '删除图片', message: `确认删除 ${target}？已引用它的页面将无法显示该图。`, destructive: true }))) return;
  try {
    await uploadApi.remove(target);
    if (previewItem.value?.url === img.url) previewItem.value = null;
    toast.success('已删除');
    await load();
  } catch { /* handled */ }
}

async function cleanup() {
  try {
    const res = await uploadApi.cleanupOrphans();
    toast.success(`已清理 ${res?.removed ?? 0} 个未引用文件`);
    await load();
  } catch { /* handled */ }
}

onMounted(load);
</script>

<template>
  <div class="space-y-6">
    <div class="flex flex-wrap items-center justify-between gap-4">
      <div class="flex items-baseline gap-3">
        <h1 class="font-display text-2xl sm:text-3xl font-normal">媒体库</h1>
        <span v-if="!loading" class="text-xs font-data text-[var(--ink-muted)] tabular-nums">{{ items.length }} 项</span>
      </div>
      <div class="flex items-center gap-2">
        <UiButton variant="outline" size="sm" @click="cleanup">
          <Sparkles class="w-4 h-4" /> 清理孤儿文件
        </UiButton>
        <label class="inline-flex h-9 px-4 items-center gap-2 rounded-[var(--r-sm)] bg-[var(--ink)] text-[var(--paper)] text-sm font-medium cursor-pointer hover:opacity-88 transition-opacity">
          <Upload class="w-4 h-4" /> {{ uploading ? '上传中…' : '上传图片' }}
          <input type="file" accept="image/*" multiple class="hidden" :disabled="uploading" @change="onInputChange" />
        </label>
      </div>
    </div>

    <!-- 拖拽上传区 -->
    <div
      class="rounded-[var(--r-md)] border-2 border-dashed px-6 py-7 text-center transition-colors"
      :class="dragging
        ? 'border-[var(--seal)] bg-[var(--seal-soft)]/50'
        : 'border-[var(--rule-strong)] bg-[var(--paper-raised)]/60 hover:border-[var(--ink)]/35'"
      @dragover.prevent="dragging = true"
      @dragleave="dragging = false"
      @drop="onDrop"
    >
      <Upload class="w-5 h-5 mx-auto text-[var(--ink-muted)] mb-2" />
      <p class="text-sm text-[var(--ink-soft)] m-0">拖放图片到这里批量上传</p>
      <p class="text-xs text-[var(--ink-muted)] mt-1 mb-0">支持 PNG、JPG、WebP、GIF</p>
    </div>

    <!-- 筛选栏 -->
    <div v-if="!loading && !error" class="flex flex-wrap items-center justify-between gap-3">
      <UiTabs v-model="activeDir" :items="dirTabs" variant="pill" />
      <div class="relative w-full sm:w-64">
        <Search class="w-4 h-4 text-[var(--ink-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input v-model="query" type="search" class="field-input !h-9 !pl-9 !text-sm" placeholder="搜索文件名…" aria-label="搜索媒体文件" />
      </div>
    </div>

    <XSkeleton v-if="loading" :rows="3" height="140px" />
    <XErrorState v-else-if="error" :message="error" @retry="load" />
    <XEmptyState v-else-if="!filtered.length" title="没有匹配的图片" description="上传新图片或切换目录筛选。" />
    <div v-else class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
      <article
        v-for="img in filtered"
        :key="img.rel || img.url"
        class="group rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper-raised)] overflow-hidden flex flex-col hover:border-[var(--ink)]/30 transition-colors"
      >
        <button
          type="button"
          class="relative aspect-square bg-[var(--paper-wash)] overflow-hidden border-0 p-0 cursor-zoom-in block w-full"
          :aria-label="`预览 ${img.rel || img.name}`"
          @click="previewItem = img"
        >
          <img :src="img.url" :alt="img.rel || img.name" class="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" loading="lazy" />
          <span class="absolute inset-0 bg-black/0 group-hover:bg-black/20 transition-colors flex items-center justify-center">
            <Maximize2 class="w-5 h-5 text-white opacity-0 group-hover:opacity-100 transition-opacity drop-shadow" />
          </span>
        </button>
        <div class="p-2.5 space-y-1.5">
          <div class="truncate text-xs font-data text-[var(--ink-soft)]" :title="img.rel || img.name">{{ img.rel || img.name }}</div>
          <div class="flex items-center justify-between gap-2">
            <span class="text-[11px] font-data text-[var(--ink-muted)] tabular-nums">{{ formatBytes(img.size) }}</span>
            <div class="flex items-center gap-0.5 shrink-0">
              <UiButton variant="ghost" size="icon" class="!h-7 !w-7" aria-label="复制图片地址" @click="copyUrl(img.url)">
                <Copy class="w-3.5 h-3.5" />
              </UiButton>
              <UiButton variant="ghost" size="icon" class="!h-7 !w-7 text-[var(--danger)] hover:bg-[var(--danger-soft)]" aria-label="删除图片" @click="remove(img)">
                <Trash2 class="w-3.5 h-3.5" />
              </UiButton>
            </div>
          </div>
        </div>
      </article>
    </div>

    <!-- 全屏灯箱预览 -->
    <DialogRoot :open="Boolean(previewItem)" @update:open="(v) => { if (!v) previewItem = null; }">
      <DialogPortal>
        <DialogOverlay class="fixed inset-0 z-[190] bg-black/75 backdrop-blur-sm" />
        <DialogContent
          v-if="previewItem"
          class="fixed left-1/2 top-1/2 z-[191] w-[calc(100vw-2rem)] max-w-4xl -translate-x-1/2 -translate-y-1/2 rounded-[var(--r-lg)] border border-[var(--rule)] bg-[var(--paper-raised)] overflow-hidden shadow-[var(--shadow-float)]"
        >
          <div class="flex items-center justify-between px-4 py-3 border-b border-[var(--rule)]">
            <DialogTitle class="text-sm font-data truncate pr-4">{{ previewItem.rel || previewItem.name }}</DialogTitle>
            <div class="flex items-center gap-2 shrink-0">
              <UiButton variant="outline" size="sm" @click="copyUrl(previewItem.url)"><Copy class="w-3.5 h-3.5" /> 复制链接</UiButton>
              <UiButton variant="ghost" size="icon" aria-label="关闭预览" @click="previewItem = null"><X class="w-4 h-4" /></UiButton>
            </div>
          </div>
          <div class="bg-[var(--paper-wash)] flex items-center justify-center max-h-[75vh] overflow-auto p-4">
            <img :src="previewItem.url" :alt="previewItem.rel || previewItem.name" class="max-h-[70vh] max-w-full object-contain rounded-[var(--r-sm)]" />
          </div>
        </DialogContent>
      </DialogPortal>
    </DialogRoot>
  </div>
</template>
