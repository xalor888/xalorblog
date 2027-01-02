<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { Search, ArrowUpRight } from 'lucide-vue-next';
import XDialog from './XDialog.vue';
import { articleApi } from '@/api';
import { formatShortDate, isCanceledError } from '@/utils/format';

const props = defineProps<{ open: boolean }>();
const emit = defineEmits<{ (e: 'update:open', value: boolean): void }>();

const router = useRouter();
const inputRef = ref<HTMLInputElement | null>(null);
const keyword = ref('');
const results = ref<Array<Record<string, unknown>>>([]);
const loading = ref(false);
const searched = ref(false);
let timer: ReturnType<typeof setTimeout> | null = null;
let reqId = 0;

watch(
  () => props.open,
  async (val) => {
    if (!val) {
      if (timer) clearTimeout(timer);
      reqId += 1;
      keyword.value = '';
      results.value = [];
      searched.value = false;
      loading.value = false;
    } else {
      await nextTick();
      inputRef.value?.focus();
    }
  },
);

watch(keyword, (val) => {
  if (timer) clearTimeout(timer);
  const q = val.trim();
  if (!q) {
    reqId += 1;
    results.value = [];
    searched.value = false;
    loading.value = false;
    return;
  }
  const currentReq = ++reqId;
  timer = setTimeout(async () => {
    loading.value = true;
    try {
      const res = await articleApi.list({ keyword: q, pageSize: 8 });
      if (currentReq !== reqId) return;
      results.value = Array.isArray(res?.items) ? res.items : [];
      searched.value = true;
    } catch (e) {
      if (currentReq !== reqId || isCanceledError(e)) return;
      results.value = [];
      searched.value = true;
    } finally {
      if (currentReq === reqId) loading.value = false;
    }
  }, 240);
});

onBeforeUnmount(() => {
  if (timer) clearTimeout(timer);
});

function go(slug: unknown) {
  emit('update:open', false);
  router.push(`/article/${encodeURIComponent(String(slug))}`);
}
</script>

<template>
  <XDialog :open="open" title="搜索文章" max-width="580px" @update:open="emit('update:open', $event)">
    <div class="relative">
      <Search class="w-4 h-4 text-[var(--ink-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
      <input
        ref="inputRef"
        v-model="keyword"
        type="search"
        class="field-input pl-10"
        placeholder="输入标题或关键词…"
        aria-label="搜索关键词"
      />
    </div>

    <div class="mt-4 max-h-[54svh] overflow-y-auto">
      <p v-if="loading" class="text-sm text-[var(--ink-muted)] py-6 text-center">检索中…</p>
      <p v-else-if="searched && !results.length" class="text-sm text-[var(--ink-muted)] py-6 text-center">
        没有找到匹配的文章。
      </p>
      <ul v-else-if="results.length" class="divide-y divide-[var(--rule)]">
        <li v-for="item in results" :key="String(item.id)">
          <button
            type="button"
            class="w-full text-left py-3 px-2 rounded-[var(--r-sm)] hover:bg-[var(--paper-wash)] transition-colors flex items-baseline justify-between gap-4 cursor-pointer"
            @click="go(item.slug)"
          >
            <div class="min-w-0">
              <div class="font-display text-base text-[var(--ink)] truncate">{{ item.title }}</div>
              <div v-if="item.summary" class="text-xs text-[var(--ink-muted)] mt-0.5 line-clamp-1">
                {{ item.summary }}
              </div>
            </div>
            <div class="shrink-0 flex items-center gap-1.5 font-data text-xs text-[var(--ink-muted)]">
              <span>{{ formatShortDate(item.published_at as string) }}</span>
              <ArrowUpRight class="w-3.5 h-3.5" />
            </div>
          </button>
        </li>
      </ul>
      <p v-else class="text-xs text-[var(--ink-muted)] py-4">
        按 <kbd class="px-1.5 py-0.5 rounded bg-[var(--paper-wash)] font-data">/</kbd> 或
        <kbd class="px-1.5 py-0.5 rounded bg-[var(--paper-wash)] font-data">Cmd+K</kbd> 随时唤起搜索。
      </p>
    </div>
  </XDialog>
</template>
