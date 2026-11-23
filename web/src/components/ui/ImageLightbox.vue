<template>
  <!-- 正文图片灯箱：点击放大查看，支持滚轮/双击/按钮缩放 -->
  <teleport to="body">
    <transition name="lightbox">
      <!-- role=dialog + aria-modal：灯箱打开时背景内容对读屏不可达。
           配合 useFocusTrap（document 级，见 <script>）把键盘焦点也锁在图内 ——
           只写 aria-modal 而不管焦点，是「宣称模态却做不到」，比不写更误导。 -->
      <div
        v-if="visible"
        ref="panelRef"
        class="lightbox"
        role="dialog"
        aria-modal="true"
        :aria-label="alt ? `查看大图：${alt}` : '查看大图'"
        @click.self="close"
      >
        <button class="lb-close" @click="close" aria-label="关闭">
          <XIcon name="X" :size="20" />
        </button>

        <div
          ref="stageRef"
          class="lb-stage"
          :class="{ panning: dragging }"
          @wheel.prevent="onWheel"
          @dblclick="toggleZoom"
          @mousedown="onDragStart"
          @mousemove="onDragMove"
          @mouseup="onDragEnd"
          @mouseleave="onDragEnd"
          @touchstart="onTouchStart"
          @touchmove.prevent="onTouchMove"
          @touchend="onDragEnd"
        >
          <img
            :src="src"
            :alt="alt"
            :width="naturalW || undefined"
            :height="naturalH || undefined"
            loading="lazy"
            decoding="async"
            @load="onImgLoad"
            class="lb-img"
            :style="imgStyle"
            :class="{ zoomed: zoom > 1 }"
            draggable="false"
          />
        </div>

        <div v-if="zoom > 1" class="lb-nav" @click.self="close">
          <button class="lb-ctrl" @click="zoomBy(-0.5)" title="缩小" aria-label="缩小"><XIcon name="ZoomOut" :size="18" /></button>
          <button class="lb-ctrl" @click="zoomBy(0.5)" title="放大" aria-label="放大"><XIcon name="ZoomIn" :size="18" /></button>
          <button class="lb-ctrl" @click="resetZoom" title="复位 100%" aria-label="复位缩放"><span class="lb-pct">{{ Math.round(zoom * 100) }}%</span></button>
        </div>

        <p v-if="alt" class="lb-caption">{{ alt }}</p>
        <div class="lb-hint">{{ zoom > 1 ? '拖拽平移 · 滚轮缩放 · 双击切换 · 点击空白处或按 ESC 关闭' : '滚轮缩放 · 双击切换 · 点击空白处或按 ESC 关闭' }}</div>
      </div>
    </transition>
  </teleport>
</template>

<script setup>
import { ref, computed, onMounted, onUnmounted } from 'vue';
import XIcon from '@/components/ui/XIcon.vue';
import { lockBodyScroll, unlockBodyScroll } from '@/utils/scrollLock';
import { useFocusTrap } from '@/composables/useFocusTrap';

const visible = ref(false);
const src = ref('');
const alt = ref('');
const zoom = ref(1);
const dragging = ref(false);
/** 图片自然尺寸：灯箱是覆盖层，拿到真实比例才能避免缩放时挤压变形 */
const naturalW = ref(0);
const naturalH = ref(0);
const stageRef = ref(null);
/** 灯箱根元素（焦点陷阱的作用域边界） */
const panelRef = ref(null);
let dragStart = null;

const imgStyle = computed(() => ({
  transform: zoom.value > 1 ? `scale(${zoom.value})` : 'none',
}));

function onImgLoad(e) {
  naturalW.value = e.target?.naturalWidth || 0;
  naturalH.value = e.target?.naturalHeight || 0;
}

// 记住「是谁打开的灯箱」，关闭后把焦点还回去 —— 否则焦点落在 body，
// 键盘用户会从页面顶部重新 Tab 一遍。
//
// 「打开前的 activeElement」由 useFocusTrap 记录；灯箱的差别在于触发元素是
// 一张 <img>，而 <img> 默认不可聚焦 —— 点图片时 activeElement 是 body，
// 所以必须把图片显式传进来（见下面的 returnFocusTo）。
let lastFocusedImg = null;

/**
 * @param {string} s 图片地址
 * @param {string} a 替代文本（读屏用）
 * @param {Element} [opener] 触发灯箱的元素。<img> 本身不可聚焦，关闭时
 *   要把焦点还给它 —— 所以要显式传进来，不能依赖 document.activeElement。
 */
function open(s, a, opener) {
  src.value = s;
  alt.value = a || '';
  zoom.value = 1;
  naturalW.value = 0;
  naturalH.value = 0;
  dragging.value = false;
  dragStart = null;
  // 打开它的那张 <img>：关闭时优先还焦到它，其次到它最近的可聚焦祖先。
  lastFocusedImg = opener || null;
  if (!visible.value) lockScroll();
  visible.value = true;
}

