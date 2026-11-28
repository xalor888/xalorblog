<template>
  <!-- 传送挂到 body：组件本在文章页 main（z-index:1 的层叠上下文）里，
       fixed 浮层会被关进该上下文集内，z-index 再高也压不住外面的回到顶部工具条 -->
  <!-- 按钮并进右下角浮层栈（和点赞/评论/回顶那排按钮同一列，永不互相压住） -->
  <Teleport :to="dockTarget">
    <button v-if="!open" class="dock-btn ask-fab" type="button" title="问 AI" aria-label="问 AI" @click="toggle">
      <XIcon name="Sparkles" :size="18" />
    </button>
  </Teleport>

  <!-- 面板单独挂 body（覆盖式弹层），底部贴在浮层栈上方 -->
  <Teleport to="body">
    <!-- 这是**模态**面板：role=dialog + aria-modal 声明「打开时背景不可达」，
         必须配真的焦点约束（useFocusTrap）才算数 —— 只写 aria-modal 而
         Tab 仍能走到背后页面，是比不写更误导读屏用户的用法。
         名字取自标题元素（aria-labelledby），别再单独写一份 aria-label：
         两份同时存在时只有 labelledby 生效，另一份会悄悄烂掉。 -->
    <section
      v-if="open"
      ref="panelRef"
      class="ask-box"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ask-ai-title"
      :style="{ '--ask-bottom': bottomOffset + 'px' }"
    >
      <header class="ask-head">
        <span id="ask-ai-title" class="ask-title">问这篇</span>
        <button class="ask-close" type="button" title="关闭" aria-label="关闭问 AI 面板" @click="close">
          <XIcon name="X" :size="14" />
        </button>
      </header>

      <div ref="listEl" class="ask-list">
        <!-- 还没问过：给三个一键问题，降低使用门槛 -->
        <div v-if="!messages.length" class="ask-hello">
          <p class="ask-hint">就这篇文章的内容提问</p>
          <div class="ask-suggests">
            <button v-for="s in suggests" :key="s" class="ask-suggest" type="button" @click="send(s)">{{ s }}</button>
          </div>
        </div>

        <div v-for="(m, i) in messages" :key="i" class="ask-row" :class="m.role">
          <div class="ask-wrap">
            <div v-if="m.role === 'assistant'" class="ask-bubble">
              <!-- 工具时间线：让读者看到「查了什么、花了多久、拿到几条」，而不是一句会消失的「正在搜索」 -->
              <ul v-if="m.tools && m.tools.length" class="ask-tools" aria-label="工具调用">
                <li v-for="t in m.tools" :key="t.id" class="ask-tool" :class="t.state">
                  <span class="ask-tool-dot" aria-hidden="true"></span>
                  <span class="ask-tool-label">{{ t.label || t.name }}</span>
                  <span v-if="t.state === 'running'" class="ask-tool-state">执行中…</span>
                  <span v-else-if="t.state === 'ok'" class="ask-tool-state">{{ t.count ? t.count + ' 条 · ' : '' }}{{ t.ms }}ms</span>
                  <span v-else class="ask-tool-state">失败</span>
                </li>
              </ul>

              <!-- 流式期间渲染纯文本：markdown 是块级元素，会把光标挤到下一行（看着像错位） -->
              <template v-if="m.streaming">
                <span v-if="!m.content && !m.tools.length" class="ask-status">正在思考…</span>
                <span v-else-if="!m.content" class="ask-status">正在整理…</span>
                <span v-if="m.content" class="ask-raw">{{ m.content }}</span>
                <span v-if="m.content" class="ask-cursor"></span>
              </template>
              <div v-else-if="m.content" class="ask-md" v-html="renderMarkdown(m.content)"></div>

              <p v-if="m.cancelled" class="ask-note">已停止回答</p>
              <p v-if="m.error" class="ask-note ask-error">{{ m.error.message }}</p>
              <p v-if="m.limit" class="ask-note">{{ m.limit }}</p>

              <!-- 引用：文章给 slug 链接 + 摘要片段；网页给原链接 -->
              <div v-if="m.citations.length" class="ask-cites">
                <span class="ask-cites-title">参考</span>
                <a
                  v-for="c in m.citations"
                  :key="c.slug || c.url"
                  class="ask-cite"
                  :href="citationHref(c)"
                  :target="c.kind === 'web' ? '_blank' : undefined"
                  :rel="c.kind === 'web' ? 'noopener noreferrer' : undefined"
                >
                  <span class="ask-cite-title">{{ c.title }}</span>
                  <span v-if="c.snippet" class="ask-cite-snippet">{{ c.snippet }}</span>
                </a>
              </div>

              <!-- 追问建议：完成后可一键接着问 -->
              <div v-if="!m.streaming && m.suggestions.length" class="ask-follow">
                <button v-for="s in m.suggestions" :key="s" class="ask-suggest ask-follow-btn" type="button" @click="send(s)">
                  {{ s }}
                </button>
              </div>
            </div>
            <div v-else class="ask-bubble">{{ m.content }}</div>

            <!-- 回答完成：停止 / 重试 / 复制；失败与取消都能重试，不必重打开面板 -->
            <div v-if="m.role === 'assistant'" class="ask-actions">
              <button v-if="m.streaming" class="ask-copy" type="button" @click="cancel(m)">停止</button>
              <button v-else-if="canRetry(m)" class="ask-copy" type="button" @click="retry(m)">重试</button>
              <button v-if="!m.streaming && m.content" class="ask-copy" type="button" @click="copyAnswer(m)">
                {{ m.copied ? '已复制' : '复制' }}
              </button>
            </div>
          </div>
        </div>
      </div>

      <form class="ask-form" @submit.prevent="send()">
        <input v-model="draft" class="ask-field" :disabled="pending" placeholder="输入问题…" maxlength="500" />
        <!-- 纯图标按钮必须有 aria-label：读屏只会念「按钮」，不说是干什么的。
             旁边虽有输入框，但用 Tab 直接落到这个按钮时听不到上下文。 -->
        <button
          class="ask-send"
          type="submit"
          :disabled="!draft.trim() || pending"
          :aria-label="pending ? '正在回答，请稍候' : '发送问题'"
        >
          <XIcon name="Send" :size="15" />
        </button>
      </form>
    </section>
  </Teleport>
