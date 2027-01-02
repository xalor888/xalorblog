<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { Upload, Trash2, Copy, Sparkles } from 'lucide-vue-next';
import { toast } from 'vue-sonner';
import { uploadApi } from '@/api';
import { askConfirm } from '@/utils/confirm';
import { isCanceledError } from '@/utils/format';
import XSkeleton from '@/components/ui/XSkeleton.vue';
import XErrorState from '@/components/ui/XErrorState.vue';
import XEmptyState from '@/components/ui/XEmptyState.vue';

const items = ref<Array<{ name: string; rel?: string; url: string; size: number; mtime: string; subdir?: string }>>([]);
const loading = ref(true);
const error = ref('');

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

async function onUpload(e: Event) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  try {
    await uploadApi.upload(file);
    toast.success('已上传');
    await load();
  } catch { /* handled */ } finally {
    input.value = '';
  }
}

async function copyUrl(url: string) {
  try {
    await navigator.clipboard.writeText(url);
    toast.success('链接已复制');
  } catch {
    toast.error('复制失败，请手动复制');
  }
}

async function remove(img: { name: string; rel?: string }) {
  const target = img.rel || img.name;
  if (!(await askConfirm({ title: '删除图片', message: `确认删除 ${target}？已引用它的页面将无法显示该图。`, destructive: true }))) return;
  try {
    await uploadApi.remove(target);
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
      <h1 class="font-display text-2xl sm:text-3xl font-normal">媒体库（{{ items.length }}）</h1>
      <div class="flex items-center gap-2">
        <button type="button" class="btn-ghost" @click="cleanup"><Sparkles class="w-4 h-4" /> 清理孤儿文件</button>
        <label class="btn-ink cursor-pointer">
          <Upload class="w-4 h-4" /> 上传图片
          <input type="file" accept="image/*" class="hidden" @change="onUpload" />
        </label>
      </div>
    </div>

    <XSkeleton v-if="loading" :rows="3" height="120px" />
    <XErrorState v-else-if="error" :message="error" @retry="load" />
    <XEmptyState v-else-if="!items.length" title="媒体库还是空的" description="点击右上角上传图片，或在编辑器中直接插入。" />
    <div v-else class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
      <div v-for="img in items" :key="img.rel || img.url" class="rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper-raised)] overflow-hidden flex flex-col">
        <div class="aspect-square bg-[var(--paper-wash)] overflow-hidden">
          <img :src="img.url" :alt="img.rel || img.name" class="w-full h-full object-cover" loading="lazy" />
        </div>
        <div class="p-2.5 flex items-center justify-between gap-2 text-xs">
          <span class="truncate text-[var(--ink-muted)] font-data" :title="img.rel || img.name">{{ img.rel || img.name }}</span>
          <div class="flex items-center gap-1 shrink-0">
            <button type="button" class="p-1.5 rounded hover:bg-[var(--paper-wash)] bg-transparent border-0 cursor-pointer" aria-label="复制图片地址" title="复制地址" @click="copyUrl(img.url)"><Copy class="w-3.5 h-3.5" /></button>
            <button type="button" class="p-1.5 rounded hover:bg-[var(--danger-soft)] text-[var(--danger)] bg-transparent border-0 cursor-pointer" aria-label="删除图片" title="删除" @click="remove(img)"><Trash2 class="w-3.5 h-3.5" /></button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
