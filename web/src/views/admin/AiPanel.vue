<template>
  <aside class="ai-panel" :class="{ open: props.open }">
    <header class="ai-head">
      <span class="ai-title">AI 助手</span>
      <span
        v-if="modelName"
        class="ai-model"
        :class="{ legacy: isLegacyModel }"
        :title="modelBadgeTitle"
      >
        {{ modelBadgeText }}
      </span>
      <button
        class="ai-icon-btn session-btn"
        :class="{ active: showSessions }"
        title="历史会话"
        aria-label="历史会话"
        :aria-expanded="showSessions"
        @click="toggleSessions"
      >
        <XIcon name="History" :size="15" />
      </button>
      <button class="ai-icon-btn" title="收起" @click="emit('close')">
        <XIcon name="X" :size="15" />
      </button>
    </header>

    <!-- 历史会话（A4）：持久在服务端，可继续 / 重命名 / 删除 -->
    <section v-if="showSessions" class="ai-sessions" aria-label="历史会话">
      <div class="ai-sessions-head">
        <span class="ai-sessions-title">历史会话</span>
        <button class="ai-sessions-new" :disabled="pending" @click="newSession">新会话</button>
      </div>
      <p v-if="sessionsLoading" class="ai-sessions-empty">加载中…</p>
      <p v-else-if="!sessions.length" class="ai-sessions-empty">还没有保存过的会话</p>
      <ul v-else class="ai-sessions-list">
        <li
          v-for="s in sessions"
          :key="s.id"
          class="ai-session"
          :class="{ current: s.id === sessionId }"
        >
          <button class="ai-session-open" :disabled="pending" @click="openSession(s)">
            <span class="ai-session-title">{{ s.title || '未命名会话' }}</span>
            <span class="ai-session-meta">{{ s.message_count || 0 }} 条 · {{ shortTime(s.last_active_at) }}</span>
          </button>
          <button class="ai-session-act" title="重命名" aria-label="重命名会话" @click="renameSession(s)">
            <XIcon name="SquarePen" :size="12" />
          </button>
          <button class="ai-session-act danger" title="删除" aria-label="删除会话" @click="deleteSession(s)">
            <XIcon name="Trash2" :size="12" />
          </button>
        </li>
      </ul>
    </section>

    <!-- 未配置模型：一键直达设置页 -->
    <div v-if="aiState === 'unconfigured'" class="ai-notice">
      <p class="ai-notice-title">尚未配置模型</p>
      <button class="ai-go" @click="goSettings">前往配置</button>
    </div>

    <template v-else>
      <!-- 状态查询失败：与「未配置模型」分开。
           这是浮层而不是整页，所以只插一条提示带 —— 上面的对话与下面输入框
           都保持原样，用户已经敲了一半的指令不会因此被清掉 /
           藏进另一个分支。 -->
      <div v-if="aiState === 'error'" class="ai-error" role="alert">
        <p class="ai-error-text">{{ aiError }}</p>
        <button class="ai-retry" :disabled="aiChecking" @click="retryReady">重试</button>
      </div>

      <div ref="listEl" class="ai-list">
        <div v-if="!messages.length" class="ai-empty">
        </div>

        <template v-for="(m, i) in messages" :key="i">
          <!-- 用户消息 -->
          <div v-if="m.role === 'user'" class="ai-row user">
            <div class="ai-bubble user-bubble">{{ m.content }}</div>
          </div>

          <!-- AI 消息 -->
          <div v-else class="ai-row">
            <div class="ai-bubble ai-bubble-main">
              <!-- 流式期间用纯文本，不渲染 Markdown。
                   与前台 AskAi.vue 同一处理（那边先修的）。理由有两个：
                   1) **性能**：流式回答每个 token 都会触发重渲染，而 renderMarkdown 要跑
                      marked.parse + DOMPurify + demoteH1 + 三个后处理器。回答长到几千字时
                      这是 O(n²) —— 令牌越多每帧越慢，最后会卡住输入框。
                   2) **观感**：markdown 是块级元素，未闭合的 `**` 或 ``` 会让已收到的文字
                      在解析中途跳来跳去。
                   流式结束后（m.streaming = false）才走 v-html 渲染一次。 -->
              <span v-if="m.streaming" class="ai-raw">{{ m.content }}</span>
              <div v-else-if="m.content" class="ai-md" v-html="renderMarkdown(m.content)"></div>
              <span v-if="m.streaming && !m.content" class="ai-typing"></span>

              <!-- 图片卡片（含许可、作者、来源页） -->
              <div v-if="m.images" class="ai-imgs">
                <div v-if="m.images.fallbackReason" class="ai-imgs-note">{{ m.images.fallbackReason }}</div>
                <div v-if="!m.images.items.length" class="ai-imgs-empty">未找到匹配图片，请更换关键词后重试</div>
                <div v-for="(img, j) in m.images.items" :key="j" class="ai-img-card" :class="{ saving: img.saving }">
                  <img :src="img.thumb" :alt="img.title" width="240" height="180" loading="lazy" decoding="async" referrerpolicy="no-referrer" />
                  <div class="ai-img-meta">
                    <span class="ai-img-title" :title="img.title">{{ img.title }}</span>
                    <span class="ai-img-license" :title="`${img.license} · ${img.creator}`">
                      {{ img.license }} · {{ img.creator }}
                    </span>
                    <div class="ai-img-source-row">
                      <span v-if="img.source" class="ai-img-source">{{ img.source }}</span>
                      <a
                        v-if="img.page"
                        class="ai-img-link"
                        :href="img.page"
                        target="_blank"
                        rel="noopener noreferrer"
                      >来源页</a>
                    </div>
                  </div>
                  <div class="ai-img-acts">
                    <button class="ai-img-btn" :disabled="img.saving || pending" @click="useAsCover(m, img)">封面</button>
                    <button class="ai-img-btn ghost" :disabled="pending" @click="insertImage(m, img)">插入</button>
                  </div>
                </div>
              </div>

              <!-- 站内文章列表（list_articles 结果） -->
              <div v-if="m.articleList && m.articleList.length" class="ai-arts">
                <button
                  v-for="(a, j) in m.articleList.slice(0, 8)"
                  :key="j"
                  class="ai-art"
                  @click="draft = `请阅读《${a.title}》（slug: ${a.slug}）`"
                >
                  <span class="ai-art-title">{{ a.title }}</span>
                  <span class="ai-art-slug">{{ a.slug }}</span>
                </button>
              </div>

              <!-- 已读文章提示（read_article 结果） -->
              <div v-if="m.articleRead" class="ai-read">
                已读《{{ m.articleRead.title }}》
              </div>

              <!-- 网页搜索结果（search_web） -->
              <div v-if="m.webResults" class="ai-arts">
                <div v-if="!m.webResults.items.length" class="ai-imgs-empty">未搜索到结果，建议更换关键词后重试</div>
                <a
                  v-for="(r, j) in m.webResults.items.slice(0, 6)"
                  :key="j"
                  class="ai-art web"
                  :href="r.url"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <span class="ai-art-title">{{ r.title }}</span>
                  <span class="ai-art-slug">{{ r.snippet || r.url }}</span>
                </a>
              </div>

              <!-- 已执行的动作 + 撤销 -->
              <span v-if="m.applied && m.applied.length" class="ai-applied">
                <span
                  v-for="(a, j) in m.applied"
                  :key="j"
                  class="ai-applied-tag"
                  :class="{ undone: a.undone }"
                >
                  {{ a.undone ? a.label + '（已撤销）' : a.label }}
                  <button
                    v-if="!a.undone && canUndoTag(m, j)"
                    class="ai-undo"
                    title="撤销这次修改"
                    @click="undoOne(m, j)"
                  >
                    <XIcon name="RotateCcw" :size="10" />
                  </button>
                </span>
              </span>

              <!-- 待确认的写操作（A3）：先看 diff，再点「应用」。
                   发布请求永远走这里 —— 卡片上明确写「不会自动发布」。 -->
              <div v-if="m.pending && m.pending.length" class="ai-pending">
                <div v-for="p in m.pending" :key="p.id" class="ai-diff" :class="{ publish: p.name === 'request_publish' }">
                  <div class="ai-diff-head">
                    <span class="ai-diff-label">{{ p.label }}</span>
                    <span v-if="p.name === 'request_publish'" class="ai-diff-badge">需人工确认</span>
                  </div>

                  <!-- 发布：只给按钮，不预演任何自动动作 -->
                  <template v-if="p.name === 'request_publish'">
                    <p class="ai-diff-note">模型请求发布这篇文章。点「发布」会再弹一次确认，确认后才会对访客可见。</p>
                    <div class="ai-diff-acts">
                      <button class="ai-diff-btn primary" :disabled="pending || p.busy" @click="confirmPublish(p)">发布…</button>
                      <button class="ai-diff-btn" :disabled="p.busy" @click="dismissPending(p)">暂不发布</button>
                    </div>
                  </template>

                  <template v-else>
                    <!-- 文本 diff：只显示改动行 -->
                    <div v-if="p.preview && p.preview.kind === 'text'" class="ai-diff-body">
                      <div
                        v-for="(l, li) in p.preview.lines"
                        :key="li"
                        class="ai-diff-line"
                        :class="l.type === '+' ? 'add' : 'del'"
                      >
                        <span class="ai-diff-sign" aria-hidden="true">{{ l.type }}</span>
                        <span class="ai-diff-text">{{ l.text }}</span>
                      </div>
                      <p v-if="p.preview.truncated" class="ai-diff-more">（只显示前几行）</p>
                      <p class="ai-diff-stat">
                        -{{ p.preview.removed }} 行 / +{{ p.preview.added }} 行
                      </p>
                    </div>

                    <!-- 选区缺失：明确告诉用户为什么不能应用 -->
                    <p v-else-if="p.preview && p.preview.kind === 'selection'" class="ai-diff-note">
                      没有可用的选中文本：请先在编辑器里选中要替换的段落，再重新发送指令。
                    </p>

                    <!-- 封面预览：展示图片缩略图与许可/作者/来源页 -->
                    <div v-else-if="p.name === 'set_cover' && p.args && p.args.url" class="ai-diff-body">
                      <div class="ai-cover-preview">
                        <img
                          :src="p.args.url"
                          alt="封面预览"
                          width="240"
                          height="135"
                          loading="lazy"
                          decoding="async"
                          referrerpolicy="no-referrer"
                        />
                        <div v-if="coverMeta(p.args.url)" class="ai-cover-meta">
                          <span>{{ coverMeta(p.args.url).license }} · {{ coverMeta(p.args.url).creator }}</span>
                          <a
                            v-if="coverMeta(p.args.url).page"
                            class="ai-img-link"
                            :href="coverMeta(p.args.url).page"
                            target="_blank"
                            rel="noopener noreferrer"
                          >来源（{{ coverMeta(p.args.url).source || '查看' }}）</a>
                        </div>
                      </div>
                      <p class="ai-diff-value del">{{ p.preview?.before || '（空）' }}</p>
                      <p class="ai-diff-value add">{{ p.args.url }}</p>
                    </div>

                    <!-- 单值 diff -->
                    <div v-else-if="p.preview && p.preview.kind === 'value'" class="ai-diff-body">
                      <p class="ai-diff-value del">{{ p.preview.before || '（空）' }}</p>
                      <p class="ai-diff-value add">{{ p.preview.after || '（空）' }}</p>
                    </div>

                    <!-- 选项类：逐字段 -->
                    <div v-else-if="p.preview && p.preview.kind === 'options'" class="ai-diff-body">
                      <p v-for="f in p.preview.fields" :key="f.key" class="ai-diff-opt">
                        {{ f.label }}：<span class="del">{{ f.before || '关' }}</span> →
                        <span class="add">{{ f.after || '关' }}</span>
                      </p>
                    </div>

                    <p v-else class="ai-diff-note">{{ p.note || '这个动作没有可预览的差异。' }}</p>

                    <div class="ai-diff-acts">
                      <button
                        class="ai-diff-btn primary"
                        :disabled="pending || p.busy || (p.preview && p.preview.missing)"
                        @click="applyPending(p)"
                      >应用</button>
                      <button class="ai-diff-btn" :disabled="p.busy" @click="dismissPending(p)">放弃</button>
                    </div>
                  </template>
                </div>
              </div>
            </div>
          </div>
        </template>
      </div>

      <!-- 快捷操作（只在文章编辑页出现） -->
      <div v-if="quickActions.length" class="ai-quick">
        <button
          v-for="q in quickActions"
          :key="q.key"
          class="ai-chip"
          :class="{ off: q.disabled }"
          :disabled="q.disabled || pending"
          :title="q.disabled ? '请先在正文中选中一段文字' : ''"
          @click="send(q.prompt)"
        >
          {{ q.label }}<span v-if="q.key === 'polish' && hasSelection" class="ai-dot"></span>
        </button>
      </div>

      <footer class="ai-input">
        <textarea
          v-model="draft"
          class="ai-textarea"
          rows="2"
          placeholder="输入写作指令，支持润色、续写、搜图（Enter 发送）"
          :disabled="pending"
          @keydown.enter.exact.prevent="send()"
        />
        <button v-if="pending" class="ai-send stop" @click="stop">停止</button>
        <!-- 与前台 AskAi 同一个问题：纯图标按钮读屏只会念「按钮」 -->
        <button v-else class="ai-send" :disabled="!draft.trim()" aria-label="发送写作指令" @click="send()">
          <XIcon name="Send" :size="14" />
        </button>
      </footer>
    </template>
  </aside>
</template>

<script setup>
import { ref, computed, nextTick, onMounted, onUnmounted } from 'vue';
import { useRouter } from 'vue-router';
import { ElMessage, ElMessageBox } from 'element-plus';
import XIcon from '@/components/ui/XIcon.vue';
import { signedFetch } from '@/utils/signedFetch';
import { ensurePass } from '@/utils/pass';
import { renderMarkdown } from '@/utils/markdown';
import { ensureMarkdownStyles } from '@/styles/markdown';

// AI 回答里的代码块用 markdown.css 的 .code-block 外壳（复制按钮等），按需注入
ensureMarkdownStyles();
import { aiContext, aiSelection, applyAiAction, undoAiLast, aiUndoTopId } from '@/utils/aiBridge';
import { getCachedAdminPath, adminHref } from '@/utils/adminPath';

const props = defineProps({ open: { type: Boolean, default: false } });
const emit = defineEmits(['close']);

const router = useRouter();
const API_PREFIX = import.meta.env.VITE_API_PREFIX || '/api';

/**
 * 消息形态：
 *  - 用户：{ role:'user', content }
 *  - AI：{ role:'assistant', content, applied:[{label,undone}], images, articleList,
 *          articleRead, tool_calls:[], tool_results:[], streaming }
 * tool_calls / tool_results 不渲染，只用于把工具执行结果回传给模型（下一轮它能"看到"）。
 */
const messages = ref([]);
const draft = ref('');
const pending = ref(false);
/**
 * 就绪状态是三态而不是布尔：`signedFetch` 对 403/500 不抛错，闸门没过或服务
 * 报错时会拿到一段 `code:1` 的响应体（甚至网关的 HTML 错误页）。原来把它
 * 归成 `ready=false` 直接渲染「尚未配置模型」，等于把票据/服务故障说成配置缺失
 * —— 用户会被引去设置页白找一圈，而真正该做的是刷新或重试。
 * 所以只有服务端**明确**回 `ready:false` 才算 unconfigured。
 * null = 还在查（沿用原来的乐观渲染：先能用，查完再收闸）。
 */
const aiState = ref(null); // null | 'ready' | 'unconfigured' | 'error'
const aiError = ref('');
const aiChecking = ref(false);
const modelName = ref('');
const reasoningEffort = ref('');
const isLegacyModel = ref(false);
const modelBadgeText = computed(() => (
  reasoningEffort.value ? `${modelName.value} · ${reasoningEffort.value}` : modelName.value
));
const modelBadgeTitle = computed(() => {
  const parts = [`当前模型：${modelName.value}`];
  if (reasoningEffort.value) parts.push(`推理强度：${reasoningEffort.value}`);
  if (isLegacyModel.value) parts.push('旧版模型（仍可用，建议在站点设置升级）');
  return parts.join(' | ');
});
const listEl = ref(null);
let controller = null;
/** 单次用户指令内最多几个「工具→继续」回合，防止死循环烧 token */
const MAX_ROUNDS = 4;

/* ---------- 会话（A4：后台持久化） ---------- */
const sessionId = ref(0);
const sessions = ref([]);
const sessionsLoading = ref(false);
const showSessions = ref(false);

/** 写操作里「先预览、再应用」的那一批；其余（save_draft / link_article）保持即时 */
const PREVIEW_TOOLS = new Set([
  'set_content', 'append_content', 'replace_selection', 'insert_at_cursor',
  'set_title', 'set_summary', 'set_tags', 'set_category', 'set_cover',
  'set_options', 'set_slug',
]);

/** 「HH:mm」/「MM-DD」短时间：会话列表只用来区分新旧，不需要完整时间戳 */
function shortTime(v) {
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const sameDay = d.toDateString() === now.toDateString();
  return sameDay
    ? `${pad(d.getHours())}:${pad(d.getMinutes())}`
    : `${d.getMonth() + 1}-${pad(d.getDate())}`;
}

const hasSelection = computed(() => !!aiSelection.value?.text);

const quickActions = computed(() => {
  if (aiContext.value?.type !== 'article') return [];
  return [
    {
      key: 'polish',
      label: '润色所选',
      disabled: !hasSelection.value,
      prompt: '润色我选中的这段文本：保持原意、提升表达、去掉废话，然后调用 replace_selection 替换它。',
    },
    { key: 'continue', label: '续写', prompt: '基于文章现有内容和语气自然续写 2-3 段，调用 append_content 追加。' },
    {
      key: 'titles',
      label: '生成标题',
      prompt: '给这篇文章起 5 个标题候选，各配一句理由，然后用 set_title 应用你最推荐的那个。',
    },
    { key: 'summary', label: '摘要', prompt: '给这篇文章写一段 80-120 字的摘要，调用 set_summary 应用。' },
    { key: 'tags', label: '标签', prompt: '优先从已有标签里选，给这篇文章设 2-5 个标签，调用 set_tags 应用。' },
    { key: 'cover', label: '搜索封面', prompt: '根据文章主题提炼 1-3 个核心关键词（中文或英文均可），调用 search_images 帮我搜封面图。' },
  ];
});

function adminUrl(seg) {
  return `${API_PREFIX}/${getCachedAdminPath()}${seg}`;
}

async function scrollToEnd() {
  await nextTick();
  const el = listEl.value;
  if (el) el.scrollTop = el.scrollHeight;
}

function goSettings() {
  router.push(adminHref('settings'));
}

let readyTimer = null;
/** 自动重试只用一次：闸门故障时无限轮询既救不回来，也会把请求日志刷满 */
let readyRetried = false;

function clearReadyTimer() {
  if (readyTimer) {
    clearTimeout(readyTimer);
    readyTimer = null;
  }
}

/**
 * 查一次就绪状态。
 *
 * 两个关键点：
 *  1. `ensurePass()` 每次都要走（重试也是）—— 403 的根源是票据，不续票重试
 *     一辈子都是 403；
 *  2. **响应体失败也要重试**。`signedFetch` 对非 2xx 从不抛错，原来的重试
 *     定时器只挂在 catch 上，于是最常见的失败形态（403/500 带着 code:1 回来）
 *     一次都不会重试，直接被钉成「未配置」。
 */
async function checkReady() {
  aiChecking.value = true;
  try {
    await ensurePass();
    const res = await signedFetch(adminUrl('/ai/status'));
    if (!res.ok) {
      const err = new Error(`HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    // 网关错误页 / 空响应在这里抛：解析失败同样属于「请求失败」，不是「没配模型」
    const json = await res.json();
    if (!json || json.code !== 0) throw new Error('状态接口返回失败');
    const d = json.data || {};
    modelName.value = d.model || '';
    reasoningEffort.value = d.reasoningEffort || '';
    isLegacyModel.value = d.legacyModel === true;
    aiState.value = d.ready === true ? 'ready' : 'unconfigured';
    aiError.value = '';
    readyRetried = false;
    clearReadyTimer();
  } catch (e) {
    aiState.value = 'error';
    // 403 = 票据/安全通道没过（刷新页面能重建）；其余归到服务侧
    aiError.value = e?.status === 403 ? '安全校验失败，请刷新页面' : '服务暂时不可用';
    if (!readyTimer && !readyRetried) {
      readyRetried = true;
      readyTimer = setTimeout(() => {
        readyTimer = null;
        checkReady();
      }, 6000);
    }
  } finally {
    aiChecking.value = false;
  }
}

