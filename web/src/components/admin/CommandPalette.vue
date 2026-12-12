<template>
  <teleport to="body">
    <transition name="cmdk-fade">
      <div v-if="open" class="cmdk-scrim" @click.self="close"></div>
    </transition>
    <transition name="cmdk-pop">
      <div
        v-if="open"
        ref="panelRef"
        class="cmdk"
        role="dialog"
        aria-modal="true"
        aria-labelledby="cmdk-title"
      >
        <h2 id="cmdk-title" class="sr-only">命令面板</h2>
        <div class="cmdk-search">
          <XIcon name="Search" :size="16" class="cmdk-search-icon" />
          <!-- combobox 语义：读屏需要知道「有一个可筛选列表 + 当前激活项」
               aria-activedescendant 指到高亮行，而不是把焦点在行间搬来搬去。 -->
          <input
            ref="inputRef"
            v-model="query"
            class="cmdk-input"
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls="cmdk-list"
            :aria-activedescendant="activeId"
            autocomplete="off"
            spellcheck="false"
            placeholder="搜索页面或操作…"
            @keydown.down.prevent="move(1)"
            @keydown.up.prevent="move(-1)"
            @keydown.enter.prevent="runActive"
            @keydown.esc.prevent="close"
          />
          <kbd class="cmdk-esc">ESC</kbd>
        </div>

        <div id="cmdk-list" class="cmdk-list" role="listbox" aria-label="命令">
          <template v-for="group in groups" :key="group.label">
            <p v-if="group.items.length" class="cmdk-group">{{ group.label }}</p>
            <button
              v-for="item in group.items"
              :id="item.id"
              :key="item.id"
              type="button"
              role="option"
              :aria-selected="item.id === activeId"
              class="cmdk-item"
              :class="{ active: item.id === activeId }"
              @mouseenter="activeIndex = item.flatIndex"
              @click="run(item)"
            >
              <span class="cmdk-item-icon"><XIcon :name="item.icon" :size="16" /></span>
              <span class="cmdk-item-text">
                <span class="cmdk-item-title">{{ item.title }}</span>
                <span v-if="item.hint" class="cmdk-item-hint">{{ item.hint }}</span>
              </span>
              <kbd v-if="item.kbd" class="cmdk-item-kbd">{{ item.kbd }}</kbd>
            </button>
          </template>
          <p v-if="!flatItems.length" class="cmdk-empty">
            没有匹配的页面或操作
          </p>
        </div>

        <div class="cmdk-foot">
          <span><kbd>↑</kbd><kbd>↓</kbd> 选择</span>
          <span><kbd>↵</kbd> 打开</span>
          <span><kbd>ESC</kbd> 关闭</span>
        </div>
      </div>
    </transition>
  </teleport>
</template>

<script setup>
import { ref, computed, watch, nextTick } from 'vue';
import { useRouter } from 'vue-router';
import XIcon from '@/components/ui/XIcon.vue';
import { adminHref } from '@/utils/adminPath';
import { useFocusTrap } from '@/composables/useFocusTrap';
import { lockBodyScroll, unlockBodyScroll } from '@/utils/scrollLock';

const props = defineProps({
  open: { type: Boolean, default: false },
  /** 侧栏菜单（path/title/icon/group），由 Layout 传入，避免这里再维护一份 */
  menus: { type: Array, default: () => [] },
});
const emit = defineEmits(['update:open', 'new-article', 'new-note']);

const router = useRouter();
const panelRef = ref(null);
const inputRef = ref(null);
const query = ref('');
const activeIndex = ref(0);

/**
 * 动作项与页面项分开建：动作是「动词」（写文章、传图片），页面是「名词」。
 * 搜索时动词优先 —— 用户按 ⌘K 想「做点什么」的概率远高于「去某页看看」。
 */
const ACTIONS = [
  { id: 'act-new-article', title: '写文章', hint: '打开空白编辑器', icon: 'SquarePen', kbd: 'N', run: () => emit('new-article') },
  { id: 'act-new-note', title: '写手记', hint: '个人主页短记', icon: 'Feather', run: () => emit('new-note') },
  { id: 'act-upload-image', title: '上传图片', hint: '进入图片管理', icon: 'Upload', run: () => router.push(adminHref('images')) },
  { id: 'act-review-comments', title: '审待审评论', hint: '只看 pending', icon: 'MessagesSquare', run: () => router.push({ path: adminHref('comments'), query: { status: 'pending' } }) },
  { id: 'act-review-messages', title: '审待审留言', hint: '只看 pending', icon: 'MailOpen', run: () => router.push({ path: adminHref('messages'), query: { status: 'pending' } }) },
  { id: 'act-review-links', title: '审待审友链', hint: '只看 pending', icon: 'Link2', run: () => router.push({ path: adminHref('links'), query: { status: 'pending' } }) },
];

/** 简单包含匹配：中文没有词边界，拼音首字母要额外数据，这里不假装支持 */
function match(text, q) {
  if (!q) return true;
  return String(text || '').toLowerCase().includes(q);
}

const pageItems = computed(() => props.menus.map((m) => ({
  id: `page-${m.path}`,
  title: m.title,
  hint: m.group || '后台',
  icon: m.icon,
  kbd: '',
  to: m.path,
})));

const groups = computed(() => {
  const q = query.value.trim().toLowerCase();
  const acts = ACTIONS.filter((a) => match(a.title, q) || match(a.hint, q));
  const pages = pageItems.value.filter((p) => match(p.title, q) || match(p.hint, q));
  // flatIndex 供键盘上下移动使用：分组渲染后仍是一条线性序列
  let i = 0;
  const withIndex = (list) => list.map((it) => ({ ...it, flatIndex: i++ }));
  return [
    { label: '快捷操作', items: withIndex(acts) },
    { label: '前往页面', items: withIndex(pages) },
  ];
});

