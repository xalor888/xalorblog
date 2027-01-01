<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { Upload, Trash2, Copy, Sparkles } from 'lucide-vue-next';
import { toast } from 'vue-sonner';
import { uploadApi } from '@/api';
import { askConfirm } from '@/utils/confirm';

const items = ref<Array<{ name: string; url: string; size: number; mtime: string }>>([]);

async function load() {
  const res = await uploadApi.list().catch(() => []);
  items.value = Array.isArray(res) ? res : [];
}

async function onUpload(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0];
  if (!file) return;
  await uploadApi.upload(file);
  toast.success('已上传');
  await load();
}

async function copyUrl(url: string) {
  await navigator.clipboard.writeText(url);
  toast.success('链接已复制');
}

async function remove(name: string) {
  if (!(await askConfirm({ title: '删除图片', message: `确认删除 ${name}？已引用它的页面将无法显示该图。`, destructive: true }))) return;
  await uploadApi.remove(name);
  toast.success('已删除');
  await load();
}

async function cleanup() {
  const res = await uploadApi.cleanupOrphans();
  toast.success(`已清理 ${res.removed ?? 0} 个未引用文件`);
  await load();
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

    <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
      <div v-for="img in items" :key="img.name" class="rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper-raised)] overflow-hidden flex flex-col">
        <div class="aspect-square bg-[var(--paper-wash)] overflow-hidden">
          <img :src="img.url" :alt="img.name" class="w-full h-full object-cover" loading="lazy" />
        </div>
        <div class="p-2.5 flex items-center justify-between gap-2 text-xs">
          <span class="truncate text-[var(--ink-muted)] font-data">{{ img.name }}</span>
          <div class="flex items-center gap-1 shrink-0">
            <button type="button" class="p-1.5 rounded hover:bg-[var(--paper-wash)] bg-transparent border-0 cursor-pointer" aria-label="复制图片地址" title="复制地址" @click="copyUrl(img.url)"><Copy class="w-3.5 h-3.5" /></button>
            <button type="button" class="p-1.5 rounded hover:bg-[var(--danger-soft)] text-[var(--danger)] bg-transparent border-0 cursor-pointer" aria-label="删除图片" title="删除" @click="remove(img.name)"><Trash2 class="w-3.5 h-3.5" /></button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