/** 手动重试：重新走一遍 ensurePass()，并允许再自动兜一次 */
function retryReady() {
  if (aiChecking.value) return;
  readyRetried = false;
  clearReadyTimer();
  checkReady();
}

/** 发给服务端的上下文：页面上下文 + 当前选区（润色要让模型知道选中了什么） */
function currentContext() {
  const ctx = { ...(aiContext.value || {}) };
  if (aiSelection.value?.text) ctx.selection = aiSelection.value.text;
  return ctx;
}

/** 组装完整历史（含工具调用与结果），供下一轮请求 */
function buildHistory() {
  const out = [];
  for (const m of messages.value) {
    if (m.role === 'user') {
      out.push({ role: 'user', content: m.content });
    } else if (m.role === 'assistant') {
      if (Array.isArray(m.tool_calls) && m.tool_calls.length) {
        out.push({ role: 'assistant', content: m.content || '', tool_calls: m.tool_calls });
      } else if (m.content) {
        out.push({ role: 'assistant', content: m.content });
      }
      if (Array.isArray(m.tool_results) && m.tool_results.length) out.push(...m.tool_results);
    }
  }
  return out;
}

async function apiJson(url, opts = {}) {
  const res = await signedFetch(url, opts);
  const json = await res.json().catch(() => null);
  return json || {};
}

