<script setup lang="ts">
/**
 * 改编自开源组件 vuepont/ai-elements-vue (Confirmation / ConfirmationActions / Accepted / Rejected)。
 * 用于后台 AI Agent 高危破坏性操作的人工二次确认闸门。
 */
import { AlertTriangle, CheckCircle2, XCircle } from 'lucide-vue-next';

export interface AiPendingConfirmation {
  id: string;
  tool: string;
  summary: string;
  args?: Record<string, unknown>;
  state: 'pending' | 'executing' | 'approved' | 'rejected' | 'error';
  resultNote?: string;
}

defineProps<{
  item: AiPendingConfirmation;
}>();

const emit = defineEmits<{
  (e: 'confirm', id: string): void;
  (e: 'cancel', id: string): void;
}>();
</script>

<template>
  <div
    class="mt-2.5 rounded-[var(--r-md)] border px-3.5 py-3 text-xs space-y-2.5"
    :class="
      item.state === 'approved'
        ? 'border-[var(--ok)]/30 bg-[var(--ok-soft)]/50'
        : item.state === 'rejected'
          ? 'border-[var(--rule)] bg-[var(--paper-wash)]/70'
          : item.state === 'error'
            ? 'border-[var(--danger)]/30 bg-[var(--danger-soft)]/50'
            : 'border-[var(--warn)]/40 bg-[var(--warn-soft)]/60'
    "
  >
    <div class="flex items-start gap-2">
      <CheckCircle2 v-if="item.state === 'approved'" class="w-4 h-4 text-[var(--ok)] shrink-0 mt-0.5" />
      <XCircle v-else-if="item.state === 'rejected' || item.state === 'error'" class="w-4 h-4 text-[var(--danger)] shrink-0 mt-0.5" />
      <AlertTriangle v-else class="w-4 h-4 text-[var(--warn)] shrink-0 mt-0.5" />

      <div class="min-w-0 flex-1 space-y-1">
        <div class="font-medium text-[var(--ink)] flex flex-wrap items-center gap-2">
          <span>{{ item.state === 'approved' ? '已确认执行' : item.state === 'rejected' ? '已取消操作' : item.state === 'error' ? '执行失败' : '需要确认高危操作' }}</span>
          <code class="font-data text-[10px] px-1.5 py-0.5 rounded bg-[var(--paper-raised)] border border-[var(--rule)] text-[var(--ink-muted)]">{{ item.tool }}</code>
        </div>
        <p class="m-0 text-[var(--ink-soft)] leading-relaxed">{{ item.summary }}</p>
        <p v-if="item.resultNote" class="m-0 text-[var(--ink-muted)] font-data text-[11px]">{{ item.resultNote }}</p>
      </div>
    </div>

    <div v-if="item.state === 'pending' || item.state === 'executing'" class="flex items-center justify-end gap-2">
      <button
        type="button"
        :disabled="item.state === 'executing'"
        class="h-7 px-3 rounded-[var(--r-sm)] border border-[var(--rule-strong)] bg-[var(--paper-raised)] text-[var(--ink-soft)] hover:text-[var(--ink)] text-xs cursor-pointer disabled:opacity-45"
        @click="emit('cancel', item.id)"
      >
        取消
      </button>
      <button
        type="button"
        :disabled="item.state === 'executing'"
        class="h-7 px-3 rounded-[var(--r-sm)] border-0 bg-[var(--seal)] text-[var(--seal-ink)] hover:bg-[var(--seal-hover)] text-xs font-medium cursor-pointer disabled:opacity-45"
        @click="emit('confirm', item.id)"
      >
        {{ item.state === 'executing' ? '执行中…' : '确认执行' }}
      </button>
    </div>
  </div>
</template>
