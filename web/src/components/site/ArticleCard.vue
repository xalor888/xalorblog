<template>
  <router-link :to="`/article/${article.slug}`" class="article-card" :class="[variant, { 'no-cover': !article.cover }]">
    <div v-if="article.cover" class="cover">
      <img
        :src="article.cover"
        :alt="article.title"
        width="800"
        height="450"
        loading="lazy"
        decoding="async"
        class="cover-img"
        @load="$event.target.classList.add('loaded')"
        @error="$event.target.classList.add('failed')"
      />
      <div class="cover-shimmer"></div>
      <div class="cover-err" aria-hidden="true">
        <XIcon name="ImageOff" :size="22" />
      </div>
    </div>

    <div class="body">
      <div class="meta-row">
        <span v-if="article.category_name" class="cat" :style="{ '--cat': article.category_color || 'var(--accent)' }">
          {{ article.category_name }}
        </span>
        <span v-else class="cat muted">未分类</span>
        <span class="meta-right">
          <span v-if="reading" class="read" title="按摘要估算的阅读时长">
            <XIcon name="Clock3" :size="12" /> ≈ {{ reading }} 分钟
          </span>
          <span class="date">{{ formatDate(article.published_at) }}</span>
        </span>
      </div>

      <!-- 标题层级由调用方决定。
           同一个卡片在首页是「h1 之后的第一个内容块」，必须是 h2；
           在列表页它上面已经有 h2 分区标题，用 h3 才对。
           写死 h3 会让首页出现 1→3 的跳级（实测如此），
           读屏用户按标题导航时会以为漏了一整节。 -->
      <component :is="`h${headingLevel}`" class="title">{{ article.title }}</component>
      <p class="summary">{{ article.summary }}</p>

      <div class="tags" v-if="article.tags && article.tags.length">
        <span v-for="t in article.tags.slice(0, 3)" :key="t.id" class="tag"># {{ t.name }}</span>
      </div>

      <div class="foot">
        <span class="read-more">阅读全文 <XIcon name="ArrowRight" :size="14" /></span>
        <div class="stats">
          <span class="stat" title="阅读"><XIcon name="Eye" :size="14" /> {{ article.views }}</span>
          <span class="stat" title="评论"><XIcon name="MessageSquare" :size="14" /> {{ article.comment_count }}</span>
          <span class="stat" title="点赞"><XIcon name="Heart" :size="14" /> {{ article.likes }}</span>
        </div>
      </div>
    </div>

    <!-- 置顶角标 -->
    <span v-if="article.is_top" class="pin">
      <XIcon name="Pin" :size="13" />
    </span>

    <!-- 热门徽章 -->
    <span v-if="article.views >= 500" class="hot-badge">
      <XIcon name="Flame" :size="11" /> 热门
    </span>
  </router-link>
</template>

<script setup>
import XIcon from '@/components/ui/XIcon.vue';
import { formatDate } from '@/utils/format';

defineProps({
  article: { type: Object, required: true },
  variant: { type: String, default: 'card' },
  // 列表接口不返回正文时由调用方按摘要估算；传 0 表示不展示。
  reading: { type: Number, default: 0 },
  // 标题层级由调用方按所在页面的大纲决定（默认 h3）。
  // 写死 h3 会让首页出现 h1→h3 的跳级 —— 实测首页确实是 1→3。
  headingLevel: { type: [Number, String], default: 3 },
});
</script>

<style scoped>
.article-card {
  display: flex;
  flex-direction: column;
  background: var(--ed-card);
  border: 1px solid var(--ed-border);
  border-radius: var(--ed-radius);
  overflow: hidden;
  box-shadow: var(--ed-bevel);
  transition: transform var(--dur) var(--ease), box-shadow var(--dur) var(--ease),
    border-color var(--dur) var(--ease), background var(--dur) var(--ease);
  position: relative;
}

.article-card:hover {
  transform: translateY(-2px);
  box-shadow: var(--ed-shadow-hover);
  border-color: var(--ed-border-strong);
}