/** 工具名 → 中文标签（服务端 policy 已带 label，缺省时退回本表） */
const TOOL_LABELS = {
  set_title: '改标题',
  set_content: '替换正文',
  append_content: '追加正文',
  replace_selection: '替换选区',
  insert_at_cursor: '光标插入',
  set_summary: '写摘要',
  set_tags: '设标签',
  set_category: '设分类',
  set_cover: '设封面',
  set_options: '调选项',
  set_slug: '改链接地址',
};

function policyLabel(name) {
  return TOOL_LABELS[name] || name;
}

/** 改写已回传的工具结果：用户点「应用/放弃」后，下一轮模型必须看到真实结局 */
function setToolResult(reply, id, obj) {
  const row = Array.isArray(reply?.tool_results)
    ? reply.tool_results.find((r) => r.tool_call_id === id)
    : null;
  if (row) row.content = JSON.stringify(obj).slice(0, 8000);
}

/** 从消息列表里找回某个待确认卡片所属的助手消息 */
function pendingOwner(p) {
  return messages.value.find((m) => Array.isArray(m.pending) && m.pending.includes(p)) || null;
}

/** 执行一个工具动作：写表单走页面 applier；检索类打服务端接口并回传结果给模型 */
async function handleTool(ev, reply) {
  const id = String(ev.id || `tc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`);
  const name = String(ev.name || '');
  const args = ev.args || {};
  const call = { id, type: 'function', function: { name, arguments: ev.raw || JSON.stringify(args) } };
  let result;

  const finish = (r) => {
    reply.tool_calls.push(call);
    reply.tool_results.push({ role: 'tool', tool_call_id: id, content: JSON.stringify(r).slice(0, 8000) });
  };

  // 服务端参数校验没过：不执行任何动作，只把错误回传给模型让它改
  if (ev.valid === false) {
    finish({ ok: false, code: ev.code || 'INVALID_ARGUMENTS', note: ev.note || '工具参数不合法' });
    return;
  }

  // 发布永远不自动执行：只落一张人工确认卡片
  if (name === 'request_publish' || ev.policy?.requiresConfirmation) {
    reply.pending.push({
      id,
      name: 'request_publish',
      label: '请求发布（需你确认）',
      args: {},
      preview: null,
      busy: false,
    });
    finish({ ok: true, status: 'awaiting_confirmation', note: '已显示人工确认卡片，等待站长点击「发布」' });
    return;
  }

  // 改草稿的写操作：先给 diff，人点「应用」才落到表单
  if (ev.policy?.write && PREVIEW_TOOLS.has(name)) {
    const preview = ev.preview || null;
    if (preview && preview.missing) {
      reply.pending.push({ id, name, label: policyLabel(name), args, preview, busy: false });
      finish({ ok: false, code: 'NO_SELECTION', note: '站长当前没有选中文本，请提示他先选中要替换的段落' });
      return;
    }
    if (!preview) {
      finish({ ok: false, code: 'NO_CHANGE', note: '这次调用与当前内容一致，不会产生修改' });
      return;
    }
    reply.pending.push({ id, name, label: policyLabel(name), args, preview, busy: false });
    finish({ ok: true, status: 'awaiting_apply', note: '已显示修改预览，等待站长点「应用」' });
    return;
  }

  if (name === 'search_images') {
    const q = String(args.query || '').trim().slice(0, 100);
    const json = q ? await apiJson(`${adminUrl('/ai/images')}?q=${encodeURIComponent(q)}`) : {};
    const items = Array.isArray(json.data?.images) ? json.data.images : [];
    const source = String(json.data?.source || '');
    const fallbackReason = String(json.data?.fallbackReason || '');
    reply.images = {
      query: q,
      source,
      fallbackReason,
      items: items.map((x) => ({ ...x, saving: false })),
    };
    result = items.length
      ? {
          source,
          images: items.slice(0, 6).map((i) => ({
            url: i.url,
            title: i.title,
            creator: i.creator,
            license: i.license,
            page: i.page,
            source: i.source || source,
          })),
        }
      : { images: [], note: '未搜索到结果，建议换更简短或更通用的中英文关键词' };
  } else if (name === 'search_web') {
    const q = String(args.query || '').trim();
    const json = q ? await apiJson(`${adminUrl('/ai/web-search')}?q=${encodeURIComponent(q)}`) : {};
    if (json.code !== 0) {
      result = { ok: false, note: json.message || '搜索失败' };
    } else {
      reply.webResults = { query: q, items: Array.isArray(json.data?.results) ? json.data.results : [] };
      result = {
        ok: true,
        results: reply.webResults.items.map((r) => ({ title: r.title, url: r.url, snippet: r.snippet })),
      };
    }
  } else if (name === 'list_articles') {
    const kw = String(args.keyword || '').trim();
    const json = await apiJson(`${adminUrl('/ai/articles')}?keyword=${encodeURIComponent(kw)}&limit=10`);
    reply.articleList = Array.isArray(json.data?.articles) ? json.data.articles : [];
    result = { articles: reply.articleList.map((a) => ({ title: a.title, slug: a.slug, status: a.status })) };
  } else if (name === 'read_article') {
    const slug = String(args.slug || '').trim();
    const json = slug ? await apiJson(`${adminUrl('/ai/article')}?slug=${encodeURIComponent(slug)}`) : {};
    reply.articleRead = json.data || null;
    result = json.data || { error: '文章不存在' };
  } else if (name === 'list_comments') {
    const json = await apiJson(adminUrl('/ai/comments'));
    result = { comments: Array.isArray(json.data?.comments) ? json.data.comments : [] };
  } else if (name === 'list_messages') {
    const json = await apiJson(adminUrl('/ai/messages'));
    result = { messages: Array.isArray(json.data?.messages) ? json.data.messages : [] };
  } else if (name === 'link_article') {
    // 链接文字缺省时读文章标题，再借 insert_at_cursor 插入（快照由它压）
    const slug = String(args.slug || '').trim();
    let text = String(args.text || '').trim();
    if (!text) {
      const json = await apiJson(`${adminUrl('/ai/article')}?slug=${encodeURIComponent(slug)}`);
      text = json.data?.title || slug;
    }
    const applied = await applyAiAction('insert_at_cursor', { markdown: `[${text}](#/article/${slug})` });
    if (applied) reply.applied.push({ label: `已插入链接：${text.slice(0, 16)}`, snapshotId: applied.snapshotId, undone: false });
    result = { ok: !!applied, label: applied ? '已插入站内链接' : '当前页面不支持' };
  } else {
    // 即时写操作（save_draft / link_article）：交给当前页面执行
    // （撤销快照在页面 applier 里压，save_draft 无快照 = 不可撤销）
    const applied = await applyAiAction(name, args);
    if (applied) reply.applied.push({ label: applied.label, snapshotId: applied.snapshotId, undone: false });
    result = { ok: !!applied, label: applied ? applied.label : '当前页面不支持这个操作' };
  }

  finish(result);
}