</template>

<script setup>
import { ref, nextTick, onMounted, onUnmounted } from 'vue';
import XIcon from '@/components/ui/XIcon.vue';
import { useFocusTrap } from '@/composables/useFocusTrap';
import { signedFetch } from '@/utils/signedFetch';
import { ensurePass } from '@/utils/pass';
import { renderMarkdown } from '@/utils/markdown';
import { ensureMarkdownStyles } from '@/styles/markdown';

// AI 回答里的代码块用 markdown.css 的 .code-block 外壳（复制按钮等），按需注入
ensureMarkdownStyles();
import { copyText } from '@/utils/clipboard';
import { readSessionValue, writeSessionValue } from '@/utils/secureStorage';
import {
  applyAgentEvent,
  buildAskHistory,
  canRetry,
  citationHref,
  createReplyState,
  parseSseFrames,
} from '@/utils/askAgent';

const props = defineProps({
  slug: { type: String, required: true },
});

const API_PREFIX = import.meta.env.VITE_API_PREFIX || '/api';

const open = ref(false);
const available = ref(false);
/** 面板根元素（焦点陷阱的作用域边界） */
const panelRef = ref(null);
/** 底部偏移：面板抬到浮层栈上方（默认 20） */
const bottomOffset = ref(20);
/** 按钮并进右下角浮层栈；栈不存在时退回 body（避免 Teleport 目标缺失告警） */
const dockTarget = ref('body');
const messages = ref([]);
const draft = ref('');
const pending = ref(false);
const listEl = ref(null);
let controller = null;

const suggests = ['总结一下全文', '核心观点是什么', '列出 3 个要点'];

/* ---------- 访客短会话（A4） ----------
 * 令牌只放在 sessionStorage：换标签页/关浏览器就换一个身份，服务端按它的
 * HMAC 归并问答，2 小时滑动过期。库里不存原令牌，也不存任何读者身份信息。
 */
/** 按文章分键：读者在 A 文里的问答不该出现在 B 文的面板里 */
const VISITOR_KEY = `xalor-ai-visitor:${props.slug}`;
const VISITOR_RE = /^[A-Za-z0-9_-]{16,64}$/;
let visitorToken = '';

