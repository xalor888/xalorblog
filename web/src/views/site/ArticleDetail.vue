<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { Eye, Clock } from 'lucide-vue-next';
import { toast } from 'vue-sonner';
import { articleApi } from '@/api';
import { renderMarkdown, type TocItem } from '@/utils/markdown';
import { estimateReadingStats, formatShortDate, isCanceledError, setPageMeta } from '@/utils/format';
import { isBookmarked, recordHistory, toggleBookmark } from '@/utils/localStorageSets';
import { readingFontSize, readingWidth } from '@/utils/readingPrefs';
import ArticleToc from '@/components/article/ArticleToc.vue';
import ArticleToolbar from '@/components/article/ArticleToolbar.vue';
import ArticleNeighbors from '@/components/article/ArticleNeighbors.vue';
import ArticleRelated from '@/components/article/ArticleRelated.vue';
import CommentSection from '@/components/article/CommentSection.vue';
import ImageLightbox from '@/components/ui/ImageLightbox.vue';
import XSkeleton from '@/components/ui/XSkeleton.vue';
import XErrorState from '@/components/ui/XErrorState.vue';

const route = useRoute();
const article = ref<Record<string, unknown> | null>(null);
const html = ref('');
const toc = ref<TocItem[]>([]);
const activeHeading = ref('');
const neighbors = ref<{ prev: Record<string, unknown> | null; next: Record<string, unknown> | null }>({ prev: null, next: null });
const related = ref<Array<Record<string, unknown>>>([]);
const loading = ref(true);
const error = ref('');
const liking = ref(false);
const bookmarked = ref(false);
const lightboxOpen = ref(false);
const lightboxSrc = ref('');
const progress = ref(0);
let reqId = 0;

const readStats = computed(() => estimateReadingStats(String(article.value?.content || '')));
const proseClass = computed(() => [
  readingFontSize.value === 'sm' ? '!text-[0.95rem]' : readingFontSize.value === 'lg' ? '!text-[1.16rem]' : '',
]);
const containerClass = computed(() =>
  readingWidth.value === 'narrow' ? 'max-w-[62ch]' : readingWidth.value === 'wide' ? 'max-w-[82ch]' : 'max-w-[72ch]',
);

function onScroll() {
  const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
  progress.value = Math.max(0, Math.min(100, (window.scrollY / max) * 100));
  for (let i = toc.value.length - 1; i >= 0; i--) {
    const el = document.getElementById(toc.value[i].id);
    if (el && el.getBoundingClientRect().top <= 130) {
      activeHeading.value = toc.value[i].id;
      break;
    }
  }
}

function onProseClick(e: MouseEvent) {
  const img = (e.target as HTMLElement | null)?.closest('img');
  if (img) {
    lightboxSrc.value = img.currentSrc || img.src;
    lightboxOpen.value = true;
  }
}

async function load() {
  const slug = String(route.params.slug || '');
  if (!slug) return;
  const currentReq = ++reqId;
  loading.value = true;
  error.value = '';
  article.value = null;
  html.value = '';
  toc.value = [];
  neighbors.value = { prev: null, next: null };
  related.value = [];
  progress.value = 0;
  try {
    const data = await articleApi.detail(slug);
    if (currentReq !== reqId) return;
    article.value = data;
    setPageMeta(`${String(data.title || '')} · Xalor的小站`, String(data.summary || ''));
    const rendered = await renderMarkdown(String(data.content || ''));
    if (currentReq !== reqId) return;
    html.value = rendered.html;
    toc.value = rendered.toc;
    bookmarked.value = isBookmarked(slug);
    recordHistory({
      id: Number(data.id),
      slug,
      title: String(data.title || ''),
      cover: String(data.cover || ''),
      summary: String(data.summary || ''),
    });
    const id = Number(data.id);
    if (id) {
      const [nb, rel] = await Promise.all([
        articleApi.neighbors(id).catch(() => ({ prev: null, next: null })),
        articleApi.related(id).catch(() => []),
      ]);
      if (currentReq !== reqId) return;
      neighbors.value = nb;
      related.value = Array.isArray(rel) ? rel : [];
    }
    await nextTick();
    onScroll();
  } catch (e) {
    if (currentReq !== reqId || isCanceledError(e)) return;
    error.value = (e as Error).message || '文章加载失败';
  } finally {
    if (currentReq === reqId) loading.value = false;
  }
}

async function onLike() {
  if (!article.value || liking.value) return;
  liking.value = true;
  try {
    const res = await articleApi.like(Number(article.value.id));
    article.value.likes = res.likes;
    toast.success('已赞');
  } catch { /* handled */ } finally {
    liking.value = false;
  }
}