/** 应用一张 diff 卡片：真正改的是页面表单，改完把结局写回工具结果 */
async function applyPending(p) {
  if (!p || p.busy || pending.value) return;
  p.busy = true;
  try {
    const applied = await applyAiAction(p.name, p.args);
    const owner = pendingOwner(p);
    if (!applied) {
      ElMessage.warning('当前页面不支持这个操作，请到文章编辑页重试');
      return;
    }
    if (owner) {
      owner.pending = owner.pending.filter((x) => x !== p);
      owner.applied.push({ label: applied.label, snapshotId: applied.snapshotId, undone: false });
      setToolResult(owner, p.id, { ok: true, applied: true, label: applied.label });
    }
    ElMessage.success(applied.label || '已应用');
    scrollToEnd();
    saveSession();
  } finally {
    p.busy = false;
  }
}

/** 放弃一张 diff 卡片：不改表单，但要告诉模型「用户拒绝了」 */
function dismissPending(p) {
  const owner = pendingOwner(p);
  if (owner) {
    owner.pending = owner.pending.filter((x) => x !== p);
    setToolResult(owner, p.id, { ok: false, code: 'USER_DISMISSED', note: '站长放弃了这个修改' });
    saveSession();
  }
}

/** 发布确认：对话框由人点「发布」才算数；确认后页面执行时不再重复弹窗 */
async function confirmPublish(p) {
  if (!p || p.busy || pending.value) return;
  try {
    await ElMessageBox.confirm(
      '发布后文章将对访客可见，确定发布吗？',
      '发布确认',
      { type: 'warning', confirmButtonText: '发布', cancelButtonText: '继续编辑' },
    );
  } catch (e) {
    return; // 取消：卡片留着，用户可以继续编辑后再发
  }
  p.busy = true;
  try {
    const applied = await applyAiAction('request_publish', { confirmed: true });
    const owner = pendingOwner(p);
    if (!applied) {
      ElMessage.warning('当前页面不是文章编辑页，无法发布');
      return;
    }
    if (owner) {
      owner.pending = owner.pending.filter((x) => x !== p);
      owner.applied.push({ label: applied.label, snapshotId: applied.snapshotId, undone: false });
      setToolResult(owner, p.id, { ok: true, published: true, label: applied.label });
    }
    ElMessage.success('已发布');
    scrollToEnd();
    saveSession();
  } finally {
    p.busy = false;
  }
}

