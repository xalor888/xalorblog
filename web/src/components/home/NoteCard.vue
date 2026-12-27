<template>
  <article class="note-card" :class="{ pinned: note.is_pinned, flat }">
    <header class="nc-head">
      <img class="nc-avatar" :src="avatar" alt="" width="26" height="26" loading="lazy" decoding="async" />
      <div class="nc-who">
        <span class="nc-name">{{ authorName }}</span>
        <span class="nc-meta">
          <time :datetime="note.published_at">{{ timeAgo(note.published_at) }}</time>
          <span v-if="note.location" class="nc-loc"><XIcon name="Globe" :size="11" />{{ note.location }}</span>
        </span>
      </div>
      <span v-if="note.is_pinned" class="nc-pin" title="置顶"><XIcon name="Pin" :size="13" /></span>
      <!-- 心情标签补一个可读名称。
           实测：读屏读到的是一个孤零零的「开心」——
           既不知道这是心情，也不知道它跟手记内容是什么关系。
           用 aria-label 说出来，视觉上仍是原来那个小标签。 -->
      <span v-if="note.mood" class="nc-mood" :title="note.mood" :aria-label="`心情：${note.mood}`">{{ note.mood }}</span>
    </header>

    <router-link :to="`/notes/${note.id}`" class="nc-body">
      <p class="nc-excerpt">{{ note.excerpt }}<span v-if="truncated" class="nc-more">…… 展开</span></p>
      <!-- 列表里只出首图缩略图 + 余数角标：九宫格与灯箱留给详情页。
           之前这里是大图（max-height 220），一张带图手记就顶半屏，
           两列布局下还会和短卡片拉出大片空档。缩略图让每张卡高度接近，
           时间线可以横向排两列而不出现「洞」。 -->
      <div v-if="note.cover" class="nc-cover">
        <!-- 列表只要 40px：优先 160px WebP 缩略图（几 KB），没有则回退原图。
             原图可能 840KB，六条手记首屏就是 5MB —— 这是主页卡顿的主因。 -->
        <img
          :src="note.cover_thumb || note.cover"
          alt=""
          width="160"
          height="160"
          loading="lazy"
          decoding="async"
          @error="onCoverError"
        />
        <span v-if="note.image_count > 1" class="nc-count">+{{ note.image_count - 1 }}</span>
      </div>
    </router-link>

    <footer class="nc-foot">
      <router-link :to="`/notes/${note.id}`" class="nc-action">查看全文 <XIcon name="ArrowRight" :size="13" /></router-link>
      <button
        class="nc-action like"
        :class="{ liked: flash }"
        :disabled="liking"
        aria-label="点赞这条手记"
        @click="onLike"
      >
        <XIcon name="Heart" :size="14" />{{ note.likes || 0 }}
      </button>
    </footer>
  </article>
</template>

<script setup>
import { computed, onBeforeUnmount, ref } from 'vue';
import XIcon from '@/components/ui/XIcon.vue';
import { timeAgo } from '@/utils/format';

const props = defineProps({
  note: { type: Object, required: true },
  avatar: { type: String, default: '' },
  authorName: { type: String, default: 'Xalor' },
  /**
   * 点赞动作（异步函数，由父组件注入）。
   * 用函数 prop 而不是 emit：emit 没有返回值，`await emit(...)` 会立刻 resolve，
   * 接口失败也会被当成成功（计数不更新却显示高亮）。
   * 这里 await 真正的请求，失败就不给成功反馈，用户可以直接重试。
   */
  likeAction: { type: Function, default: null },
  /**
   * 无框模式：只有一条手记时，外面已经是一整块 `.block`，
   * 卡片再套一层边框与底色就成了「框套框」，中间还空出一大片。
   * 此时卡片只留内容排版，视觉上直接属于区块本身。
   */
  flat: { type: Boolean, default: false },
});

const liking = ref(false);
/** 点成功后的短暂高亮：只是反馈，不是「已赞」锁。手记点赞可以无限点。 */
const flash = ref(false);
let flashTimer = null;

const truncated = computed(() => String(props.note.excerpt || '').length >= 200);

/** 缩略图缺失时回退原图（只回退一次，避免原图也坏时无限触发） */
function onCoverError(e) {
  const img = e && e.target;
  if (!img || img.dataset.fallback === '1') return;
  img.dataset.fallback = '1';
  img.src = props.note.cover;
}

async function onLike() {
  // 只防同一次请求的在途连点（否则一次双击会发两个请求）。
  // 不再有 liked 锁：同一个人可以反复点赞，计数照常累加。
  if (liking.value || !props.likeAction) return;
  liking.value = true;
  try {
    await props.likeAction(props.note);
    flash.value = true;
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => { flash.value = false; }, 320);
  } catch (e) {
    /* 失败原因由 api 拦截器统一提示 */
  } finally {
    liking.value = false;
  }
}

onBeforeUnmount(() => clearTimeout(flashTimer));
</script>

