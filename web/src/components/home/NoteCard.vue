<template>
  <article class="note-card sg-liquid" :class="{ pinned: note.is_pinned }">
    <header class="nc-head">
      <img class="nc-avatar" :src="avatar" alt="" width="28" height="28" loading="lazy" decoding="async" />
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
      <span v-if="note.mood" class="nc-mood" :aria-label="`心情：${note.mood}`">{{ note.mood }}</span>
    </header>

    <router-link :to="`/notes/${note.id}`" class="nc-body">
      <p class="nc-excerpt">{{ note.excerpt }}<span v-if="truncated" class="nc-more">…… 展开</span></p>
      <!-- 列表里只出首图缩略图 + 余数角标：九宫格与灯箱留给详情页。
           之前这里是大图（max-height 220），一张带图手记就顶半屏，
           两列布局下还会和短卡片拉出大片空档。缩略图让每张卡高度接近，
           时间线可以横向排两列而不出现「洞」。 -->
      <div v-if="note.cover" class="nc-cover">
        <img :src="note.cover" alt="" width="800" height="450" loading="lazy" decoding="async" />
        <span v-if="note.image_count > 1" class="nc-count">+{{ note.image_count - 1 }}</span>
      </div>
    </router-link>

    <footer class="nc-foot">
      <router-link :to="`/notes/${note.id}`" class="nc-action">查看全文 <XIcon name="ArrowRight" :size="13" /></router-link>
      <button class="nc-action like" :class="{ liked: liked }" :disabled="liking" @click="onLike">
        <XIcon name="Heart" :size="14" />{{ note.likes || 0 }}
      </button>
    </footer>
  </article>
</template>

<script setup>
import { computed, ref } from 'vue';
import XIcon from '@/components/ui/XIcon.vue';
import { timeAgo } from '@/utils/format';

const props = defineProps({
  note: { type: Object, required: true },
  avatar: { type: String, default: '' },
  authorName: { type: String, default: 'Xalor' },
  /**
   * 点赞动作（异步函数，由父组件注入）。
   * 用函数 prop 而不是 emit：emit 没有返回值，`await emit(...)` 会立刻 resolve，
   * 接口失败（如 429 频繁点赞）也会把按钮标记成「已赞」且计数不更新。
   * 这里 await 真正的请求，失败就不置位，用户可以直接重试。
   */
  likeAction: { type: Function, default: null },
});

const liked = ref(false);
const liking = ref(false);

const truncated = computed(() => String(props.note.excerpt || '').length >= 200);

async function onLike() {
  if (liking.value || liked.value || !props.likeAction) return;
  liking.value = true;
  try {
    await props.likeAction(props.note);
    liked.value = true;
  } catch (e) {
    /* 失败原因由 api 拦截器统一提示（429 会给出「太频繁」） */
  } finally {
    liking.value = false;
  }
}
</script>

<style scoped>
.note-card {
  display: flex;
  flex-direction: column;
  border: 1px solid var(--glass-border);
  border-radius: var(--radius);
  padding: 11px 13px 7px;
  background: var(--card-trans);
  box-shadow: var(--shadow-1);
  transition: box-shadow var(--dur) var(--ease), border-color var(--dur) var(--ease), transform var(--dur) var(--ease);
}
.note-card:hover {
  box-shadow: var(--shadow-2);
  transform: translateY(-2px);
}
.note-card.pinned {
  border-color: color-mix(in srgb, var(--accent) 45%, var(--glass-border));
}

.nc-head {
  display: flex;
  align-items: center;
  gap: 8px;
}
.nc-avatar {
  width: 28px;
  height: 28px;
  border-radius: var(--radius-sm);
  object-fit: cover;
  border: 1px solid var(--border);
  flex-shrink: 0;
}
.nc-who {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.nc-name {
  font-size: 13px;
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
  max-width: 45%;
  overflow-wrap: anywhere;
  font-size: 11px;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--accent-soft);
  color: var(--accent-deep);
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
  align-items: center;
  gap: 10px;
  text-decoration: none;
  color: inherit;
  margin-top: 8px;
}
.nc-excerpt {
  margin: 0;
  flex: 1;
  min-width: 0;
  font-size: 13.5px;
  line-height: 1.6;
  color: var(--text);
  white-space: pre-wrap;
  word-break: break-word;
  /* 摘要最多 3 行：列表要能「扫一眼」，全文留给详情页。
     不截断的话，一条长手记会把同行的另一张卡衬出半屏空白。 */
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.nc-more {
  color: var(--accent-deep);
  font-size: 13px;
}
.nc-cover {
  position: relative;
  width: 48px;
  height: 48px;
  flex-shrink: 0;
  border-radius: var(--radius-sm);
  overflow: hidden;
  border: 1px solid var(--border);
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
  margin-top: 4px;
  padding-top: 2px;
}
.nc-action {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 28px;
  padding: 3px 7px;
  border: none;
  border-radius: 999px;
  background: transparent;
  color: var(--text-3);
  font-size: 12px;
  text-decoration: none;
  cursor: pointer;
  transition: color var(--dur) var(--ease), background var(--dur) var(--ease);
}
.nc-action:hover {
  color: var(--accent-deep);
  background: var(--accent-soft);
}
.nc-action.like { margin-left: auto; font-variant-numeric: tabular-nums; }
.nc-action.like.liked { color: var(--accent-text); }
.nc-action:disabled { cursor: default; opacity: 0.8; }

/* 两列网格按行等高：这时才让摘要区吃掉剩余高度、操作条贴底。
   单列时卡片按内容自适应，否则一行摘要的卡会被拉出几十像素空白。 */
@media (min-width: 960px) {
  .nc-body { flex: 1; }
  .nc-foot { margin-top: auto; }
}

@media (max-width: 640px) {
  .note-card { padding: 10px 12px 6px; }
  .nc-excerpt { font-size: 13.5px; line-height: 1.6; }
  .nc-cover { width: 46px; height: 46px; }
}
</style>