/** 读一轮 SSE：文本流式入气泡；action 即时执行并记录（供下一轮回传） */
async function streamOnce(reply) {
  try {
    const res = await signedFetch(adminUrl('/ai/chat'), {
      method: 'POST',
      body: { messages: buildHistory(), context: currentContext(), sessionId: sessionId.value || 0 },
      headers: { Accept: 'text/event-stream' },
      signal: controller.signal,
    });
    if (!res.ok || !res.body) {
      reply.content = res.status === 403 ? '会话已失效，刷新页面后重试' : '请求失败，请稍后重试';
      return false;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let idx;
      while ((idx = buf.indexOf('\n\n')) !== -1) {
        const chunk = buf.slice(0, idx);
        buf = buf.slice(idx + 2);
        const line = chunk.split('\n').find((l) => l.startsWith('data:'));
        if (!line) continue;
        let ev = null;
        try {
          ev = JSON.parse(line.slice(5).trim());
        } catch (e) {
          continue;
        }
        if (ev.type === 'text') {
          reply.content += ev.text;
          scrollToEnd();
        } else if (ev.type === 'action') {
          await handleTool(ev, reply);
          scrollToEnd();
        } else if (ev.type === 'error') {
          reply.content = reply.content || ev.message || '生成失败';
          return false;
        }
      }
    }
    if (
      !reply.content &&
      !reply.applied.length &&
      !reply.pending.length &&
      !reply.images &&
      !reply.articleList &&
      !reply.articleRead &&
      !reply.webResults
    ) {
      reply.content = '（没有返回内容）';
    }
    return true;
  } catch (e) {
    if (!reply.content) reply.content = '生成中断';
    return false;
  }
}

/** 一次用户指令 = 最多 MAX_ROUNDS 轮「模型→工具→回传→继续」 */
async function runTurn() {
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const reply = {
      role: 'assistant',
      content: '',
      applied: [],
      images: null,
      articleList: null,
      articleRead: null,
      webResults: null,
      tool_calls: [],
      tool_results: [],
      pending: [],
      streaming: true,
    };
    messages.value.push(reply);
    // 必须把数组里的**响应式代理**读回来再改：push 进去的是裸对象，
    // 直接改 reply.content 不会触发渲染（流式正文一个字都不上屏）。
    // 与前台 AskAi.vue 同一个坑，那边已经踩过一次。
    const live = messages.value[messages.value.length - 1];
    await scrollToEnd();

    const cont = await streamOnce(live);
    live.streaming = false;
    await scrollToEnd();
    // 中断/出错，或模型没有再调用工具 → 本轮指令结束。
    // 有待确认的写操作/发布也必须停下：等真人点「应用」或「发布」，
    // 不能在这一轮里让模型自己把话说完、更不能替用户确认。
    if (!cont || (!live.tool_results.length && !live.pending.length)) return;
    if (live.pending.length) return;
    // 有工具结果 → 历史里已带 role:'tool'，下一轮模型看着结果继续
  }
}

async function send(text) {
  const content = String(text ?? draft.value ?? '').trim();
  if (!content || pending.value) return;

  messages.value.push({ role: 'user', content });
  draft.value = '';
  pending.value = true;
  controller = new AbortController();
  try {
    await runTurn();
  } finally {
    pending.value = false;
    controller = null;
    scrollToEnd();
    saveSession();
  }
}

/* ---------- 会话持久化（A4） ---------- */

async function loadSessions() {
  sessionsLoading.value = true;
  try {
    const json = await apiJson(adminUrl('/ai/sessions'));
    sessions.value = Array.isArray(json.data?.sessions) ? json.data.sessions : [];
  } catch (e) {
    sessions.value = [];
  } finally {
    sessionsLoading.value = false;
  }
}

function toggleSessions() {
  showSessions.value = !showSessions.value;
  if (showSessions.value) loadSessions();
}

/** 服务端消息 → 面板消息。工具调用/结果原样带上，下一轮模型能接上。 */
function toPanelMessages(rows) {
  const out = [];
  const list = Array.isArray(rows) ? rows : [];
  for (let i = 0; i < list.length; i++) {
    const m = list[i];
    if (!m) continue;
    if (m.role === 'user') {
      out.push({ role: 'user', content: String(m.content || '') });
      continue;
    }
    if (m.role === 'assistant') {
      const msg = {
        role: 'assistant',
        content: String(m.content || ''),
        applied: [],
        pending: [],
        images: null,
        articleList: null,
        articleRead: null,
        webResults: null,
        tool_calls: Array.isArray(m.tool_calls) ? m.tool_calls : [],
        tool_results: [],
        streaming: false,
      };
      // 紧跟其后的 tool 消息按 tool_call_id 归到这一条
      const ids = new Set(msg.tool_calls.map((c) => c.id));
      while (i + 1 < list.length && list[i + 1]?.role === 'tool' && ids.has(list[i + 1].tool_call_id)) {
        i += 1;
        msg.tool_results.push({
          role: 'tool',
          tool_call_id: list[i].tool_call_id,
          content: String(list[i].content || ''),
        });
      }
      if (msg.content || msg.tool_calls.length) out.push(msg);
    }
  }
  return out;
}

async function openSession(s) {
  if (!s || pending.value) return;
  const json = await apiJson(adminUrl(`/ai/sessions/${s.id}`));
  if (json.code !== 0) {
    ElMessage.error(json.message || '读取会话失败');
    return;
  }
  if (controller) controller.abort();
  messages.value = toPanelMessages(json.data?.messages);
  sessionId.value = s.id;
  showSessions.value = false;
  scrollToEnd();
}

