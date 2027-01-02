<script setup lang="ts">
/**
 * 改编自开源组件 vuepont/ai-elements-vue (Reasoning)，底层使用 Reka UI Collapsible：
 * - 流式推理期间自动展开并实时计时；
 * - 推理完成后 900ms 自动收起，可随时手动展开查看完整思考链。
 */
import { computed, ref, watch } from 'vue';
import { CollapsibleContent, CollapsibleRoot, CollapsibleTrigger } from 'reka-ui';
import { Brain, ChevronDown } from 'lucide-vue-next';
import AiShimmer from './AiShimmer.vue';

const props = withDefaults(
  defineProps<{
    content: string;
    isStreaming?: boolean;
    defaultOpen?: boolean;
  }>(),
  { isStreaming: false, defaultOpen: false },
);

const isOpen = ref(props.defaultOpen || props.isStreaming);
const elapsedSec = ref(0);
const hasAutoClosed = ref(false);
let startAt: number | null = null;
let autoCloseTimer: ReturnType<typeof setTimeout> | null = null;

watch(
  () => props.isStreaming,
  (streaming) => {
    if (streaming) {
      isOpen.value = true;
      hasAutoClosed.value = false;
      if (startAt === null) startAt = Date.now();
    } else if (startAt !== null) {
      elapsedSec.value = Math.max(1, Math.ceil((Date.now() - startAt) / 1000));
      startAt = null;
      if (!hasAutoClosed.value && isOpen.value) {
        if (autoCloseTimer) clearTimeout(autoCloseTimer);
        autoCloseTimer = setTimeout(() => {
          isOpen.value = false;
          hasAutoClosed.value = true;
        }, 900);
      }
    }
  },
  { immediate: true },
);

const label = computed(() => {
  if (props.isStreaming) return '正在深度思考…';
  if (elapsedSec.value > 0) return `已思考 ${elapsedSec.value} 秒`;
  return '查看思考过程';
});
</script>

<template>
  <CollapsibleRoot v-if="content || isStreaming" v-model:open="isOpen" class="mb-2.5">
    <CollapsibleTrigger
      class="inline-flex items-center gap-1.5 rounded-[var(--r-sm)] px-2 py-1 text-xs text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--paper-wash)] transition-colors cursor-pointer bg-transparent border-0"
    >
      <Brain class="w-3.5 h-3.5 shrink-0" />
      <AiShimmer v-if="isStreaming" :text="label" />
      <span v-else>{{ label }}</span>
      <ChevronDown
        class="w-3.5 h-3.5 shrink-0 transition-transform duration-200"
        :class="{ 'rotate-180': isOpen }"
      />
    </CollapsibleTrigger>
    <CollapsibleContent
      class="mt-1.5 pl-3 border-l-2 border-[var(--rule-strong)] text-xs leading-relaxed text-[var(--ink-muted)] whitespace-pre-wrap max-h-48 overflow-y-auto"
    >
      {{ content }}
    </CollapsibleContent>
  </CollapsibleRoot>
</template>