.article-card.feed {
  display: grid;
  grid-template-columns: minmax(0, 0.72fr) minmax(0, 1.28fr);
  gap: 24px;
  align-items: stretch;
  padding: 26px 8px;
  border: 0;
  border-radius: 12px;
  background: transparent;
  box-shadow: none;
  overflow: visible;
}

.article-card.feed:hover {
  transform: none;
  box-shadow: none;
  border-color: transparent;
  background: var(--ed-wash);
}

/* 没有封面时只留正文列：否则 body 会落在 0.84fr 的第一列，
   右侧留下一条没有内容的空列（实测首页唯一一篇无封面文章就是这种形状）。 */
.article-card.feed.no-cover {
  grid-template-columns: minmax(0, 1fr);
  padding: 26px 12px;
}

.article-card.no-cover .body {
  padding-top: 0;
}

.article-card.no-cover .meta-row {
  padding-right: 34px;
}

.article-card.feed .cover {
  height: 100%;
  min-height: 196px;
  padding-bottom: 0;
  border-radius: 12px;
  border: 1px solid var(--ed-border);
}

.article-card.feed .cover::after {
  content: '';
  position: absolute;
  inset: auto 0 0 0;
  height: 36%;
  background: linear-gradient(to bottom, transparent, color-mix(in srgb, var(--black) 16%, transparent));
  z-index: 2;
  pointer-events: none;
}

.article-card.feed .body {
  padding: 2px 6px 2px 2px;
  gap: 6px;
}

.article-card.feed .title {
  font-size: clamp(1.35rem, 2.2vw, 1.68rem);
  letter-spacing: -0.025em;
  line-height: 1.32;
}

.article-card.feed .summary {
  -webkit-line-clamp: 3;
  font-size: 0.94rem;
  max-width: 60ch;
}

.article-card.feed .foot {
  padding-top: 12px;
  border-top: 1px solid var(--ed-rule);
}

/* 封面图片 */
.cover {
  height: 188px;
  overflow: hidden;
  flex-shrink: 0;
  position: relative;
  background: var(--bg-soft);
}

.article-card.feed .cover {
  height: auto;
}

.article-card.feed .cover-img,
.article-card.feed .cover-shimmer,
.article-card.feed .cover-err {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}

/* 加载占位微光 */
.cover-shimmer {
  position: absolute;
  inset: 0;
  background: linear-gradient(90deg, transparent, var(--bg), transparent);
  background-size: 200% 100%;
  animation: coverShimmer 1.5s ease-in-out infinite;
  pointer-events: none;
}

@keyframes coverShimmer {
  0% { background-position: 200% 0; }
  100% { background-position: -200% 0; }
}

.cover-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  opacity: 0;
  filter: blur(12px);
  transform: scale(1.04);
  transition: opacity var(--dur-slow) var(--ease-out), filter var(--dur-slow) var(--ease-out), transform var(--dur-slow) var(--ease-out);
  position: relative;
  z-index: 1;
}

/* 加载完成：去模糊、清晰显现 */
.cover-img.loaded {
  opacity: 1;
  filter: blur(0);
  transform: scale(1);
}

/* 加载完成后隐藏微光 */
.cover-img.loaded + .cover-shimmer,
.cover:has(.cover-img.loaded) .cover-shimmer {
  opacity: 0;
  transition: opacity var(--dur-slow);
}

/* 图片加载失败：隐藏破损图，显示占位 */
.cover-err {
  position: absolute;
  inset: 0;
  display: none;
  align-items: center;
  justify-content: center;
  color: var(--text-3);
  background: var(--bg-soft);
  z-index: 0;
}

.cover:has(.cover-img.failed) .cover-err {
  display: flex;
}

.cover:has(.cover-img.failed) .cover-img {
  display: none;
}

.article-card:hover .cover-img.loaded {
  transform: scale(1.05);
}

/* 内容 */
.body {
  padding: 22px 24px 20px;
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
}

.meta-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 10px;
}

.meta-right {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px;
}

