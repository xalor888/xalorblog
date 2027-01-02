<script setup lang="ts">
/**
 * 改编自开源组件 vuepont/ai-elements-vue (Tool / ToolStatusBadge)。
 */
import { CheckCircle2, Loader2, XCircle } from 'lucide-vue-next';

export interface AiToolEntry {
  id: string;
  name: string;
  label: string;
  state: 'running' | 'completed' | 'error';
  ms?: number;
  count?: number;
}

defineProps<{ tool: AiToolEntry }>();
</script>

<template>
  <div
    class="inline-flex items-center gap-2 rounded-full border border-[var(--rule)] bg-[var(--paper-raised)] px-2.5 py-1 text-[11px] text-[var(--ink-soft)]"
  >
    <Loader2 v-if="tool.state === 'running'" class="w-3 h-3 text-[var(--seal)] animate-spin shrink-0" />
    <CheckCircle2 v-else-if="tool.state === 'completed'" class="w-3 h-3 text-[var(--ok)] shrink-0" />
    <XCircle v-else class="w-3 h-3 text-[var(--danger)] shrink-0" />
    <span class="truncate max-w-[200px]">{{ tool.label }}</span>
    <span v-if="tool.state === 'completed' && tool.count !== undefined" class="font-data text-[10px] text-[var(--ink-muted)] tabular-nums">
      {{ tool.count }} 条
    </span>
    <span v-if="tool.ms !== undefined && tool.state !== 'running'" class="font-data text-[10px] text-[var(--ink-muted)] tabular-nums">
      {{ tool.ms }}ms
    </span>
  </div>
</template>
