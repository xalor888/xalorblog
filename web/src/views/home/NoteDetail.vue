<script setup lang="ts">
import { onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { ArrowLeft, Heart, MapPin } from 'lucide-vue-next';
import { toast } from 'vue-sonner';
import { noteApi } from '@/api';
import { renderMarkdown } from '@/utils/markdown';
import { formatShortDate, isCanceledError } from '@/utils/format';
import NoteImages from '@/components/home/NoteImages.vue';
import XSkeleton from '@/components/ui/XSkeleton.vue';
import XErrorState from '@/components/ui/XErrorState.vue';

const route = useRoute();
const note = ref<Record<string, unknown> | null>(null);
const html = ref('');
const loading = ref(true);
const error = ref('');
const liking = ref(false);
let reqId = 0;

async function load() {
  const currentReq = ++reqId;
  loading.value = true;
  error.value = '';
  note.value = null;
  html.value = '';
  try {
    const id = String(route.params.id || '');
    const data = await noteApi.detail(id);
    if (currentReq !== reqId) return;
    note.value = data;
    const rendered = await renderMarkdown(String(data?.content || ''));
    if (currentReq !== reqId) return;
    html.value = rendered.html;
  } catch (e) {
    if (currentReq !== reqId || isCanceledError(e)) return;
    error.value = (e as Error).message || '手记加载失败';
  } finally {
    if (currentReq === reqId) loading.value = false;
  }
}

async function onLike() {
  if (!note.value || liking.value) return;
  liking.value = true;
  try {
    const res = await noteApi.like(String(note.value.id));
    note.value.likes = res.likes;
    toast.success('已点亮');
  } catch { /* toast handled */ } finally {
    liking.value = false;
  }
}

onMounted(load);
watch(() => route.params.id, load);
</script>

<template>
  <article class="editorial-container py-12 sm:py-20 max-w-3xl">
    <router-link to="/notes" class="inline-flex items-center gap-1.5 text-sm text-[var(--ink-muted)] hover:text-[var(--ink)] no-underline mb-8">
      <ArrowLeft class="w-4 h-4" /> 返回手记
    </router-link>

    <XSkeleton v-if="loading" :rows="4" height="72px" />
    <XErrorState v-else-if="error" :message="error" @retry="load" />
    <template v-else-if="note">
      <h1 class="sr-only">手记 {{ formatShortDate(note.published_at as string) }}</h1>
      <header class="pb-6 border-b border-[var(--rule)] flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-data text-[var(--ink-muted)]">
        <time>{{ formatShortDate(note.published_at as string) }}</time>
        <span v-if="note.mood">{{ note.mood }}</span>
        <span v-if="note.location" class="inline-flex items-center gap-1">
          <MapPin class="w-3.5 h-3.5" /> {{ note.location }}
        </span>
      </header>

      <div class="prose-article mt-8" v-html="html" />
      <NoteImages v-if="Array.isArray(note.images)" :images="note.images as string[]" />

      <div class="mt-12 pt-6 border-t border-[var(--rule)] flex items-center justify-between">
        <button type="button" class="btn-ghost" :disabled="liking" @click="onLike">
          <Heart class="w-4 h-4" />
          <span>赞 {{ note.likes || 0 }}</span>
        </button>
      </div>
    </template>
  </article>
</template>
