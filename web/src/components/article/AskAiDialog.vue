<script setup lang="ts">
import { ref, watch } from 'vue';
import { Send } from 'lucide-vue-next';
import XDialog from '@/components/ui/XDialog.vue';
import { aiApi } from '@/api';

const props = defineProps<{ open: boolean }>();
const emit = defineEmits<{ (e: 'update:open', value: boolean): void }>();

interface Msg {
  role: 'user' | 'assistant';
  content: string;
}

const input = ref('');
const messages = ref<Msg[]>([]);
const sessionToken = ref('');
const loading = ref(false);
const error = ref('');

watch(
  () => props.open,
  (val) => {
    if (!val) error.value = '';
  },
);

async function ask() {
  const q = input.value.trim();
  if (!q || loading.value) return;
  input.value = '';
  error.value = '';
  messages.value.push({ role: 'user', content: q });
  loading.value = true;
  try {
    const res = await aiApi.ask(q, sessionToken.value || undefined);
    if (res?.session_token) sessionToken.value = res.session_token;
    messages.value.push({ role: 'assistant', content: res?.answer || '暂时没有得到回答。' });
  } catch (e) {
    error.value = (e as Error).message || 'AI 助手暂时不可用';
  } finally {
    loading.value = false;
  }
}
</script>

<template>
  <XDialog :open="open" title="问问 AI 助手" description="基于本站公开文章内容作答" max-width="580px" @update:open="emit('update:open', $event)">
    <div class="min-h-[200px] max-h-[48svh] overflow-y-auto space-y-3 py-2">
      <p v-if="!messages.length" class="text-sm text-[var(--ink-muted)] py-8 text-center m-0">
        试着问一个和博客文章相关的问题吧。
      </p>
      <div
        v-for="(m, idx) in messages"
        :key="idx"
        class="p-3 rounded-[var(--r-md)] text-sm leading-relaxed whitespace-pre-wrap"
        :class="m.role === 'user' ? 'bg-[var(--ink)] text-[var(--paper)] ml-8' : 'bg-[var(--paper-wash)] text-[var(--ink)] mr-8'"
      >
        {{ m.content }}
      </div>
      <p v-if="loading" class="text-xs text-[var(--ink-muted)] m-0">思考中…</p>
      <p v-if="error" class="text-xs text-[var(--danger)] m-0">{{ error }}</p>
    </div>

    <form class="mt-4 flex items-center gap-2" @submit.prevent="ask">
      <input
        v-model="input"
        type="text"
        maxlength="400"
        class="field-input flex-1"
        placeholder="输入你的问题…"
        aria-label="向 AI 提问"
      />
      <button type="submit" class="btn-ink shrink-0" :disabled="loading || !input.trim()" aria-label="发送问题">
        <Send class="w-4 h-4" />
      </button>
    </form>
  </XDialog>
</template>