function randomToken(bytes = 24) {
  const buf = new Uint8Array(bytes);
  try {
    crypto.getRandomValues(buf);
  } catch (e) {
    for (let i = 0; i < buf.length; i++) buf[i] = Math.floor(Math.random() * 256);
  }
  let s = '';
  for (const b of buf) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function ensureVisitorToken() {
  if (visitorToken) return visitorToken;
  const saved = readSessionValue(VISITOR_KEY);
  visitorToken = VISITOR_RE.test(saved) ? saved : randomToken();
  if (visitorToken !== saved) writeSessionValue(VISITOR_KEY, visitorToken);
  return visitorToken;
}

/** 打开面板时回填同一标签页里的历史（最多 10 条） */
async function loadVisitorSession() {
  const token = ensureVisitorToken();
  if (!token) return;
  try {
    await ensurePass();
    const res = await signedFetch(`${API_PREFIX}/ai/visitor/session?token=${encodeURIComponent(token)}`);
    const json = await res.json().catch(() => null);
    const rows = Array.isArray(json?.data?.messages) ? json.data.messages : [];
    if (!rows.length || messages.value.length) return;
    const restored = [];
    for (const m of rows) {
      if (!m || typeof m.content !== 'string' || !m.content.trim()) continue;
      if (m.role === 'user') {
        restored.push({ role: 'user', content: m.content });
      } else if (m.role === 'assistant') {
        const reply = createReplyState('');
        reply.content = m.content;
        reply.streaming = false;
        reply.done = true;
        restored.push(reply);
      }
    }
    if (restored.length) messages.value = restored;
  } catch (e) {
    /* 历史只是加分项：失败不打扰读者 */
  }
}

/** 一轮问答完成后落库；失败静默（不能因为观测打断对话） */
async function saveVisitorTurn(question, answer) {
  const token = ensureVisitorToken();
  const q = String(question || '').trim().slice(0, 500);
  const a = String(answer || '').trim().slice(0, 8000);
  if (!token || !q || !a) return;
  try {
    await signedFetch(`${API_PREFIX}/ai/visitor/messages`, {
      method: 'POST',
      body: { token, question: q, answer: a },
    });
  } catch (e) {
    /* 静默 */
  }
}

async function scrollToEnd() {
  await nextTick();
  const el = listEl.value;
  if (el) el.scrollTop = el.scrollHeight;
}

/** 站点没配模型就不显示入口，避免点了才报错 */
async function checkAvailable() {
  try {
    // 闸门对 /api 全量生效（/ai 不在白名单），所以必须走带票据+签名的请求。
    // 先等 PoW 票据就绪：首次打开页面时挑战可能还没算完，此时直接请求必然 403，
    // 且不重试的话浮窗会一直点不开（表现为「AI 没刷新出来」）。
    await ensurePass();
    const res = await signedFetch(`${API_PREFIX}/ai/status`);
    const json = await res.json();
    available.value = json?.data?.ready === true;
  } catch (e) {
    available.value = false;
  }
}

// 挂载即查；没查到（票据未就绪/网络抖动）每 10s 重试一次，最多 6 次，
// 避免「第一次没查到后来永远不可用」
let retryTimer = null;
function scheduleRetry() {
  let attempts = 0;
  retryTimer = setInterval(async () => {
    if (available.value || attempts >= 6) {
      clearInterval(retryTimer);
      retryTimer = null;
      return;
    }
    attempts += 1;
    await checkAvailable();
  }, 10000);
}

function toggle() {
  if (!available.value) return;
  open.value = true;
}

/**
 * 关面板只收起，不重置会话：重新打开要能看到刚才问过的问题
 * （和原来的 `open = false` 完全一致，只是把出口收成一个函数，
 * 让按钮、Esc、useFocusTrap 三处走同一条路径）。
 */
function close() {
  open.value = false;
}

/**
 * 焦点管理：打开把焦点移进面板、Tab 锁在面板内、Esc 关闭、关闭还焦。
 *
 * 还焦目标不能用「打开前的 activeElement」—— 触发它的那颗悬浮按钮带
 * `v-if="!open"`，打开瞬间就被卸载了，记下来也 focus 不到（会静默落回 body）。
 * 所以显式回到同一位置的那颗按钮：面板关掉后它会被重新渲染出来。
 */
useFocusTrap(panelRef, open, {
  onClose: () => close(),
  returnFocusTo: () => document.querySelector('.ask-fab'),
});

/** 复制一条回答（不用全局弹层，按钮自身变「已复制」就够）
 *
 *  复制链路统一在 utils/clipboard.js（clipboard → execCommand 兜底 → iOS
 *  setSelectionRange），本组件与 CommentItem.vue 曾各抄一份重复实现。
 *  失败时什么都不亮 —— 让用户知道得手动选，文案与原来一致。 */
async function copyAnswer(m) {
  const text = String(m.content || '').trim();
  if (!text) return;
  if (!(await copyText(text))) return; // 没复制成功就不亮「已复制」
  m.copied = true;
  setTimeout(() => {
    m.copied = false;
  }, 1600);
}

/** 把一条助手消息真正跑完：SSE 解析/状态合并交给 utils/askAgent.js，组件只管画 */
async function runStream(question, reply) {
  pending.value = true;
  controller = new AbortController();
  try {
    const history = buildAskHistory(messages.value);
    const res = await signedFetch(`${API_PREFIX}/ai/ask`, {
      method: 'POST',
      body: { slug: props.slug, question, history },
      headers: { Accept: 'text/event-stream' },
      signal: controller.signal,
    });

    if (res.status === 429) {
      reply.error = { code: 'RATE_LIMITED', message: '问得有点频繁，歇一会儿再问。', retryable: true };
      reply.streaming = false;
      return;
    }
    if (!res.ok || !res.body) {
      reply.error = { code: 'HTTP_ERROR', message: '暂时问不了，稍后再试。', retryable: true };
      reply.streaming = false;
      return;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      // 解析器返回「完整帧」与「剩余半帧」：半帧不能丢，否则跨 chunk 的事件会少一条
      const parsed = parseSseFrames(buf);
      buf = parsed.rest;
      for (const ev of parsed.events) {
        applyAgentEvent(reply, ev);
        if (ev.type === 'text' || ev.type === 'tool' || ev.type === 'error') scrollToEnd();
      }
    }
    if (!reply.content && !reply.error) {
      applyAgentEvent(reply, { type: 'error', code: 'EMPTY_ANSWER', message: '没有返回内容，请重试', retryable: true });
    }
  } catch (e) {
    if (controller?.signal.aborted || e?.name === 'AbortError') {
      reply.cancelled = true;
    } else {
      reply.error = { code: 'NETWORK', message: '连接中断，请重试。', retryable: true };
    }
  } finally {
    reply.streaming = false;
    pending.value = false;
    controller = null;
    scrollToEnd();
    // 只有拿到完整回答才落库：中断/失败的回答存进去，下次回填会被当成事实
    if (!reply.cancelled && !reply.error && String(reply.content || '').trim()) {
      saveVisitorTurn(question, reply.content);
    }
  }
}

/** 发问：preset 来自一键问题/追问按钮；不传则取输入框内容（表单提交） */
async function send(preset) {
  const question = String(preset ?? draft.value ?? '').trim();
  if (!question || pending.value) return;
  draft.value = '';
  messages.value.push({ role: 'user', content: question });
  // 必须从数组里把响应式代理**读回来**再改，不能留着一个原始对象引用。
  //
  // 为什么：push 进去的是裸对象，Vue 只在读数组元素时才包一层代理，
  // 原始引用本身没有被代理。写 reply.content 改的是裸对象，
  // 依赖收集到的却是代理 —— 于是流式正文一个字都不上屏。
  // 实测（裸对象写入 0 次重渲染 / 代理写入 1 次）。
  messages.value.push(createReplyState(question));
  const reply = messages.value[messages.value.length - 1];
  await scrollToEnd();
  await runStream(question, reply);
}

/** 重试：复用原提问，替换掉那条失败/取消的回答，不重复插入用户消息 */
async function retry(m) {
  if (!m || pending.value || !m.question) return;
  const idx = messages.value.indexOf(m);
  if (idx < 0) return;
  messages.value.splice(idx, 1, createReplyState(m.question));
  const reply = messages.value[idx];
  await scrollToEnd();
  await runStream(m.question, reply);
}

/** 停止：中断请求；服务端 req close 会 abort 上游，不再继续烧 token */
function cancel(m) {
  if (!m || !m.streaming) return;
  m.cancelled = true;
  if (controller) controller.abort();
}

/** 面板贴在右下角浮层栈上方：栈里按钮数量不固定，所以量实际高度而不是写死数值 */
function syncBottom() {
  const dock = document.querySelector('#float-dock') || document.querySelector('.side-tools');
  if (!dock) {
    bottomOffset.value = 20;
    return;
  }
  const cs = getComputedStyle(dock);
  const gap = parseFloat(cs.bottom) || 20;
  bottomOffset.value = Math.round(gap + dock.getBoundingClientRect().height + 12);
}

onMounted(() => {
  if (document.querySelector('#float-dock')) dockTarget.value = '#float-dock';
  syncBottom();
  window.addEventListener('resize', syncBottom);
  checkAvailable().then(() => {
    if (!available.value) scheduleRetry();
    else loadVisitorSession();
  });
});

onUnmounted(() => {
  window.removeEventListener('resize', syncBottom);
  if (retryTimer) {
    clearInterval(retryTimer);
    retryTimer = null;
  }
  if (controller) controller.abort();
});
</script>

<style scoped>
/* 基础几何与玻璃材质来自全局 .dock-btn（main.css），这里只保留差异态 */
.ask-fab {
  flex-shrink: 0;
  color: var(--accent-text);
  transition: transform var(--dur) var(--ease);
}

.ask-fab:hover {
  transform: translateY(-2px);
}

.ask-box {
  position: fixed;
  right: 20px;
  /* 同列贴在工具条上方展开，不压住那排按钮 */
  bottom: var(--ask-bottom, 20px);
  /* 必须自带层级：面板单独挂在 body 下，没有父级容器给它撑层级，
     不写 z-index 就会被浮层按钮栈、导航等盖住（手机上表现为"点开啥也看不到"） */
  z-index: calc(var(--z-float) + 40);
  width: min(360px, calc(100vw - 40px));
  max-height: min(520px, calc(100vh - 40px));
  display: flex;
  flex-direction: column;
  border-radius: 18px;
  overflow: hidden;
  background: var(--sg-sheen), var(--sg-tint), var(--sg-surface);
  border: 1px solid var(--sg-edge);
  box-shadow: var(--sg-shadow), var(--sg-inner);
  backdrop-filter: var(--sg-blur);
  -webkit-backdrop-filter: var(--sg-blur);
}

.ask-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  border-bottom: 1px solid var(--sg-edge);
}

