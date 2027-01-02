<script setup lang="ts">
/**
 * 改编自开源组件 vuepont/ai-elements-vue (Conversation / ConversationScrollButton)。
 */
import { nextTick, onMounted, ref, watch } from 'vue';
import { ArrowDown, Sparkles } from 'lucide-vue-next';

const props = withDefaults(
  defineProps<{
    autoScrollKey?: string | number;
    emptyTitle?: string;
    emptyDescription?: string;
    isEmpty?: boolean;
  }>(),
  {
    emptyTitle: '有什么可以帮你的？',
    emptyDescription: '支持引用站内文章、显示思考链与流式输出。',
    isEmpty: false,
  },
);

const scrollRef = ref<HTMLElement | null>(null);
const atBottom = ref(true);

function onScroll() {
  const el = scrollRef.value;
  if (!el) return;
  atBottom.value = el.scrollHeight - el.scrollTop - el.clientHeight < 64;
}

async function scrollToBottom(smooth = true) {
  await nextTick();
  const el = scrollRef.value;
  if (!el) return;
  el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
  atBottom.value = true;
}

watch(
  () => props.autoScrollKey,
  () => {
    if (atBottom.value) void scrollToBottom(false);
  },
);

onMounted(() => void scrollToBottom(false));
defineExpose({ scrollToBottom });
</script>

<template>
  <div class="relative flex-1 min-h-0 flex flex-col">
    <div
      ref="scrollRef"
      role="log"
      aria-live="polite"
      class="flex-1 min-h-0 overflow-y-auto px-1 sm:px-2 py-4 space-y-5"
      @scroll="onScroll"
    >
      <div v-if="isEmpty" class="flex flex-col items-center justify-center text-center py-12 px-4 gap-2.5">
        <div class="w-10 h-10 rounded-full border border-[var(--rule)] bg-[var(--paper-raised)] flex items-center justify-center text-[var(--seal)]">
          <Sparkles class="w-4 h-4" />
        </div>
        <div class="font-display text-lg text-[var(--ink)]">{{ emptyTitle }}</div>
        <p class="text-xs text-[var(--ink-muted)] max-w-xs m-0 leading-relaxed">{{ emptyDescription }}</p>
        <slot name="empty-extra" />
      </div>
      <slot v-else />
    </div>

    <Transition
      enter-active-class="transition-all duration-150"
      leave-active-class="transition-all duration-150"
      enter-from-class="opacity-0 translate-y-1"
      leave-to-class="opacity-0 translate-y-1"
    >
      <button
        v-if="!atBottom && !isEmpty"
        type="button"
        aria-label="滚动到底部"
        class="absolute bottom-3 left-1/2 -translate-x-1/2 inline-flex items-center justify-center w-8 h-8 rounded-full border border-[var(--rule-strong)] bg-[var(--paper-raised)] text-[var(--ink-soft)] hover:text-[var(--ink)] shadow-md cursor-pointer"
        @click="scrollToBottom(true)"
      >
        <ArrowDown class="w-4 h-4" />
      </button>
    </Transition>
  </div>
</template>