function onBookmark() {
  if (!article.value) return;
  bookmarked.value = toggleBookmark({
    id: Number(article.value.id),
    slug: String(article.value.slug),
    title: String(article.value.title),
    cover: String(article.value.cover || ''),
    summary: String(article.value.summary || ''),
  });
  toast.success(bookmarked.value ? '已加入收藏' : '已取消收藏');
}

async function onShare() {
  const slug = String(article.value?.slug || route.params.slug || '');
  // 复制服务端渲染的分享页地址：带完整 OG 标题/摘要/封面，社交平台抓取能出卡片；
  // 直接复制带 # 的 SPA 地址时，抓取器只能看到站点首页的通用 meta。
  const shareUrl = slug ? `${window.location.origin}/share/${encodeURIComponent(slug)}` : window.location.href;
  try {
    await navigator.clipboard.writeText(shareUrl);
    toast.success('分享链接已复制');
  } catch {
    toast.error('复制失败');
  }
}

onMounted(() => {
  void load();
  window.addEventListener('scroll', onScroll, { passive: true });
});
onBeforeUnmount(() => window.removeEventListener('scroll', onScroll));
watch(() => route.params.slug, load);
</script>

<template>
  <div>
    <!-- 阅读进度细线 -->
    <div
      class="fixed top-[var(--masthead-h)] left-0 z-[80] h-[2px] bg-[var(--seal)] transition-[width] duration-100"
      :style="{ width: `${progress}%` }"
      aria-hidden="true"
    />

    <div class="editorial-wide py-12 sm:py-16">
      <XSkeleton v-if="loading" :rows="6" height="64px" class="max-w-3xl mx-auto" />
      <XErrorState v-else-if="error" :message="error" class="max-w-2xl mx-auto" @retry="load" />
      <div v-else-if="article" class="grid lg:grid-cols-12 gap-10">
        <article class="lg:col-span-9 mx-auto w-full" :class="containerClass">
          <header class="pb-8 border-b border-[var(--rule)]">
            <h1 class="font-display text-[clamp(1.9rem,4vw,3rem)] font-normal leading-tight text-[var(--ink)]">
              {{ article.title }}
            </h1>
            <div class="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-data text-[var(--ink-muted)]">
              <time>{{ formatShortDate(article.published_at as string) }}</time>
              <span v-if="article.category_name">{{ article.category_name }}</span>
              <span class="inline-flex items-center gap-1"><Eye class="w-3.5 h-3.5" /> {{ Number(article.views || 0).toLocaleString('en-US') }}</span>
              <span class="inline-flex items-center gap-1"><Clock class="w-3.5 h-3.5" /> {{ readStats.minutes }} 分钟 · {{ readStats.words }} 字</span>
            </div>
            <img
              v-if="article.cover"
              :src="String(article.cover)"
              :alt="String(article.title)"
              class="mt-6 w-full max-h-[420px] object-cover rounded-[var(--r-lg)] bg-[var(--paper-wash)]"
            />
          </header>

          <p v-if="article.content_decrypt_failed" role="alert" class="mt-6 p-4 rounded bg-[var(--danger-soft)] text-[var(--danger)] text-sm">
            正文没解开，刷新一下试试。
          </p>
          <div v-else class="prose-article py-8" :class="proseClass" v-html="html" @click="onProseClick" />

          <div v-if="Array.isArray(article.tags) && article.tags.length" class="flex flex-wrap gap-2 pb-6">
            <router-link
              v-for="t in article.tags as Array<Record<string, unknown>>"
              :key="String(t.id)"
              :to="`/articles?tag=${encodeURIComponent(String(t.slug))}`"
              class="px-3 py-1 rounded-full text-xs border border-[var(--rule)] text-[var(--ink-soft)] hover:border-[var(--ink)] no-underline"
            >
              # {{ t.name }}
            </router-link>
          </div>

          <ArticleToolbar
            :likes="Number(article.likes || 0)"
            :bookmarked="bookmarked"
            :liking="liking"
            @like="onLike"
            @bookmark="onBookmark"
            @share="onShare"
          />

          <ArticleNeighbors :prev="neighbors.prev" :next="neighbors.next" />
          <ArticleRelated :items="related" />
          <CommentSection :article-id="Number(article.id)" :allow-comment="Boolean(article.allow_comment !== false)" />
        </article>

        <aside class="lg:col-span-3">
          <ArticleToc :items="toc" :active-id="activeHeading" />
        </aside>
      </div>
    </div>

    <ImageLightbox v-model:open="lightboxOpen" :src="lightboxSrc" />
  </div>
</template>