function newSession() {
  if (pending.value) return;
  if (controller) controller.abort();
  messages.value = [];
  sessionId.value = 0;
  showSessions.value = false;
}

async function renameSession(s) {
  if (!s || pending.value) return;
  let title;
  try {
    const r = await ElMessageBox.prompt('给这个会话起个名字', '重命名会话', {
      inputValue: s.title || '',
      confirmButtonText: '保存',
      cancelButtonText: '取消',
      inputValidator: (v) => (String(v || '').trim() ? true : '标题不能为空'),
    });
    title = String(r.value || '').trim().slice(0, 80);
  } catch (e) {
    return;
  }
  const json = await apiJson(adminUrl(`/ai/sessions/${s.id}`), { method: 'PATCH', body: { title } });
  if (json.code !== 0) {
    ElMessage.error(json.message || '重命名失败');
    return;
  }
  s.title = title;
  ElMessage.success('已重命名');
}

async function deleteSession(s) {
  if (!s || pending.value) return;
  try {
    await ElMessageBox.confirm(`删除会话「${s.title || '未命名会话'}」？删除后不可恢复。`, '删除会话', {
      type: 'warning',
      confirmButtonText: '删除',
      cancelButtonText: '取消',
    });
  } catch (e) {
    return;
  }
  const json = await apiJson(adminUrl(`/ai/sessions/${s.id}`), { method: 'DELETE' });
  if (json.code !== 0) {
    ElMessage.error(json.message || '删除失败');
    return;
  }
  sessions.value = sessions.value.filter((x) => x.id !== s.id);
  if (sessionId.value === s.id) newSession();
  ElMessage.success('已删除');
}

let sessionWarned = false;

/**
 * 落库用的历史：把「只弹了预览、没人点应用」的工具结果改写掉。
 *
 * 为什么必须改：会话恢复后待确认卡片不会回来（预览是临时的），
 * 若库里还留着 `awaiting_apply`，下一轮模型会以为「已经在等用户确认」，
 * 于是既不再重发工具调用、也不解释 —— 对话就卡住了。
 * 改成明确失败，模型看到的是「这个修改没落地」，会重新走一遍。
 */
function historyForSave() {
  const rows = buildHistory();
  return rows.map((m) => {
    if (m.role !== 'tool' || typeof m.content !== 'string') return m;
    if (!/awaiting_apply|awaiting_confirmation/.test(m.content)) return m;
    return {
      ...m,
      content: JSON.stringify({
        ok: false,
        code: 'NOT_APPLIED',
        note: '这个修改只显示过预览，站长没有应用；如仍需要请重新调用工具',
      }),
    };
  });
}

/** 每轮结束保存完整快照（工具调用/结果必须成对，服务端整体替换） */
async function saveSession() {
  if (!messages.value.length) return;
  try {
    if (!sessionId.value) {
      const created = await apiJson(adminUrl('/ai/sessions'), { method: 'POST', body: {} });
      const id = Number(created.data?.id);
      if (created.code !== 0 || !id) return;
      sessionId.value = id;
    }
    const json = await apiJson(adminUrl(`/ai/sessions/${sessionId.value}/messages`), {
      method: 'PUT',
      body: { messages: historyForSave() },
    });
    if (json.code !== 0) throw new Error(json.message || 'save failed');
    sessionWarned = false;
    if (showSessions.value) loadSessions();
  } catch (e) {
    // 保存失败不影响对话本身；只提示一次，避免每轮刷屏
    if (!sessionWarned) {
      sessionWarned = true;
      ElMessage.warning('会话未能保存到服务端，本轮内容仍可继续使用');
    }
  }
}

function stop() {
  if (controller) controller.abort();
}

/* ---------- 图片卡片操作 ---------- */

/** 从会话已搜出的图片中反查许可/作者/来源页，供 set_cover 待确认预览展示 */
function coverMeta(url) {
  const target = String(url || '').trim();
  if (!target) return null;
  for (let i = messages.value.length - 1; i >= 0; i--) {
    const items = messages.value[i]?.images?.items;
    if (!Array.isArray(items)) continue;
    const hit = items.find((img) => img.url === target || img.thumb === target);
    if (hit) return hit;
  }
  return null;
}

/** 设为封面：先把图片转存到本站 /uploads/ai/（防外链失效），再写进表单 */
async function useAsCover(msg, img) {
  if (img.saving) return;
  img.saving = true;
  try {
    const json = await apiJson(adminUrl('/ai/save-image'), { method: 'POST', body: { url: img.url || img.thumb } });
    const local = json?.data?.path;
    if (json?.code !== 0 || !local) {
      ElMessage.error(json?.message || '转存失败');
      return;
    }
    const applied = await applyAiAction('set_cover', { url: local });
    if (applied) {
      msg.applied.push({ label: applied.label, snapshotId: applied.snapshotId, undone: false });
      ElMessage.success('已设为封面');
    } else {
      ElMessage.warning('当前页面不支持设置封面，请前往文章编辑页操作');
    }
  } finally {
    img.saving = false;
  }
}

/** 插入正文：Markdown 图片语法插到光标处 */
async function insertImage(msg, img) {
  const applied = await applyAiAction('insert_at_cursor', { markdown: `\n![${img.title}](${img.url})\n` });
  if (applied) {
    msg.applied.push({ label: applied.label, snapshotId: applied.snapshotId, undone: false });
    ElMessage.success('已插入正文');
  } else {
    ElMessage.warning('当前页面不支持插入图片，请前往文章编辑页操作');
  }
}

/* ---------- 撤销：只有栈顶快照对应的标签显示撤销钮（防止撤销错位） ---------- */

function canUndoTag(msg, j) {
  const tag = msg.applied[j];
  if (tag.undone || !tag.snapshotId) return false;
  return tag.snapshotId === aiUndoTopId();
}

function undoOne(msg, j) {
  const label = undoAiLast();
  if (label) {
    msg.applied[j].undone = true;
    ElMessage.success(`已撤销：${label}`);
  }
}

onMounted(() => {
  checkReady();
  // 会话列表失败不影响写作面板本身
  loadSessions();
});

onUnmounted(() => {
  clearReadyTimer();
});

defineExpose({
  reset() {
    if (controller) controller.abort();
    messages.value = [];
    sessionId.value = 0;
    pending.value = false;
  },
});
</script>

<style scoped>
.ai-panel {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  z-index: var(--z-modal);
  width: min(440px, 94vw);
  display: flex;
  flex-direction: column;
  /* 面板本身也是一块液态玻璃，而不是实色板 */
  background: var(--lg-sheen), var(--lg-surface-pop);
  border-left: 1px solid var(--lg-edge);
  box-shadow: var(--lg-shadow), var(--lg-inner);
  backdrop-filter: var(--lg-blur);
  -webkit-backdrop-filter: var(--lg-blur);
  transform: translateX(101%);
  /* 收起时彻底隐藏：面板移出屏幕了，但 box-shadow 还会散回视口边缘，
     在页面右侧留下一条阴影带 */
  visibility: hidden;
  box-shadow: none;
  transition: transform var(--dur-base) var(--ease), visibility var(--dur-base);
}

.ai-panel.open {
  transform: none;
  visibility: visible;
  box-shadow: var(--lg-shadow), var(--lg-inner);
}

.ai-head {
  height: 56px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0 14px;
  border-bottom: 1px solid var(--lg-edge);
}

