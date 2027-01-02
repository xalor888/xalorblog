<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { History, MessageSquarePlus, PlugZap, ShieldAlert, Sparkles, Trash2 } from 'lucide-vue-next';
import { toast } from 'vue-sonner';
import { aiApi } from '@/api';
import { getCachedAdminPath } from '@/utils/adminPath';
import { askConfirm } from '@/utils/confirm';
import { formatShortDate } from '@/utils/format';
import { readAiSse } from '@/utils/aiStream';
import {
  AiConversation,
  AiMessage,
  AiPromptInput,
  type AiChatMessage,
} from '@/components/ai-elements';
import UiBadge from '@/components/admin/ui/UiBadge.vue';
import UiButton from '@/components/admin/ui/UiButton.vue';
import UiSwitch from '@/components/admin/ui/UiSwitch.vue';
import UiTabs from '@/components/admin/ui/UiTabs.vue';

const mode = ref('agent');
const confirmDestructive = ref(true);

const modeTabs = [
  { value: 'agent', label: '全权控站' },
  { value: 'draft', label: '文章起草' },
  { value: 'rewrite', label: '润色去 AI 味' },
  { value: 'summarize', label: '生成摘要' },
  { value: 'review', label: '审核研判' },
];

const modePlaceholders: Record<string, string> = {
  agent: '直接下达后台指令：查看数据、发草稿、审评论、回留言、改设置、封禁 IP…',
  draft: '输入主题或大纲，输出高质量 Markdown 或直接保存为草稿…',
  rewrite: '粘贴段落，保持原意并去掉 AI 腔…',
  summarize: '粘贴正文，提炼 2-3 句摘要与 SEO 描述…',
  review: '输入“复核全部待审内容”或粘贴可疑文本进行研判…',
};

const modeSuggestions: Record<string, string[]> = {
  agent: [
    '帮我查看站点统计和待审核队列',
    '批量执行 AI 审核处理当前所有待审内容',
    '创建一篇关于“博客 AI Agent 架构”的草稿文章',
  ],
  draft: ['起草一篇《为什么把博客迁到 Fastify 5 + Drizzle》并保存为草稿', '写一段克制的个人主页简介'],
  rewrite: ['帮我把下面这段文字改得更像真人口吻、更简洁：'],
  summarize: ['请给这篇文章生成 100 字以内摘要：'],
  review: ['预演一次待审评论/留言/友链的 AI 批量审核', '判断这条评论是否为变体引流垃圾：「加 微\u200b信 ｖｘ 日结」'],
};

const status = ref<{ ready: boolean; model: string; baseUrl: string; moderation?: boolean; llmModeration?: boolean } | null>(null);
const sessions = ref<Array<{ id: number; title: string; message_count: number; last_active_at: string }>>([]);
const activeSessionId = ref<number | null>(null);
const messages = ref<AiChatMessage[]>([]);
const input = ref('');
const streaming = ref(false);
const testing = ref(false);
let abortCtrl: AbortController | null = null;
let seq = 0;

const scrollKey = computed(() => {
  const last = messages.value[messages.value.length - 1];
  return `${messages.value.length}-${last?.content.length || 0}-${last?.reasoning?.length || 0}-${last?.tools?.length || 0}-${last?.confirmations?.length || 0}`;
});

async function loadMeta() {
  try {
    const [st, ss] = await Promise.all([
      aiApi.adminStatus().catch(() => null),
      aiApi.sessions().catch(() => []),
    ]);
    if (st) status.value = st;
    sessions.value = Array.isArray(ss) ? ss : [];
  } catch { /* ignore */ }
}

async function openSession(id: number) {
  if (streaming.value) stop();
  try {
    const res = await aiApi.sessionDetail(id);
    activeSessionId.value = id;
    messages.value = (res.messages || [])
      .filter((m) => m.role === 'user' || m.role === 'assistant')
      .map((m, idx) => {
        let reasoning = '';
        try {
          if (m.meta) {
            const parsed = JSON.parse(m.meta) as { reasoning?: string };
            if (parsed.reasoning) reasoning = parsed.reasoning;
          }
        } catch { /* ignore */ }
        return {
          id: `hist-${id}-${idx}`,
          role: m.role as 'user' | 'assistant',
          content: m.content || '',
          reasoning,
        };
      });
  } catch {
    toast.error('会话加载失败');
  }
}