const flatItems = computed(() => groups.value.flatMap((g) => g.items));
const activeId = computed(() => flatItems.value[activeIndex.value]?.id || '');

// 查询变化时把高亮复位到第一条：否则「搜到 1 条但高亮还停在第 5 条」会回车落空
watch(query, () => { activeIndex.value = 0; });

function move(delta) {
  const n = flatItems.value.length;
  if (!n) return;
  activeIndex.value = (activeIndex.value + delta + n) % n;
  nextTick(() => {
    const el = document.getElementById(activeId.value);
    el?.scrollIntoView({ block: 'nearest' });
  });
}

function run(item) {
  if (!item) return;
  close();
  if (item.run) item.run();
  else if (item.to) router.push(adminHref(item.to));
}

function runActive() {
  run(flatItems.value[activeIndex.value]);
}

function close() {
  emit('update:open', false);
}

// 焦点陷阱：打开移入输入框、Tab 循环、Esc 关闭、关闭还焦
useFocusTrap(panelRef, () => props.open, {
  onClose: close,
  initialFocus: '.cmdk-input',
});

watch(() => props.open, (v) => {
  if (v) {
    query.value = '';
    activeIndex.value = 0;
    lockBodyScroll();
    nextTick(() => inputRef.value?.focus());
  } else {
    unlockBodyScroll();
  }
});
</script>

<style scoped>
.cmdk-scrim {
  position: fixed;
  inset: 0;
  background: var(--lg-scrim);
  backdrop-filter: var(--lg-scrim-blur);
  -webkit-backdrop-filter: var(--lg-scrim-blur);
  z-index: var(--z-scrim);
}

.cmdk {
  position: fixed;
  top: 12vh;
  left: 50%;
  transform: translateX(-50%);
  width: min(560px, calc(100vw - 24px));
  max-height: min(70vh, 560px);
  display: flex;
  flex-direction: column;
  background: var(--lg-sheen), var(--lg-surface);
  border: 1px solid var(--lg-edge);
  border-radius: var(--lg-radius);
  box-shadow: var(--lg-inner), var(--lg-shadow);
  backdrop-filter: var(--lg-blur);
  -webkit-backdrop-filter: var(--lg-blur);
  z-index: calc(var(--z-modal-2) + 10);
  overflow: hidden;
}

.cmdk-search {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 14px 16px;
  border-bottom: 1px solid color-mix(in srgb, var(--text) 9%, transparent);
}

.cmdk-search-icon {
  color: var(--text-3);
  flex-shrink: 0;
}

.cmdk-input {
  flex: 1;
  min-width: 0;
  border: 0;
  outline: 0;
  background: transparent;
  color: var(--text);
  font-size: 1rem;
}

.cmdk-esc,
.cmdk-foot kbd,
.cmdk-item-kbd {
  font-family: var(--font-sans);
  font-size: 0.7rem;
  color: var(--text-3);
  background: color-mix(in srgb, var(--text) 7%, transparent);
  border: 1px solid color-mix(in srgb, var(--text) 10%, transparent);
  border-bottom-width: 2px;
  border-radius: 5px;
  padding: 2px 6px;
}

.cmdk-list {
  flex: 1;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 6px;
}

.cmdk-group {
  padding: 8px 10px 4px;
  font-size: 0.72rem;
  font-weight: 700;
  letter-spacing: 0.08em;
  color: var(--text-3);
}

.cmdk-item {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 10px;
  border-radius: 8px;
  text-align: left;
  color: var(--text);
  min-height: 44px;
}

.cmdk-item.active {
  background: var(--accent-soft);
  color: var(--accent-text);
}

.cmdk-item-icon {
  display: inline-flex;
  color: var(--text-3);
}

.cmdk-item.active .cmdk-item-icon {
  color: var(--accent-text);
}

.cmdk-item-text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}

.cmdk-item-title {
  font-size: 0.9rem;
}

.cmdk-item-hint {
  font-size: 0.74rem;
  color: var(--text-3);
}

.cmdk-empty {
  padding: 26px 12px;
  text-align: center;
  color: var(--text-3);
  font-size: 0.88rem;
}

.cmdk-foot {
  display: flex;
  gap: 16px;
  padding: 9px 16px;
  border-top: 1px solid color-mix(in srgb, var(--text) 9%, transparent);
  font-size: 0.74rem;
  color: var(--text-3);
}

.cmdk-foot kbd {
  margin-right: 3px;
}

.cmdk-fade-enter-active,
.cmdk-fade-leave-active {
  transition: opacity var(--dur-fast) var(--ease);
}

.cmdk-fade-enter-from,
.cmdk-fade-leave-to {
  opacity: 0;
}

.cmdk-pop-enter-active,
.cmdk-pop-leave-active {
  transition: opacity var(--dur-base) var(--ease-out), transform var(--dur-base) var(--ease-out);
}

.cmdk-pop-enter-from,
.cmdk-pop-leave-to {
  opacity: 0;
  transform: translate(-50%, -6px);
}

@media (prefers-reduced-motion: reduce) {
  .cmdk-fade-enter-active,
  .cmdk-fade-leave-active,
  .cmdk-pop-enter-active,
  .cmdk-pop-leave-active {
    transition: none;
  }
}

@media (max-width: 820px) {
  .cmdk {
    top: 8vh;
    max-height: 76vh;
  }
}
</style>
