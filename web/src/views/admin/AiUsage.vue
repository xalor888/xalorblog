<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { formatNumber } from '@xalor/shared';
import { aiApi } from '@/api';
import { isCanceledError } from '@/utils/format';
import XSkeleton from '@/components/ui/XSkeleton.vue';
import XErrorState from '@/components/ui/XErrorState.vue';

const data = ref<Record<string, unknown> | null>(null);
const days = ref(14);
const loading = ref(true);
const error = ref('');
let reqId = 0;

async function load() {
  const currentReq = ++reqId;
  loading.value = true;
  error.value = '';
  try {
    const res = await aiApi.usage(days.value);
    if (currentReq !== reqId) return;
    data.value = res;
  } catch (e) {
    if (currentReq !== reqId || isCanceledError(e)) return;
    error.value = (e as Error).message || 'AI 用量加载失败';
    data.value = null;
  } finally {
    if (currentReq === reqId) loading.value = false;
  }
}

onMounted(load);
</script>

<template>
  <div class="space-y-6">
    <div class="flex flex-wrap items-center justify-between gap-4">
      <h1 class="font-display text-2xl sm:text-3xl font-normal">AI 用量</h1>
      <div class="flex gap-2">
        <button
          v-for="d in [7, 14, 30]"
          :key="d"
          type="button"
          class="btn-ghost !py-1.5 !px-3 !text-xs"
          :class="{ '!bg-[var(--ink)] !text-[var(--paper)] !border-[var(--ink)]': days === d }"
          @click="days = d; load()"
        >
          近 {{ d }} 天
        </button>
      </div>
    </div>

    <XSkeleton v-if="loading" :rows="2" height="84px" />
    <XErrorState v-else-if="error" :message="error" @retry="load" />
    <div v-else-if="data" class="grid grid-cols-2 md:grid-cols-4 gap-4">
      <div class="p-5 rounded-[var(--r-md)] bg-[var(--paper-raised)] shadow-[var(--shadow-sheet)]">
        <div class="text-xs text-[var(--ink-muted)]">请求次数</div>
        <div class="mt-2 font-display text-3xl tabular-nums">{{ formatNumber((data.totals as any)?.calls ?? data.total_calls ?? 0) }}</div>
      </div>
      <div class="p-5 rounded-[var(--r-md)] bg-[var(--paper-raised)] shadow-[var(--shadow-sheet)]">
        <div class="text-xs text-[var(--ink-muted)]">总 Tokens</div>
        <div class="mt-2 font-display text-3xl tabular-nums">{{ formatNumber((data.totals as any)?.total_tokens ?? data.total_tokens ?? 0) }}</div>
      </div>
      <div class="p-5 rounded-[var(--r-md)] bg-[var(--paper-raised)] shadow-[var(--shadow-sheet)]">
        <div class="text-xs text-[var(--ink-muted)]">成功次数</div>
        <div class="mt-2 font-display text-3xl tabular-nums">{{ formatNumber((data.totals as any)?.ok_calls ?? 0) }}</div>
      </div>
      <div class="p-5 rounded-[var(--r-md)] bg-[var(--paper-raised)] shadow-[var(--shadow-sheet)]">
        <div class="text-xs text-[var(--ink-muted)]">平均耗时</div>
        <div class="mt-2 font-display text-3xl tabular-nums">{{ formatNumber((data.totals as any)?.avg_ms ?? 0) }} ms</div>
      </div>
    </div>
  </div>
</template>