.ai-title {
  font-size: 0.92rem;
  font-weight: 600;
}

.ai-model {
  font-size: 0.72rem;
  color: var(--text-3);
  padding: 2px 7px;
  border-radius: 999px;
  background: var(--bg-soft);
}

.ai-model.legacy {
  color: var(--accent-text);
  background: color-mix(in srgb, var(--accent) 12%, transparent);
}

.ai-icon-btn {
  margin-left: auto;
  width: 30px;
  height: 30px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 8px;
  color: var(--text-2);
  transition: all var(--dur) var(--ease);
}

.ai-icon-btn:hover {
  color: var(--text);
  background: var(--bg-soft);
}

/* ---------- 未配置模型 ---------- */
.ai-notice {
  margin: auto;
  padding: 18px;
  text-align: center;
}

.ai-notice-title {
  margin: 0 0 12px;
  font-size: 0.9rem;
  font-weight: 600;
}

.ai-go {
  padding: 7px 22px;
  border-radius: 10px;
  background: var(--accent-fill);
  color: var(--white);
  font-size: 0.85rem;
  font-weight: 600;
}

/* ---------- 状态查询失败 ----------
   故障提示带贴在消息区上方，不吃掉对话内容：失败不该把用户写了一半的
   指令一起卷走。文字用实色 token，不靠 opacity 淡化（暗色主题下会糊）。 */
.ai-error {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 14px;
  border-bottom: 1px solid var(--lg-edge);
  background: var(--accent-soft);
  color: var(--text);
  font-size: 0.82rem;
}

.ai-error-text {
  flex: 1;
  min-width: 0;
  margin: 0;
}

.ai-retry {
  flex-shrink: 0;
  padding: 4px 14px;
  border-radius: 8px;
  border: 1px solid var(--accent);
  background: var(--card);
  color: var(--accent-text);
  font-size: 0.78rem;
  font-weight: 600;
  transition: all var(--dur) var(--ease);
}

.ai-retry:hover:not(:disabled) {
  background: var(--accent-soft);
}

.ai-retry:disabled {
  border-color: var(--lg-edge);
  color: var(--text-3);
  cursor: not-allowed;
}

/* ---------- 消息区 ---------- */
.ai-list {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 16px 14px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.ai-empty {
  margin: auto 0;
  text-align: center;
}

.ai-row {
  display: flex;
}

.ai-row.user {
  justify-content: flex-end;
}

.ai-bubble {
  max-width: 92%;
  padding: 9px 12px;
  border-radius: 12px;
  font-size: 0.86rem;
  line-height: 1.7;
  word-break: break-word;
}

.user-bubble {
  background: var(--accent-fill);
  color: var(--white);
  white-space: pre-wrap;
}

.ai-bubble-main {
  /* AI 气泡：玻璃面上的「磨砂块」，靠高一点的反差立在面板上 */
  background: color-mix(in srgb, var(--card) 70%, transparent);
  color: var(--text);
  min-width: 40px;
  box-shadow: inset 0 1px 0 color-mix(in srgb, var(--lg-edge) 60%, transparent);
}

/* AI 回复的 Markdown 渲染 */
/* 流式期间的纯文本容器：必须保留换行与连续空格，否则和渲染后的观感差异很大
   （模型输出里的换行会全被折叠成空格）。与前台 AskAi 的 .ask-raw 一致。 */
.ai-raw {
  white-space: pre-wrap;
  word-break: break-word;
}

.ai-md :deep(p) {
  margin: 0 0 6px;
}

.ai-md :deep(p:last-child) {
  margin-bottom: 0;
}

.ai-md :deep(ul),
.ai-md :deep(ol) {
  margin: 4px 0;
  padding-left: 18px;
}

.ai-md :deep(li) {
  margin: 2px 0;
}

.ai-md :deep(code) {
  padding: 1px 5px;
  border-radius: 5px;
  background: color-mix(in srgb, var(--text) 8%, transparent);
  font-size: 0.82em;
}

.ai-md :deep(pre) {
  margin: 6px 0;
  padding: 9px 11px;
  border-radius: 9px;
  overflow-x: auto;
  background: color-mix(in srgb, var(--text) 9%, transparent);
}

.ai-md :deep(pre code) {
  padding: 0;
  background: none;
}

.ai-md :deep(strong) {
  font-weight: 600;
}

.ai-md :deep(a) {
  color: var(--accent-text);
}

/* ---------- 图片卡片 ---------- */
.ai-imgs {
  margin-top: 8px;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}

.ai-imgs-empty,
.ai-imgs-note {
  grid-column: 1 / -1;
  font-size: 0.78rem;
  color: var(--text-3);
}

.ai-img-source-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  margin-top: 2px;
}

.ai-img-source {
  font-size: 0.64rem;
  color: var(--text-3);
  background: var(--bg-soft);
  padding: 1px 5px;
  border-radius: 4px;
}

.ai-img-link {
  font-size: 0.66rem;
  color: var(--accent-text);
  text-decoration: underline;
}

.ai-cover-preview {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-bottom: 6px;
}

.ai-cover-preview img {
  width: 100%;
  max-height: 140px;
  object-fit: cover;
  border-radius: 6px;
  background: var(--bg-soft);
}

.ai-cover-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  font-size: 0.7rem;
  color: var(--text-3);
}

.ai-img-card {
  border: 1px solid var(--border);
  border-radius: 10px;
  overflow: hidden;
  background: var(--card);
  display: flex;
  flex-direction: column;
}

.ai-img-card img {
  width: 100%;
  aspect-ratio: 4 / 3;
  object-fit: cover;
  display: block;
  background: var(--bg-soft);
}

.ai-img-card.saving {
  opacity: 0.55;
}

