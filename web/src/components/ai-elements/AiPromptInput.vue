<script setup lang="ts">
/**
 * 改编自开源组件 vuepont/ai-elements-vue (PromptInput / Suggestions)。
 */
import { nextTick, ref, watch } from 'vue';
import { ArrowUp, Square } from 'lucide-vue-next';

const props = withDefaults(
  defineProps<{
    modelValue: string;
    placeholder?: string;
    streaming?: boolean;
    disabled?: boolean;
    maxlength?: number;
    suggestions?: string[];
  }>(),
  {
    placeholder: '输入问题…（Enter 发送，Shift+Enter 换行）',
    streaming: false,
    disabled: false,
    maxlength: 1000,
    suggestions: () => [],
  },
);

const emit = defineEmits<{
  (e: 'update:modelValue', value: string): void;
  (e: 'submit'): void;
  (e: 'stop'): void;
  (e: 'select-suggestion', text: string): void;
}>();

const taRef = ref<HTMLTextAreaElement | null>(null);

function autoResize() {
  const el = taRef.value;
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = `${Math.min(168, Math.max(40, el.scrollHeight))}px`;
}

watch(() => props.modelValue, () => void nextTick(autoResize));

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    if (!props.streaming && !props.disabled && props.modelValue.trim()) {
      emit('submit');
    }
  }
}
</script>

<template>
  <div class="space-y-2.5">
    <!-- 推荐追问 / 快捷指令 -->
    <div v-if="suggestions.length && !streaming" class="flex flex-wrap gap-1.5">
      <button
        v-for="(s, i) in suggestions"
        :key="i"
        type="button"
        class="rounded-full border border-[var(--rule)] bg-[var(--paper-raised)] px-3 py-1 text-xs text-[var(--ink-soft)] hover:text-[var(--ink)] hover:border-[var(--seal)]/50 cursor-pointer transition-colors"
        @click="emit('select-suggestion', s)"
      >
        {{ s }}
      </button>
    </div>

    <!-- 输入框容器 -->
    <form
      class="rounded-[var(--r-md)] border border-[var(--rule-strong)] bg-[var(--paper-raised)] px-3 pt-2.5 pb-2 focus-within:border-[var(--seal)] focus-within:ring-2 focus-within:ring-[var(--seal-soft)] transition-all"
      @submit.prevent="emit('submit')"
    >
      <textarea
        ref="taRef"
        :value="modelValue"
        :maxlength="maxlength"
        :placeholder="placeholder"
        :disabled="disabled"
        rows="1"
        class="w-full resize-none bg-transparent border-0 text-sm text-[var(--ink)] placeholder:text-[var(--ink-muted)] leading-relaxed focus:outline-none p-0 max-h-[168px]"
        aria-label="输入消息"
        @input="(e) => { emit('update:modelValue', (e.target as HTMLTextAreaElement).value); autoResize(); }"
        @keydown="onKeydown"
      />
      <div class="mt-2 flex items-center justify-between gap-2">
        <div class="flex items-center gap-1.5 min-w-0">
          <slot name="tools" />
        </div>
        <button
          v-if="streaming"
          type="button"
          class="inline-flex h-8 items-center gap-1.5 rounded-[var(--r-sm)] bg-[var(--ink)] text-[var(--paper)] px-3 text-xs font-medium cursor-pointer border-0 hover:opacity-85 transition-opacity"
          aria-label="停止生成"
          @click="emit('stop')"
        >
          <Square class="w-3 h-3 fill-current" /> 停止
        </button>
        <button
          v-else
          type="submit"
          :disabled="disabled || !modelValue.trim()"
          class="inline-flex h-8 w-8 items-center justify-center rounded-[var(--r-sm)] bg-[var(--ink)] text-[var(--paper)] cursor-pointer border-0 hover:opacity-85 disabled:opacity-35 disabled:cursor-not-allowed transition-opacity"
          aria-label="发送消息"
        >
          <ArrowUp class="w-4 h-4" />
        </button>
      </div>
    </form>
  </div>
</template>
