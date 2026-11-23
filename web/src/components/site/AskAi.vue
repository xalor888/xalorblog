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
            <!-- 流式期间渲染纯文本：markdown 是块级元素，会把光标挤到下一行（看着像错位） -->
            <div v-if="m.role === 'assistant'" class="ask-bubble">
              <template v-if="m.streaming"
                ><span v-if="m.status && !m.content" class="ask-status">{{ m.status }}</span
                ><span class="ask-raw">{{ m.content }}</span
                ><span class="ask-cursor"></span
              ></template>
              <div v-else-if="m.content" class="ask-md" v-html="renderMarkdown(m.content)"></div>
            </div>
            <div v-else class="ask-bubble">{{ m.content }}</div>
            <!-- 回答完成：一键复制 -->
            <button
              v-if="m.role === 'assistant' && !m.streaming && m.content"
              class="ask-copy"
              type="button"
              @click="copyAnswer(m)"
            >
              {{ m.copied ? '已复制' : '复制' }}
            </button>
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
import { copyText } from '@/utils/clipboard';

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
const messages = ref([]); // { role, content, streaming?, copied? }
const draft = ref('');
const pending = ref(false);
const listEl = ref(null);
let controller = null;

const suggests = ['总结一下全文', '核心观点是什么', '列出 3 个要点'];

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

/** 发问：preset 来自一键问题按钮；不传则取输入框内容（表单提交） */
async function send(preset) {
  const question = String(preset ?? draft.value ?? '').trim();
  if (!question || pending.value) return;
  draft.value = '';
  messages.value.push({ role: 'user', content: question });
  messages.value.push({ role: 'assistant', content: '', streaming: true });
  // 必须从数组里把响应式代理**读回来**再改，不能留着一个原始对象引用。
  //
  // 为什么：push 进去的是裸对象，Vue 只在读数组元素时才包一层代理，
  // 原始引用本身没有被代理。写 reply.content 改的是裸对象，
  // 依赖收集到的却是代理 —— 于是流式正文一个字都不上屏：
  // 气泡始终是空的「正在思考…」，直到别处的响应式变化顺带触发重渲染，
  // 整段回答才「突然整块冒出来」。实测（裸对象写入 0 次重渲染 / 代理写入 1 次）。
  const reply = messages.value[messages.value.length - 1];
  pending.value = true;
  await scrollToEnd();

  controller = new AbortController();
  try {
    const history = messages.value.filter((m) => !m.streaming && m.content).slice(-6);
    const res = await signedFetch(`${API_PREFIX}/ai/ask`, {
      method: 'POST',
      body: { slug: props.slug, question, history },
      headers: { Accept: 'text/event-stream' },
      signal: controller.signal,
    });

    if (res.status === 429) {
      reply.content = '问得有点频繁，歇一会儿再问。';
      return;
    }
    if (!res.ok || !res.body) {
      reply.content = '暂时问不了，稍后再试。';
      return;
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
          reply.status = ''; // 收到正文即清除检索状态提示
          reply.content += ev.text;
          scrollToEnd();
        } else if (ev.type === 'status') {
          // 服务端工具执行中（检索站内文章 / 搜索网页）：临时状态行
          reply.status = String(ev.text || '');
          scrollToEnd();
        } else if (ev.type === 'error') {
          reply.status = '';
          reply.content = reply.content || ev.message || '回答失败';
        }
      }
    }
    if (!reply.content) reply.content = '（没有返回内容）';
  } catch (e) {
    if (!reply.content) reply.content = '连接中断，请重试。';
  } finally {
    reply.streaming = false;
    pending.value = false;
    controller = null;
    scrollToEnd();
  }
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
  });
});

onUnmounted(() => {
  window.removeEventListener('resize', syncBottom);
  if (retryTimer) {
    clearInterval(retryTimer);
    retryTimer = null;
  }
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

/* 气泡 + 复制按钮 的容器 */
.ask-wrap {
  position: relative;
  max-width: 88%;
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

/* 复制按钮：贴在气泡右下角外侧，不抢内容位置 */
.ask-copy {
  position: absolute;
  right: 0;
  bottom: -22px;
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
  margin-bottom: 16px;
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