function close() {
  if (visible.value) unlockScroll();
  visible.value = false;
  dragging.value = false;
  dragStart = null;
  // 焦点还给「打开灯箱的那张图」由 useFocusTrap 的 returnFocusTo 完成 ——
  // 它必须在面板已经从 DOM 上消失之后才动焦点，所以不能写在这里（同步执行时
  // 灯箱还在文档里，focus 出去会被随后的摘除抹掉）。
}

/**
 * returnFocusTo 的实现：把「打开它的那张图」翻译成一个真正能接焦点的元素。
 *
 * <img> 默认不可聚焦，直接 focus(img) 是空操作。先找最近的交互祖先；
 * ⚠ 不能写 closest('[tabindex]') —— 布局层的 <main tabindex="-1"> 是
 * skip-link 的落地目标，一路向上会先匹配到它，焦点被送到离图很远的地方。
 * 都没有时才退化成图片本身（临时补 tabindex="-1" 让它可聚焦）。
 */
function focusReturnTarget() {
  const img = lastFocusedImg;
  lastFocusedImg = null; // 用完即弃：不持有可能已经被换掉/移除的节点
  if (!img || typeof img.closest !== 'function') return null;
  const holder = img.closest('a[href], button, [role="button"]') || img;
  if (holder === img && !img.hasAttribute('tabindex')) {
    img.setAttribute('tabindex', '-1');
  }
  return holder;
}

/**
 * 焦点管理（打开移入 / Tab 首尾循环 / Esc 关闭 / 关闭还焦）统一交给 useFocusTrap。
 * 本组件的差异：焦点落在关闭按钮上（读屏会念出「关闭」，键盘用户立刻知道
 * 自己在弹层里），还焦目标是那张图，preventScroll 避免页面为了露出图片跳一下。
 */
useFocusTrap(panelRef, visible, {
  onClose: () => close(),
  initialFocus: '.lb-close',
  returnFocusTo: () => focusReturnTarget(),
  preventScroll: true,
});

function lockScroll() {
  lockBodyScroll();
}

function unlockScroll() {
  unlockBodyScroll();
}

function zoomBy(delta) {
  zoom.value = Math.min(4, Math.max(1, +(zoom.value + delta).toFixed(2)));
  // 缩放后清空拖拽状态，避免位移残留
  dragging.value = false;
  dragStart = null;
}

function resetZoom() {
  zoom.value = 1;
  naturalW.value = 0;
  naturalH.value = 0;
  dragging.value = false;
  dragStart = null;
}

function toggleZoom() {
  zoom.value = zoom.value > 1 ? 1 : 2;
  dragging.value = false;
  dragStart = null;
}

function onWheel(e) {
  zoomBy(e.deltaY < 0 ? 0.25 : -0.25);
}

/** 放大状态下拖拽平移：通过滚动舞台查看图片溢出部分 */
function onDragStart(e) {
  if (zoom.value <= 1 || !stageRef.value) return;
  dragging.value = true;
  dragStart = { x: e.clientX, y: e.clientY, sl: stageRef.value.scrollLeft, st: stageRef.value.scrollTop };
}

function onDragMove(e) {
  if (!dragging.value || !dragStart || !stageRef.value) return;
  stageRef.value.scrollLeft = dragStart.sl - (e.clientX - dragStart.x);
  stageRef.value.scrollTop = dragStart.st - (e.clientY - dragStart.y);
}

function onDragEnd() {
  dragging.value = false;
  dragStart = null;
}

/** 触摸平移（移动端）+ 双指缩放（pinch） */
let pinchDist = 0;

function onTouchStart(e) {
  // 双指：记录初始间距进入捏合模式
  if (e.touches.length === 2) {
    dragging.value = false;
    dragStart = null;
    pinchDist = Math.hypot(
      e.touches[0].clientX - e.touches[1].clientX,
      e.touches[0].clientY - e.touches[1].clientY
    );
    return;
  }
  pinchDist = 0;
  const t = e.touches?.[0];
  if (!t) return;
  onDragStart({ clientX: t.clientX, clientY: t.clientY });
}

function onTouchMove(e) {
  // 双指捏合：按间距比例缩放（1x ~ 4x），并保持舞台滚动位置
  if (e.touches.length === 2 && pinchDist > 0) {
    const dist = Math.hypot(
      e.touches[0].clientX - e.touches[1].clientX,
      e.touches[0].clientY - e.touches[1].clientY
    );
    const ratio = dist / pinchDist;
    if (ratio > 0.05 && Math.abs(ratio - 1) > 0.02) {
      zoom.value = Math.min(4, Math.max(1, +(zoom.value * ratio).toFixed(2)));
    }
    pinchDist = dist;
    return;
  }
  const t = e.touches?.[0];
  if (!t) return;
  onDragMove({ clientX: t.clientX, clientY: t.clientY });
}