.ask-title {
  font-size: 0.84rem;
  font-weight: 600;
}

.ask-close {
  margin-left: auto;
  width: 26px;
  height: 26px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  color: var(--text-3);
  transition: all var(--dur) var(--ease);
}

.ask-close:hover {
  color: var(--white);
  background: var(--accent-fill);
}

.ask-list {
  flex: 1;
  min-height: 120px;
  overflow-y: auto;
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  overflow-x: hidden;
}

.ask-hint {
  margin: 0 0 10px;
  font-size: 0.8rem;
  line-height: 1.7;
  color: var(--text-3);
}

.ask-hello {
  margin: auto 0;
}

/* 一键问题 */
.ask-suggests {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.ask-suggest {
  padding: 8px 12px;
  border-radius: 10px;
  border: 1px solid var(--sg-edge);
  background: color-mix(in srgb, var(--text) 4%, transparent);
  color: var(--text-2);
  font-size: 0.82rem;
  text-align: left;
  transition: all var(--dur) var(--ease);
}

.ask-suggest:hover {
  color: var(--accent-text);
  border-color: var(--accent);
}

.ask-row {
  display: flex;
}

.ask-row.user {
  justify-content: flex-end;
}

/* 气泡 + 操作行 的容器 */
.ask-wrap {
  position: relative;
  max-width: 88%;
  min-width: 0;
}

.ask-bubble {
  padding: 8px 11px;
  border-radius: 12px;
  font-size: 0.84rem;
  line-height: 1.7;
  word-break: break-word;
}

.ask-row.user .ask-bubble {
  background: var(--accent-fill);
  color: var(--white);
  white-space: pre-wrap;
}

.ask-row.assistant .ask-bubble {
  background: color-mix(in srgb, var(--text) 7%, transparent);
  color: var(--text);
}

/* 回答里的 Markdown */
.ask-md :deep(p) {
  margin: 0 0 5px;
}

.ask-md :deep(p:last-child) {
  margin-bottom: 0;
}

.ask-md :deep(ul),
.ask-md :deep(ol) {
  margin: 4px 0;
  padding-left: 17px;
}

.ask-md :deep(li) {
  margin: 2px 0;
}

.ask-md :deep(code) {
  padding: 1px 5px;
  border-radius: 5px;
  background: color-mix(in srgb, var(--text) 10%, transparent);
  font-size: 0.82em;
}

.ask-md :deep(pre) {
  margin: 6px 0;
  padding: 8px 10px;
  border-radius: 9px;
  overflow-x: auto;
  background: color-mix(in srgb, var(--text) 10%, transparent);
}

.ask-md :deep(pre code) {
  padding: 0;
  background: none;
}

/* 工具时间线：一行一次调用，完成后保留（读者可回看查了什么） */
.ask-tools {
  list-style: none;
  margin: 0 0 7px;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.ask-tool {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  font-size: 0.72rem;
  color: var(--text-3);
}

.ask-tool-dot {
  flex-shrink: 0;
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: currentColor;
  opacity: 0.7;
}

.ask-tool.running .ask-tool-dot {
  background: var(--accent);
  opacity: 1;
  animation: ask-pulse 1.2s var(--ease) infinite;
}

.ask-tool.error .ask-tool-dot {
  background: var(--danger);
}

.ask-tool-label {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ask-tool-state {
  flex-shrink: 0;
  opacity: 0.75;
}

.ask-follow {
  display: flex;
  flex-direction: column;
  gap: 5px;
  margin-top: 9px;
}

.ask-follow-btn {
  font-size: 0.76rem;
  padding: 5px 9px;
}

/* 引用列表 */
.ask-cites {
  margin-top: 9px;
  padding-top: 7px;
  border-top: 1px dashed var(--sg-edge);
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.ask-cites-title {
  font-size: 0.7rem;
  color: var(--text-3);
}

.ask-cite {
  display: flex;
  flex-direction: column;
  gap: 1px;
  padding: 4px 6px;
  border-radius: 7px;
  color: var(--text-2);
  text-decoration: none;
  transition: background var(--dur) var(--ease);
}

.ask-cite:hover {
  background: color-mix(in srgb, var(--text) 6%, transparent);
  color: var(--accent-text);
}

.ask-cite-title {
  font-size: 0.76rem;
  font-weight: 600;
}

.ask-cite-snippet {
  font-size: 0.7rem;
  color: var(--text-3);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

/* 操作行：停止 / 重试 / 复制 */
.ask-actions {
  display: flex;
  justify-content: flex-end;
  gap: 6px;
  margin-top: 3px;
}

.ask-copy {
  font-size: 0.7rem;
  color: var(--text-3);
  padding: 1px 4px;
  border-radius: 5px;
  transition: color var(--dur) var(--ease);
}

.ask-copy:hover {
  color: var(--accent-text);
}

.ask-row.assistant {
  margin-bottom: 10px;
}

.ask-note {
  margin: 6px 0 0;
  font-size: 0.76rem;
  color: var(--text-3);
}

.ask-error {
  color: var(--danger);
}

/* 打字光标：紧跟文本末尾的内联光标（早先钉在气泡右下角，看着就是「错位」） */
.ask-cursor {
  display: inline-block;
  width: 2px;
  height: 1em;
  margin-left: 3px;
  vertical-align: text-bottom;
  background: var(--accent);
  opacity: 0.85;
  animation: ask-blink 1s steps(2, start) infinite;
}

/* 流式期间的纯文本：保留换行，等生成完再整体渲染成 Markdown */
.ask-raw {
  white-space: pre-wrap;
  word-break: break-word;
}

/* 工具执行中的状态行（检索站内文章 / 搜索网页）：弱化显示，正文到达即被替换 */
.ask-status {
  color: var(--text-3);
  font-size: 0.85em;
}

@keyframes ask-blink {
  to {
    visibility: hidden;
  }
}

@keyframes ask-pulse {
  50% {
    opacity: 0.35;
  }
}

.ask-form {
  display: flex;
  gap: 8px;
  padding: 10px 12px;
  border-top: 1px solid var(--sg-edge);
}

.ask-field {
  flex: 1;
  min-width: 0;
  padding: 7px 10px;
  border-radius: 10px;
  border: 1px solid var(--sg-edge);
  background: color-mix(in srgb, var(--text) 5%, transparent);
  color: var(--text);
  font: inherit;
  font-size: 0.84rem;
  outline: none;
}

.ask-field:focus {
  border-color: var(--accent);
}

.ask-send {
  flex-shrink: 0;
  width: 34px;
  height: 34px;
  border-radius: 10px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--accent-fill);
  color: var(--white);
}

.ask-send:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

/* 手机：按钮栈能占掉半屏，面板再贴它上方会被顶出可视区 —— 改成贴底的抽屉，
   层级高于按钮栈，直接盖在上面 */
@media (max-width: 640px) {
  .ask-box {
    left: 12px;
    right: 12px;
    bottom: 12px;
    width: auto;
    max-height: min(72vh, 560px);
  }
}
</style>