.ai-img-meta {
  padding: 5px 7px 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.ai-img-title {
  font-size: 0.72rem;
  line-height: 1.4;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.ai-img-license {
  font-size: 0.66rem;
  color: var(--text-3);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.ai-img-acts {
  display: flex;
  gap: 6px;
  padding: 6px 7px 7px;
}

.ai-img-btn {
  flex: 1;
  padding: 4px 0;
  border-radius: 7px;
  font-size: 0.74rem;
  background: var(--accent-fill);
  color: var(--white);
  font-weight: 600;
}

.ai-img-btn.ghost {
  background: var(--bg-soft);
  color: var(--text-2);
  font-weight: 500;
}

.ai-img-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

/* ---------- 站内文章列表 ---------- */
.ai-arts {
  margin-top: 8px;
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.ai-art {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 9px;
  border-radius: 8px;
  border: 1px solid var(--border);
  text-align: left;
  transition: all var(--dur) var(--ease);
}

.ai-art:hover {
  border-color: var(--accent);
}

/* 网页搜索结果变体：外链形态，标题与摘要纵向堆叠，摘要单行截断 */
.ai-art.web {
  flex-direction: column;
  align-items: stretch;
  gap: 2px;
  color: inherit;
}

.ai-art.web .ai-art-slug {
  max-width: none;
  white-space: normal;
  display: -webkit-box;
  -webkit-line-clamp: 1;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.ai-art-title {
  font-size: 0.78rem;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.ai-art-slug {
  flex-shrink: 0;
  font-size: 0.68rem;
  color: var(--text-3);
  max-width: 110px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.ai-read {
  margin-top: 8px;
  font-size: 0.76rem;
  color: var(--text-3);
  padding: 5px 9px;
  border-radius: 8px;
  border: 1px dashed var(--border);
}

/* ---------- 已执行动作 + 撤销 ---------- */
.ai-applied {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 8px;
}

/* ---------- 历史会话抽屉（A4） ---------- */
.session-btn {
  margin-left: auto;
}

.session-btn.active {
  color: var(--accent-text);
  background: var(--accent-soft);
}

.ai-sessions {
  flex-shrink: 0;
  max-height: 42vh;
  overflow-y: auto;
  padding: 10px 14px 12px;
  border-bottom: 1px solid var(--lg-edge);
  background: color-mix(in srgb, var(--card) 55%, transparent);
}

.ai-sessions-head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 6px;
}

.ai-sessions-title {
  font-size: 0.8rem;
  font-weight: 600;
}

.ai-sessions-new {
  margin-left: auto;
  padding: 3px 10px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: var(--card);
  color: var(--text-2);
  font-size: 0.74rem;
}

.ai-sessions-new:hover:not(:disabled) {
  border-color: var(--accent);
  color: var(--accent-text);
}

.ai-sessions-empty {
  margin: 6px 0;
  font-size: 0.78rem;
  color: var(--text-3);
}

.ai-sessions-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.ai-session {
  display: flex;
  align-items: center;
  gap: 2px;
  border-radius: 8px;
}

.ai-session:hover,
.ai-session.current {
  background: var(--bg-soft);
}

.ai-session-open {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
  padding: 6px 8px;
  text-align: left;
  color: var(--text);
}

.ai-session-title {
  font-size: 0.8rem;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.ai-session-meta {
  font-size: 0.68rem;
  color: var(--text-3);
}

.ai-session-act {
  flex-shrink: 0;
  width: 22px;
  height: 22px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 6px;
  color: var(--text-3);
}

.ai-session-act:hover {
  color: var(--text);
  background: color-mix(in srgb, var(--text) 8%, transparent);
}

.ai-session-act.danger:hover {
  color: var(--danger);
}

/* ---------- 待确认的写操作 / 发布（A3） ---------- */
.ai-pending {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 10px;
}

.ai-diff {
  border: 1px solid var(--border);
  border-radius: 10px;
  overflow: hidden;
  background: color-mix(in srgb, var(--card) 82%, transparent);
}

.ai-diff.publish {
  border-color: color-mix(in srgb, var(--accent) 45%, var(--border));
}

.ai-diff-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 10px;
  border-bottom: 1px solid var(--border);
  font-size: 0.76rem;
}

.ai-diff-label {
  font-weight: 600;
}

.ai-diff-badge {
  margin-left: auto;
  padding: 1px 7px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--accent) 16%, transparent);
  color: var(--accent-text);
  font-size: 0.68rem;
}

.ai-diff-body {
  padding: 7px 0;
  font-family: var(--font-mono);
  font-size: 0.74rem;
  line-height: 1.55;
  overflow-x: auto;
}

.ai-diff-line {
  display: flex;
  gap: 6px;
  padding: 0 10px;
  white-space: pre-wrap;
  word-break: break-word;
}

.ai-diff-line.add {
  background: color-mix(in srgb, var(--success-text) 12%, transparent);
}

.ai-diff-line.del {
  background: color-mix(in srgb, var(--danger) 10%, transparent);
}

.ai-diff-sign {
  flex-shrink: 0;
  width: 10px;
  opacity: 0.7;
}

.ai-diff-text {
  min-width: 0;
}

.ai-diff-more,
.ai-diff-stat {
  margin: 4px 10px 0;
  font-size: 0.7rem;
  color: var(--text-3);
}

.ai-diff-note {
  margin: 0;
  padding: 8px 10px;
  font-size: 0.76rem;
  line-height: 1.6;
  color: var(--text-2);
}

.ai-diff-value {
  margin: 0;
  padding: 2px 10px;
  white-space: pre-wrap;
  word-break: break-word;
}

.ai-diff-value.add {
  color: var(--accent-text);
}

.ai-diff-value.del {
  color: var(--text-3);
  text-decoration: line-through;
}

.ai-diff-opt {
  margin: 0;
  padding: 2px 10px;
}

.ai-diff-opt .del {
  color: var(--text-3);
  text-decoration: line-through;
}

.ai-diff-opt .add {
  color: var(--accent-text);
}

.ai-diff-acts {
  display: flex;
  gap: 6px;
  padding: 7px 10px;
  border-top: 1px solid var(--border);
}

.ai-diff-btn {
  padding: 4px 12px;
  border-radius: 7px;
  border: 1px solid var(--border);
  background: var(--card);
  color: var(--text-2);
  font-size: 0.76rem;
  transition: all var(--dur) var(--ease);
}

.ai-diff-btn:hover:not(:disabled) {
  border-color: var(--accent);
  color: var(--accent-text);
}

.ai-diff-btn.primary {
  border-color: transparent;
  background: var(--accent-fill);
  color: var(--white);
  font-weight: 600;
}

.ai-diff-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.ai-applied-tag {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 0.72rem;
  padding: 2px 8px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--accent) 14%, transparent);
  color: var(--accent-text);
}

.ai-applied-tag.undone {
  background: var(--bg-soft);
  color: var(--text-3);
  text-decoration: line-through;
}

.ai-undo {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 15px;
  height: 15px;
  border-radius: 50%;
  color: inherit;
  opacity: 0.75;
}

.ai-undo:hover {
  opacity: 1;
  background: color-mix(in srgb, var(--accent) 22%, transparent);
}

.ai-typing {
  display: inline-block;
  width: 6px;
  height: 14px;
  vertical-align: middle;
  background: var(--text-3);
  animation: ai-blink 1s steps(2, start) infinite;
}

@keyframes ai-blink {
  to {
    visibility: hidden;
  }
}

/* ---------- 快捷操作 ---------- */
.ai-quick {
  flex-shrink: 0;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: 8px 14px 0;
}

.ai-chip {
  position: relative;
  padding: 5px 11px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: var(--card);
  color: var(--text-2);
  font-size: 0.78rem;
  transition: all var(--dur) var(--ease);
}

.ai-chip:hover:not(:disabled) {
  border-color: var(--accent);
  color: var(--accent-text);
}

.ai-chip:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.ai-chip.off {
  opacity: 0.45;
}

.ai-dot {
  position: absolute;
  top: 3px;
  right: 3px;
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--accent);
}

/* ---------- 输入区 ---------- */
.ai-input {
  flex-shrink: 0;
  display: flex;
  gap: 8px;
  align-items: flex-end;
  padding: 12px 14px;
  border-top: 1px solid var(--lg-edge);
}

.ai-textarea {
  flex: 1;
  min-width: 0;
  resize: none;
  padding: 8px 10px;
  border-radius: 10px;
  border: 1px solid var(--lg-edge);
  background: color-mix(in srgb, var(--card) 72%, transparent);
  color: var(--text);
  font-family: inherit;
  font-size: 0.86rem;
  line-height: 1.6;
  outline: none;
}

.ai-textarea:focus {
  border-color: var(--accent);
}

.ai-send {
  flex-shrink: 0;
  width: 36px;
  height: 36px;
  border-radius: 10px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--accent-fill);
  color: var(--white);
  font-size: 0.8rem;
  font-weight: 600;
  transition: opacity var(--dur) var(--ease);
}

.ai-send:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.ai-send.stop {
  width: auto;
  padding: 0 14px;
  background: var(--bg-soft);
  color: var(--text-2);
}
</style>
