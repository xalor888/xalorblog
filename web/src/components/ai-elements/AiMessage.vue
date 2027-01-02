<script setup lang="ts">
/**
 * 改编自开源组件 vuepont/ai-elements-vue (Message / MessageContent / MessageActions)。
 */
import { ref, watch } from 'vue';
import { Check, Copy, CornerDownLeft, Sparkles, User } from 'lucide-vue-next';
import { toast } from 'vue-sonner';
import { renderMarkdown } from '@/utils/markdown';
import AiReasoning from './AiReasoning.vue';
import AiToolCall, { type AiToolEntry } from './AiToolCall.vue';
import AiSources, { type AiCitation } from './AiSources.vue';
import AiShimmer from './AiShimmer.vue';
import AiConfirmation, { type AiPendingConfirmation } from './AiConfirmation.vue';

export interface AiChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  reasoning?: string;
  isReasoning?: boolean;
  isStreaming?: boolean;
  tools?: AiToolEntry[];
  citations?: AiCitation[];
  confirmations?: AiPendingConfirmation[];
  error?: string;
}

const props = withDefaults(
  defineProps<{
    message: AiChatMessage;
    showInsert?: boolean;
  }>(),
  { showInsert: false },
);

const emit = defineEmits<{
  (e: 'insert', text: string): void;
  (e: 'confirm-action', id: string): void;
  (e: 'cancel-action', id: string): void;
}>();

const renderedHtml = ref('');
const copied = ref(false);
let renderSeq = 0;

watch(
  () => [props.message.content, props.message.role],
  async ([text, role]) => {
    if (role !== 'assistant' || !text) {
      renderedHtml.value = '';
      return;
    }
    const seq = ++renderSeq;
    try {
      const res = await renderMarkdown(text);
      if (seq === renderSeq) renderedHtml.value = res.html;
    } catch { /* ignore */ }
  },
  { immediate: true },
);

async function copyText() {
  try {
    await navigator.clipboard.writeText(props.message.content || '');
    copied.value = true;
    toast.success('已复制回复');
    setTimeout(() => (copied.value = false), 1600);
  } catch {
    toast.error('复制失败');
  }
}
</script>

<template>
  <div class="group flex gap-3" :class="message.role === 'user' ? 'justify-end' : 'justify-start'">
    <div
      v-if="message.role === 'assistant'"
      class="w-7 h-7 rounded-full border border-[var(--rule)] bg-[var(--paper-raised)] flex items-center justify-center shrink-0 mt-0.5 text-[var(--seal)]"
      aria-hidden="true"
    >
      <Sparkles class="w-3.5 h-3.5" />
    </div>

    <div
      class="min-w-0 max-w-[88%]"
      :class="message.role === 'user' ? 'rounded-[var(--r-md)] rounded-tr-[4px] bg-[var(--ink)] text-[var(--paper)] px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap' : 'flex-1'"
    >
      <template v-if="message.role === 'user'">
        {{ message.content }}
      </template>

      <template v-else>
        <!-- 工具调用时间线 -->
        <div v-if="message.tools?.length" class="flex flex-wrap gap-1.5 mb-2.5">
          <AiToolCall v-for="t in message.tools" :key="t.id" :tool="t" />
        </div>

        <!-- 思考链 -->
        <AiReasoning
          v-if="message.reasoning || message.isReasoning"
          :content="message.reasoning || ''"
          :is-streaming="message.isReasoning"
        />

        <!-- 正文 Markdown / 流式等待 -->
        <div
          v-if="renderedHtml"
          class="prose-article ai-md text-sm leading-relaxed"
          v-html="renderedHtml"
        />
        <p v-else-if="message.isStreaming && !message.reasoning" class="m-0 py-1">
          <AiShimmer :text="message.tools?.some((t) => t.state === 'running') ? '正在检索相关资料…' : '正在生成回答…'" />
        </p>

        <!-- 高危操作二次确认卡片 -->
        <div v-if="message.confirmations?.length" class="space-y-2 mb-2.5">
          <AiConfirmation
            v-for="c in message.confirmations"
            :key="c.id"
            :item="c"
            @confirm="(id) => emit('confirm-action', id)"
            @cancel="(id) => emit('cancel-action', id)"
          />
        </div>

        <p v-if="message.error" class="mt-2 mb-0 text-xs text-[var(--danger)]">{{ message.error }}</p>

        <!-- 参考来源 -->
        <AiSources v-if="message.citations?.length" :items="message.citations" />

        <!-- 操作条 -->
        <div
          v-if="message.content && !message.isStreaming"
          class="mt-2 flex items-center gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity"
        >
          <button
            type="button"
            class="inline-flex items-center gap-1 px-2 py-1 rounded-[var(--r-sm)] text-[11px] text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--paper-wash)] bg-transparent border-0 cursor-pointer transition-colors"
            @click="copyText"
          >
            <Check v-if="copied" class="w-3 h-3 text-[var(--ok)]" />
            <Copy v-else class="w-3 h-3" />
            <span>{{ copied ? '已复制' : '复制' }}</span>
          </button>
          <button
            v-if="showInsert"
            type="button"
            class="inline-flex items-center gap-1 px-2 py-1 rounded-[var(--r-sm)] text-[11px] text-[var(--seal)] hover:bg-[var(--seal-soft)] bg-transparent border-0 cursor-pointer transition-colors"
            @click="emit('insert', message.content)"
          >
            <CornerDownLeft class="w-3 h-3" />
            <span>插入正文</span>
          </button>
        </div>
      </template>
    </div>

    <div
      v-if="message.role === 'user'"
      class="w-7 h-7 rounded-full bg-[var(--paper-wash)] flex items-center justify-center shrink-0 mt-0.5 text-[var(--ink-muted)]"
      aria-hidden="true"
    >
      <User class="w-3.5 h-3.5" />
    </div>
  </div>
</template>

<style scoped>
.ai-md :deep(p) {
  margin: 0.45em 0;
}
.ai-md :deep(p:first-child) {
  margin-top: 0;
}
.ai-md :deep(p:last-child) {
  margin-bottom: 0;
}
.ai-md :deep(h1),
.ai-md :deep(h2),
.ai-md :deep(h3) {
  font-size: 1.05em;
  margin: 0.9em 0 0.4em;
}
.ai-md :deep(pre) {
  margin: 0.6em 0;
  font-size: 12px;
}
</style>