/**
 * 缩放快捷键。Esc 不在这里 —— 它属于模态约束，和 Tab 一起由 useFocusTrap
 * 在 document 级处理（关灯箱的键，不该由「顺便也听键盘」的缩放处理器负责）。
 */
function onKeydown(e) {
  if (!visible.value) return;
  if (e.key === '+' || e.key === '=') zoomBy(0.25);
  if (e.key === '-') zoomBy(-0.25);
  if (e.key === '0') resetZoom();
}

onMounted(() => {
  document.addEventListener('keydown', onKeydown);
});

onUnmounted(() => {
  document.removeEventListener('keydown', onKeydown);
  if (visible.value) unlockScroll();
});

defineExpose({ open });
</script>

<style scoped>
.lightbox {
  position: fixed;
  inset: 0;
  z-index: var(--z-viewer);
  background: rgba(10, 9, 7, 0.8);
  backdrop-filter: blur(18px) saturate(150%);
  -webkit-backdrop-filter: blur(18px) saturate(150%);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 40px;
}

.lb-close {
  position: absolute;
  top: 20px;
  right: 24px;
  width: 42px;
  height: 42px;
  border-radius: 50%;
  /* 暗场景下的玻璃：靠亮边与内高光立起来 */
  background: rgba(255, 255, 255, 0.14);
  color: var(--white);
  display: flex;
  align-items: center;
  justify-content: center;
  transition: all var(--dur-base) var(--ease);
  border: 1px solid rgba(255, 255, 255, 0.26);
  backdrop-filter: blur(20px) saturate(180%);
  -webkit-backdrop-filter: blur(20px) saturate(180%);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.34), 0 10px 28px rgba(0, 0, 0, 0.42);
  z-index: 2;
}

.lb-close:hover {
  background: rgba(255, 255, 255, 0.25);
  transform: rotate(90deg);
}

/* 缩放舞台：图片居中，允许溢出滚动/拖拽查看局部 */
.lb-stage {
  display: flex;
  align-items: center;
  justify-content: center;
  max-width: 92vw;
  max-height: 80vh;
  overflow: auto;
  cursor: zoom-in;
  border-radius: 12px;
  touch-action: pan-x pan-y;
}

.lb-stage.panning {
  cursor: grabbing;
  user-select: none;
}

/* 放大后：拖拽平移 */
.lb-stage:has(.lb-img.zoomed) {
  cursor: grab;
}

.lb-stage:has(.lb-img.zoomed):active {
  cursor: grabbing;
}

.lb-img {
  width: auto;
  height: auto;
  max-width: min(90vw, 1100px);
  max-height: 80vh;
  object-fit: contain;
  border-radius: 12px;
  box-shadow: 0 20px 60px rgba(0, 0, 0, 0.5);
  transition: transform var(--dur-fast) var(--ease-out);
  transform-origin: center center;
  user-select: none;
  -webkit-user-drag: none;
}

.lb-img.zoomed {
  max-width: none;
  max-height: none;
}

/* 缩放控制条 */
.lb-nav {
  position: absolute;
  bottom: 64px;
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  gap: 8px;
  background: rgba(255, 255, 255, 0.14);
  border: 1px solid rgba(255, 255, 255, 0.26);
  border-radius: 999px;
  padding: 6px;
  backdrop-filter: blur(20px) saturate(180%);
  -webkit-backdrop-filter: blur(20px) saturate(180%);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.34), 0 10px 28px rgba(0, 0, 0, 0.42);
}

.lb-ctrl {
  width: 36px;
  height: 36px;
  border-radius: 50%;
  color: rgba(255, 255, 255, 0.9);
  display: flex;
  align-items: center;
  justify-content: center;
  transition: background var(--dur-base) var(--ease);
}

.lb-ctrl:hover {
  background: rgba(255, 255, 255, 0.18);
}

.lb-pct {
  font-size: 0.78rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.lb-caption {
  margin-top: 16px;
  color: rgba(255, 255, 255, 0.85);
  font-size: 0.95rem;
  max-width: 80vw;
  text-align: center;
}

.lb-hint {
  position: absolute;
  bottom: 24px;
  color: rgba(255, 255, 255, 0.4);
  font-size: 0.8rem;
}

.lightbox-enter-active,
.lightbox-leave-active {
  transition: opacity var(--dur-base) var(--ease);
}

.lightbox-enter-from,
.lightbox-leave-to {
  opacity: 0;
}

.lightbox-enter-active .lb-img {
  animation: lbZoom var(--dur-slow) var(--ease-out);
}

@keyframes lbZoom {
  from { transform: scale(0.94); }
  to { transform: scale(1); }
}
</style>