async function removeSession(id: number) {
  if (!(await askConfirm({ title: '删除会话', message: '确认删除该条 AI 历史会话吗？', destructive: true }))) return;
  try {
    await aiApi.deleteSession(id);
    sessions.value = sessions.value.filter((s) => s.id !== id);
    if (activeSessionId.value === id) startNew();
    toast.success('已删除');
  } catch { /* handled */ }
}

function startNew() {
  if (streaming.value) stop();
  activeSessionId.value = null;
  messages.value = [];
}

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

async function testConn() {
  if (testing.value) return;
  testing.value = true;
  try {
    const res = await aiApi.test();
    toast.success(`连接正常（${res.model}${res.latencyMs ? ` · ${res.latencyMs}ms` : ''}）`);
  } catch { /* handled */ } finally {
    testing.value = false;
  }
}

function findConfirmation(actionId: string) {
  for (const m of messages.value) {
    const found = m.confirmations?.find((c) => c.id === actionId);
    if (found) return found;
  }
  return null;
}

async function onConfirmAction(actionId: string) {
  const item = findConfirmation(actionId);
  if (!item) return;
  item.state = 'executing';
  try {
    const res = await aiApi.confirmAction(actionId);
    item.state = 'approved';
    item.resultNote = res ? `执行成功：${JSON.stringify(res).slice(0, 120)}` : '已执行完成';
    toast.success('已执行确认操作');
  } catch (e) {
    item.state = 'error';
    item.resultNote = (e as Error).message || '执行失败';
  }
}

async function onCancelAction(actionId: string) {
  const item = findConfirmation(actionId);
  if (!item) return;
  try {
    await aiApi.cancelAction(actionId);
  } catch { /* ignore */ }
  item.state = 'rejected';
  item.resultNote = '管理员已取消，未执行任何更改。';
}

async function send(preset?: string) {
  const prompt = (preset ?? input.value).trim();
  if (!prompt || streaming.value) return;
  input.value = '';

  const adminKey = getCachedAdminPath();
  if (!adminKey) {
    toast.error('后台路径未就绪');
    return;
  }

  messages.value.push({ id: `u-${++seq}`, role: 'user', content: prompt });
  const assistant = reactive<AiChatMessage>({
    id: `a-${++seq}`,
    role: 'assistant',
    content: '',
    reasoning: '',
    isReasoning: false,
    isStreaming: true,
    tools: [],
    confirmations: [],
  });
  messages.value.push(assistant);
  streaming.value = true;
  abortCtrl = new AbortController();

  try {
    await readAiSse(
      `/${adminKey}/ai/write`,
      {
        prompt,
        mode: mode.value,
        session_id: activeSessionId.value,
        confirm_destructive: confirmDestructive.value,
      },
      {
        auth: true,
        signal: abortCtrl.signal,
        onEvent: (ev) => {
          if (ev.type === 'session' && typeof ev.id === 'number') {
            activeSessionId.value = ev.id;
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
                label: String(ev.label || ev.name || '执行工具'),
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
          } else if (ev.type === 'confirmation') {
            assistant.confirmations?.push({
              id: String(ev.id || ''),
              tool: String(ev.tool || ''),
              summary: String(ev.summary || ''),
              args: (ev.args as Record<string, unknown>) || {},
              state: 'pending',
            });
          } else if (ev.type === 'error') {
            assistant.error = String(ev.message || 'AI 响应失败');
            assistant.isStreaming = false;
            assistant.isReasoning = false;
          } else if (ev.type === 'done') {
            assistant.isStreaming = false;
            assistant.isReasoning = false;
          }
        },
      },
    );
    void loadMeta();
  } catch (e) {
    if ((e as { name?: string })?.name !== 'AbortError') {
      assistant.error = (e as Error).message || 'AI 请求失败';
    }
  } finally {
    assistant.isStreaming = false;
    assistant.isReasoning = false;
    streaming.value = false;
    abortCtrl = null;
  }
}

onMounted(loadMeta);
</script>

