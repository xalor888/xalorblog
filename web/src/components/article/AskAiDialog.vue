<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import { Trash2 } from 'lucide-vue-next';
import XDialog from '@/components/ui/XDialog.vue';
import {
  AiConversation,
  AiMessage,
  AiPromptInput,
  type AiChatMessage,
  type AiCitation,
} from '@/components/ai-elements';
import { readAiSse } from '@/utils/aiStream';

const props = withDefaults(
  defineProps<{
    open: boolean;
    slug?: string;
    articleTitle?: string;
  }>(),
  { slug: '', articleTitle: '' },
);
const emit = defineEmits<{ (e: 'update:open', value: boolean): void }>();

const input = ref('');
const messages = ref<AiChatMessage[]>([]);
const sessionToken = ref('');
const streaming = ref(false);
const followUps = ref<string[]>([]);
const useArticleScope = ref(true);
let abortCtrl: AbortController | null = null;
let seq = 0;

const effectiveSlug = computed(() => (props.slug && useArticleScope.value ? props.slug : ''));

const defaultSuggestions = computed(() =>
  effectiveSlug.value
    ? ['用通俗语言总结这篇文章', '文中的方案有什么取舍和适用边界？', '站里还有哪些可以延伸阅读的文章？']
    : ['站里有哪些关于全栈重构的文章？', 'Xalor 最近在手记里记录了什么？', '介绍一下这个博客的开源项目与技术栈'],
);

const activeSuggestions = computed(() =>
  messages.value.length === 0 ? defaultSuggestions.value : followUps.value,
);

const scrollKey = computed(() => {
  const last = messages.value[messages.value.length - 1];
  return `${messages.value.length}-${last?.content.length || 0}-${last?.reasoning?.length || 0}-${last?.tools?.length || 0}`;
});

watch(
  () => props.open,
  (val) => {
    if (!val && abortCtrl) {
      abortCtrl.abort();
      abortCtrl = null;
      streaming.value = false;
    }
  },
);

function stop() {
  abortCtrl?.abort();
  abortCtrl = null;
  streaming.value = false;
  const last = messages.value[messages.value.length - 1];
  if (last && last.role === 'assistant') {
    last.isStreaming = false;
    last.isReasoning = false;
  }
}

function clearChat() {
  stop();
  messages.value = [];
  followUps.value = [];
  sessionToken.value = '';
}

async function ask(preset?: string) {
  const q = (preset ?? input.value).trim();
  if (!q || streaming.value) return;
  input.value = '';
  followUps.value = [];

  const history = messages.value
    .filter((m) => m.content && !m.error)
    .slice(-6)
    .map((m) => ({ role: m.role, content: m.content }));

  messages.value.push({ id: `u-${++seq}`, role: 'user', content: q });
  const assistant = reactive<AiChatMessage>({
    id: `a-${++seq}`,
    role: 'assistant',
    content: '',
    reasoning: '',
    isReasoning: false,
    isStreaming: true,
    tools: [],
    citations: [],
  });
  messages.value.push(assistant);
  streaming.value = true;
  abortCtrl = new AbortController();

  try {
    await readAiSse(
      '/ai/ask',
      {
        question: q,
        slug: effectiveSlug.value || undefined,
        stream: true,
        session_token: sessionToken.value || undefined,
        history,
      },
      {
        signal: abortCtrl.signal,
        onEvent: (ev) => {
          if (ev.type === 'session' && typeof ev.token === 'string') {
            sessionToken.value = ev.token;
          } else if (ev.type === 'reasoning' && typeof ev.delta === 'string') {
            assistant.isReasoning = true;
            assistant.reasoning = (assistant.reasoning || '') + ev.delta;
          } else if (ev.type === 'text' && typeof ev.delta === 'string') {
            assistant.isReasoning = false;
            assistant.content += ev.delta;
          } else if (ev.type === 'tool') {
            const id = String(ev.id || '');
            if (ev.phase === 'start') {
              assistant.tools?.push({
                id,
                name: String(ev.name || ''),
                label: String(ev.label || ev.name || '工具调用'),
                state: 'running',
              });
            } else if (ev.phase === 'end') {
              const target = assistant.tools?.find((t) => t.id === id);
              if (target) {
                target.state = ev.ok ? 'completed' : 'error';
                target.ms = typeof ev.ms === 'number' ? ev.ms : undefined;
                target.count = typeof ev.count === 'number' ? ev.count : undefined;
              }
            }
          } else if (ev.type === 'citations' && Array.isArray(ev.items)) {
            assistant.citations = ev.items as AiCitation[];
          } else if (ev.type === 'suggestions' && Array.isArray(ev.items)) {
            followUps.value = ev.items.map(String).slice(0, 3);
          } else if (ev.type === 'error') {
            assistant.error = String(ev.message || '回答失败，请稍后重试');
            assistant.isStreaming = false;
            assistant.isReasoning = false;
          } else if (ev.type === 'done') {
            assistant.isStreaming = false;
            assistant.isReasoning = false;
          }
        },
      },
    );
  } catch (e) {
    if ((e as { name?: string })?.name !== 'AbortError') {
      assistant.error = (e as Error).message || 'AI 助手暂时不可用';
    }
  } finally {
    assistant.isStreaming = false;
    assistant.isReasoning = false;
    streaming.value = false;
    abortCtrl = null;
  }
}
</script>

<template>
  <XDialog
    :open="open"
    :title="slug ? '问问文章助手' : '问问 AI 助手'"
    :description="articleTitle ? `基于《${articleTitle}》与本站公开文章流式作答` : '基于本站公开文章检索与流式作答（含引用溯源）'"
    max-width="680px"
    @update:open="emit('update:open', $event)"
  >
    <div class="flex flex-col h-[62svh] max-h-[580px] min-h-[340px]">
      <AiConversation
        :auto-scroll-key="scrollKey"
        :is-empty="!messages.length"
        empty-title="试着问一个问题"
        empty-description="支持流式输出、思考过程折叠、站内检索工具与来源引用。"
      >
        <AiMessage v-for="m in messages" :key="m.id" :message="m" />
      </AiConversation>

      <div class="pt-3 border-t border-[var(--rule)]">
        <AiPromptInput
          v-model="input"
          :streaming="streaming"
          :maxlength="500"
          :suggestions="activeSuggestions"
          placeholder="输入你的问题…（Enter 发送，Shift+Enter 换行）"
          @submit="ask()"
          @stop="stop"
          @select-suggestion="(t) => ask(t)"
        >
          <template #tools>
            <button
              v-if="slug"
              type="button"
              class="inline-flex items-center gap-1 rounded-[var(--r-sm)] border border-[var(--rule)] px-2 py-1 text-[11px] text-[var(--ink-soft)] hover:text-[var(--ink)] bg-transparent cursor-pointer transition-colors"
              @click="useArticleScope = !useArticleScope"
            >
              {{ useArticleScope ? '仅当前文章' : '全站探索' }}
            </button>
            <button
              v-if="messages.length"
              type="button"
              class="inline-flex items-center gap-1 rounded-[var(--r-sm)] px-2 py-1 text-xs text-[var(--ink-muted)] hover:text-[var(--danger)] hover:bg-[var(--danger-soft)] bg-transparent border-0 cursor-pointer transition-colors"
              @click="clearChat"
            >
              <Trash2 class="w-3.5 h-3.5" /> 清空对话
            </button>
            <span v-else-if="!slug" class="text-[11px] font-data text-[var(--ink-muted)] px-1">防反代保护 · 站内知识与项目探索</span>
          </template>
        </AiPromptInput>
      </div>
    </div>
  </XDialog>
</template>