.cat {
  font-size: 0.68rem;
  font-weight: 650;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--cat);
  padding: 3px 9px;
  border-radius: 999px;
  border: 1px solid var(--ed-border);
  background: var(--ed-soft);
}

.cat.muted {
  color: var(--text-3);
  background: var(--ed-soft);
  border-color: var(--ed-border);
  padding: 3px 9px;
  text-transform: none;
  letter-spacing: 0;
  font-weight: 500;
}

.read {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-family: var(--font-mono);
  font-size: 0.68rem;
  letter-spacing: 0.02em;
  color: var(--text-3);
  white-space: nowrap;
}

.date {
  font-family: var(--font-mono);
  font-size: 0.7rem;
  letter-spacing: 0.02em;
  color: var(--text-3);
  font-variant-numeric: tabular-nums;
}

.title {
  font-family: var(--font-serif);
  font-size: 1.2rem;
  font-weight: 700;
  line-height: 1.38;
  letter-spacing: -0.02em;
  margin-bottom: 8px;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  overflow-wrap: anywhere;
  text-wrap: balance;
  transition: color var(--dur) var(--ease);
}

.article-card:hover .title {
  color: var(--accent-text);
}

.summary {
  color: var(--text-2);
  font-size: 0.88rem;
  line-height: 1.72;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  flex: 1;
  overflow-wrap: anywhere;
}

.tags {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin: 12px 0 14px;
  min-height: 18px;
}

.tag {
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--ed-soft);
  font-size: 0.72rem;
  color: var(--text-3);
  transition: color var(--dur) var(--ease);
}

.article-card:hover .tag {
  color: var(--text-2);
}

/* 底部 */
.foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding-top: 14px;
  border-top: 1px solid var(--ed-border);
}

.read-more {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 0.8rem;
  font-weight: 600;
  color: var(--accent-text);
  opacity: 0.9;
}

.read-more :deep(svg) {
  transition: transform var(--dur) var(--ease);
}

.article-card:hover .read-more :deep(svg) {
  transform: translateX(3px);
}

.stats {
  display: flex;
  gap: 12px;
}

.stat {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-family: var(--font-mono);
  font-size: 0.7rem;
  color: var(--text-3);
  font-variant-numeric: tabular-nums;
}

/* 图片封面底部渐变，增强纵深 */
.cover::after {
  content: '';
  position: absolute;
  inset: 0;
  background: linear-gradient(180deg, transparent 58%, rgba(20, 18, 14, 0.18));
  pointer-events: none;
  z-index: 1;
}

/* 热门徽章 */
.hot-badge {
  position: absolute;
  top: 10px;
  left: 10px;
  z-index: 3;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 10px;
  border-radius: 999px;
  background: linear-gradient(135deg, var(--hot-from), var(--hot-to));
  color: var(--white);
  font-size: 0.7rem;
  font-weight: 700;
  letter-spacing: 0.02em;
  box-shadow: 0 3px 10px rgba(255, 77, 77, 0.35);
}

/* 置顶角标 */
.pin {
  position: absolute;
  top: 10px;
  right: 10px;
  width: 30px;
  height: 30px;
  border-radius: 999px;
  background: rgba(29, 27, 22, 0.72);
  color: var(--white);
  display: flex;
  align-items: center;
  justify-content: center;
  backdrop-filter: blur(4px);
}

.article-card.no-cover .pin {
  top: 20px;
  right: 18px;
  width: 24px;
  height: 24px;
  background: var(--accent-soft);
  color: var(--accent-text);
  backdrop-filter: none;
}

.article-card.feed.no-cover .pin {
  top: 25px;
  right: 10px;
}

@media (max-width: 760px) {
  .article-card.feed {
    grid-template-columns: minmax(0, 1fr);
    gap: 16px;
    padding: 20px 4px;
  }
  .article-card.feed .cover {
    height: auto;
    min-height: 0;
    aspect-ratio: 16 / 9;
  }
  .article-card.feed .body {
    padding: 0;
  }
  .article-card.feed .title {
    font-size: 1.26rem;
  }
}
</style>