<template>
  <div class="space-y-5">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div class="flex flex-wrap items-center gap-3">
        <Sparkles class="w-6 h-6 text-[var(--seal)]" />
        <h1 class="font-display text-2xl sm:text-3xl font-normal">AI 工作台</h1>
        <UiBadge v-if="status" :variant="status.ready ? 'ok' : 'warn'">
          {{ status.ready ? status.model : '未配置 API Key' }}
        </UiBadge>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <div class="inline-flex items-center gap-2 rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--paper-raised)] px-2.5 h-8 text-xs text-[var(--ink-soft)]">
          <ShieldAlert class="w-3.5 h-3.5 text-[var(--warn)]" />
          <span>高危操作确认</span>
          <UiSwitch v-model="confirmDestructive" aria-label="高危操作二次确认" />
        </div>
        <UiButton variant="outline" size="sm" :disabled="testing" @click="testConn">
          <PlugZap class="w-3.5 h-3.5" /> {{ testing ? '测试中…' : '测试连接' }}
        </UiButton>
        <UiButton variant="default" size="sm" @click="startNew">
          <MessageSquarePlus class="w-3.5 h-3.5" /> 新会话
        </UiButton>
      </div>
    </div>

    <div class="grid lg:grid-cols-[260px_minmax(0,1fr)] gap-5 items-stretch">
      <!-- 历史会话侧栏 -->
      <aside class="rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper-raised)] p-3 flex flex-col max-h-[calc(100vh-220px)] min-h-[260px]">
        <div class="flex items-center gap-1.5 px-2 pb-2.5 mb-2 border-b border-[var(--rule)] text-xs font-medium text-[var(--ink-muted)]">
          <History class="w-3.5 h-3.5" /> 历史会话（{{ sessions.length }}）
        </div>
        <div v-if="!sessions.length" class="flex-1 flex items-center justify-center text-xs text-[var(--ink-muted)] px-3 text-center">
          发起第一条指令后会自动保存到这里
        </div>
        <ul v-else class="flex-1 overflow-y-auto space-y-1 p-0 m-0 list-none">
          <li
            v-for="s in sessions"
            :key="s.id"
            class="group flex items-center gap-1 rounded-[var(--r-sm)] px-2.5 py-2 transition-colors"
            :class="activeSessionId === s.id ? 'bg-[var(--paper-wash)] text-[var(--ink)]' : 'hover:bg-[var(--paper-wash)]/60 text-[var(--ink-soft)]'"
          >
            <button
              type="button"
              class="flex-1 min-w-0 text-left bg-transparent border-0 p-0 cursor-pointer"
              @click="openSession(s.id)"
            >
              <div class="text-xs font-medium truncate">{{ s.title || '未命名会话' }}</div>
              <div class="text-[10px] font-data text-[var(--ink-muted)] mt-0.5 tabular-nums">
                {{ s.message_count }} 条 · {{ formatShortDate(s.last_active_at) }}
              </div>
            </button>
            <button
              type="button"
              class="p-1 rounded opacity-0 group-hover:opacity-100 text-[var(--ink-muted)] hover:text-[var(--danger)] hover:bg-[var(--danger-soft)] bg-transparent border-0 cursor-pointer transition-all"
              aria-label="删除会话"
              @click.stop="removeSession(s.id)"
            >
              <Trash2 class="w-3.5 h-3.5" />
            </button>
          </li>
        </ul>
      </aside>

      <!-- 主 Agent 工作区 -->
      <section class="rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper-raised)] p-4 sm:p-5 flex flex-col h-[calc(100vh-220px)] min-h-[520px]">
        <div class="pb-3 border-b border-[var(--rule)] flex flex-wrap items-center justify-between gap-2">
          <UiTabs v-model="mode" :items="modeTabs" variant="pill" />
          <span class="text-[11px] font-data text-[var(--ink-muted)]">37 项博客控制工具 · 全操作审计</span>
        </div>

        <AiConversation
          :auto-scroll-key="scrollKey"
          :is-empty="!messages.length"
          empty-title="全权管理 Agent 已就绪"
          empty-description="可直接管理文章/手记/项目/分类/标签、审核评论与留言、更新站点配置或封禁 IP；删除与封禁等高危操作会先弹出确认卡片。"
        >
          <AiMessage
            v-for="m in messages"
            :key="m.id"
            :message="m"
            @confirm-action="onConfirmAction"
            @cancel-action="onCancelAction"
          />
        </AiConversation>

        <div class="pt-3 border-t border-[var(--rule)]">
          <AiPromptInput
            v-model="input"
            :streaming="streaming"
            :maxlength="6000"
            :suggestions="messages.length ? [] : modeSuggestions[mode]"
            :placeholder="modePlaceholders[mode]"
            @submit="send()"
            @stop="stop"
            @select-suggestion="(t) => send(t)"
          >
            <template #tools>
              <span class="text-[11px] font-data text-[var(--ink-muted)] px-1">
                {{ status?.moderation ? 'AI 审核已启用' : 'AI 审核已关闭' }} · {{ status?.llmModeration ? '含 LLM 二判' : '仅本地规则' }}
              </span>
            </template>
          </AiPromptInput>
        </div>
      </section>
    </div>
  </div>
</template>