<style scoped>
.note-card {
  display: flex;
  flex-direction: column;
  border: 0;
  border-radius: var(--ed-radius-sm);
  padding: 14px 16px 12px;
  background: transparent;
  box-shadow: none;
  transition: background var(--dur) var(--ease), transform var(--dur) var(--ease);
}
.note-card:hover {
  background: var(--ed-wash);
  transform: translateY(-1px);
}
.note-card.pinned {
  background: color-mix(in srgb, var(--accent) 4.5%, transparent);
  border-left: 2px solid var(--accent);
  border-radius: 0 12px 12px 0;
}
/* 单条：区块已经提供了容器，卡片不再自己画框 */
.note-card.flat {
  border-color: transparent;
  background: transparent;
  box-shadow: none;
  padding-inline: 0;
}
.note-card.flat:hover {
  transform: none;
  box-shadow: none;
}
/* 单条手记在宽屏改成**一行式**：作者 | 摘要 | 封面 | 操作。
   只有一条时竖排卡片会在 1000px 宽的区块里留下一大片空白，
   横向铺开既填满宽度，又把整块高度压到一行。 */
@media (min-width: 740px) {
  .note-card.flat {
    display: grid;
    grid-template-columns: minmax(0, auto) minmax(0, 1fr) auto;
    align-items: center;
    column-gap: 14px;
    row-gap: 0;
    padding-block: 2px;
  }
  .note-card.flat .nc-head { flex-wrap: nowrap; }
  .note-card.flat .nc-body { margin-top: 0; min-width: 0; }
  /* 单行：超出用省略号收尾，而不是硬切在半句话上 */
  .note-card.flat .nc-excerpt {
    flex: 1 1 auto;
    -webkit-line-clamp: 1;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .note-card.flat .nc-cover { width: 36px; height: 36px; }
  .note-card.flat .nc-foot { margin-top: 0; flex-shrink: 0; }
  /* 心情/置顶跟在时间后面，不再被 margin-left:auto 甩到区块最右 */
  .note-card.flat .nc-pin,
  .note-card.flat .nc-mood { margin-left: 4px; }
  .note-card.flat .nc-action.like { margin-left: 0; }
  .note-card.flat .nc-foot { gap: 8px; }
}

.nc-head {
  display: flex;
  align-items: center;
  gap: 7px;
}
.nc-avatar {
  width: 24px;
  height: 24px;
  border-radius: 50%;
  object-fit: cover;
  border: 1px solid var(--ed-border);
  flex-shrink: 0;
}
.nc-who {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.nc-name {
  font-size: 12.5px;
  font-weight: 620;
  color: var(--text);
  /* 卡片头部显示的是「站名」——后台可填的自由文本。
     不截断的话，一个 40 字不带空格的站名在 390px 屏上会把整页顶出 200px 横向滚动 */
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.nc-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--text-3);
}
.nc-loc {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  min-width: 0;
  overflow-wrap: anywhere;
}
.nc-mood {
  margin-left: auto;
  max-width: 132px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11px;
  padding: 2px 9px;
  border-radius: 999px;
  border: 1px solid var(--ed-border);
  background: var(--ed-soft);
  color: var(--text-2);
  flex-shrink: 0;
}
.nc-pin {
  color: var(--accent-text);
  display: inline-flex;
  margin-left: auto;
}
.nc-pin + .nc-mood { margin-left: 0; }

.nc-body {
  display: flex;
  /* 缩略图与摘要首行对齐：短摘要不该被垂直居中到缩略图中线，
     同一行里的卡片正文起始线才会一致。 */
  align-items: flex-start;
  gap: 14px;
  text-decoration: none;
  color: inherit;
  margin-top: 10px;
}
.nc-excerpt {
  margin: 0;
  flex: 1;
  min-width: 0;
  font-size: 0.92rem;
  line-height: 1.72;
  color: var(--text);
  white-space: pre-wrap;
  word-break: break-word;
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.nc-more {
  color: var(--accent-text);
  font-size: 13px;
}
.nc-cover {
  position: relative;
  width: 56px;
  height: 56px;
  flex-shrink: 0;
  border-radius: 10px;
  overflow: hidden;
  border: 1px solid var(--ed-border);
}
.nc-cover img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
.nc-count {
  position: absolute;
  right: 4px;
  bottom: 4px;
  padding: 1px 5px;
  border-radius: 999px;
  background: rgba(0, 0, 0, 0.55);
  color: var(--white);
  font-size: 10.5px;
  line-height: 1.4;
}

.nc-foot {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-top: 8px;
  padding-top: 1px;
}
.nc-action {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 24px;
  padding: 3px 8px;
  border: none;
  border-radius: 999px;
  background: transparent;
  color: var(--text-3);
  font-family: var(--font-mono);
  font-size: 11.5px;
  text-decoration: none;
  cursor: pointer;
  transition: color var(--dur) var(--ease), background var(--dur) var(--ease);
}
.nc-action:hover {
  color: var(--accent-text);
  background: var(--accent-soft);
}
.nc-action.like { margin-left: auto; font-variant-numeric: tabular-nums; }
.nc-action.like.liked { color: var(--accent-text); }
.nc-action:disabled { cursor: default; opacity: 0.8; }

/* 多列网格按行等高：摘要区吃掉剩余高度、操作条贴底。
   单列（手机）时仍按内容自适应，否则一行摘要会被拉出几十像素空白。 */
@media (min-width: 720px) {
  .nc-body { flex: 1; }
  .nc-foot { margin-top: auto; }
}

@media (max-width: 640px) {
  .note-card { padding: 12px 10px 10px; }
  .nc-excerpt { font-size: 0.9rem; line-height: 1.68; }
  .nc-cover { width: 52px; height: 52px; }
  .nc-mood { max-width: 108px; }
  .nc-head { gap: 8px; }
  .nc-foot { margin-top: 6px; }
}
</style>
