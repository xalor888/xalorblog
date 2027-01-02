<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { Shuffle, Bookmark, History, ArrowUpRight, Eye } from 'lucide-vue-next';
import { useRouter } from 'vue-router';
import { formatNumber } from '@xalor/shared';
import { articleApi, hitokotoApi } from '@/api';
import { useSiteStore } from '@/stores/site';
import { cleanSummary, formatShortDate, isCanceledError, splitBrandName } from '@/utils/format';
import ArticleCard from '@/components/article/ArticleCard.vue';
import HeadlineLines from '@/components/editorial/HeadlineLines.vue';
import XSkeleton from '@/components/ui/XSkeleton.vue';
import XErrorState from '@/components/ui/XErrorState.vue';
import XEmptyState from '@/components/ui/XEmptyState.vue';

const router = useRouter();
const site = useSiteStore();

const articles = ref<Array<Record<string, unknown>>>([]);
const loading = ref(true);
const error = ref('');
const quote = ref('');

const leadArticle = computed(() => articles.value[0] || null);
const restArticles = computed(() => articles.value.slice(1));
const siteBrandParts = computed(() => splitBrandName(String(site.settings.site_name || 'Xalor的小站')));

async function load() {
  loading.value = true;
  error.value = '';
  try {
    const res = await articleApi.list({ page: 1, pageSize: 10 });
    articles.value = Array.isArray(res?.items) ? res.items : [];
  } catch (e) {
    if (isCanceledError(e)) return;
    error.value = (e as Error).message || '文章加载失败';
  } finally {
    loading.value = false;
  }
}

async function randomPost() {
  try {
    const res = await articleApi.random();
    if (res?.slug) router.push(`/article/${encodeURIComponent(res.slug)}`);
  } catch { /* handled */ }
}

onMounted(() => {
  void load();
  hitokotoApi.get().then((d) => {
    if (d?.hitokoto) quote.value = d.from ? `${d.hitokoto}\u00a0——\u00a0${d.from}` : d.hitokoto;
  }).catch(() => {});
});
</script>

<template>
  <div class="editorial-wide py-12 sm:py-16 lg:py-20">
    <!-- 刊头：编辑部不对称排版 -->
    <header class="grid lg:grid-cols-12 gap-8 pb-10 border-b border-[var(--rule-strong)] items-end">
      <div class="lg:col-span-8">
        <h1 class="hero-display">
          <span v-if="siteBrandParts.script" class="inline-flex items-baseline">
            <span class="font-logo text-[1.24em] leading-none pr-[0.02em]">{{ siteBrandParts.script }}</span>
            <span v-if="siteBrandParts.rest" class="font-editorial text-[0.78em] leading-none ml-[0.02em]">{{ siteBrandParts.rest }}</span>
          </span>
          <HeadlineLines v-else :lines="[siteBrandParts.rest]" tag="span" />
        </h1>
        <p class="mt-4 font-editorial text-lg text-[var(--ink-soft)] max-w-2xl m-0">
          {{ site.settings.site_desc || '记录代码、工具与日常想法。' }}
        </p>
      </div>

      <div class="lg:col-span-4 space-y-3 lg:text-right">
        <p v-if="quote" class="text-sm text-[var(--ink-muted)] m-0 font-editorial leading-relaxed">
          “{{ quote }}”
        </p>
        <div class="flex flex-wrap lg:justify-end items-center gap-x-5 gap-y-1 text-xs font-data text-[var(--ink-soft)]">
          <button type="button" class="inline-flex items-center gap-1 py-1.5 px-0 hover:text-[var(--seal)] bg-transparent border-0 cursor-pointer" @click="randomPost">
            <Shuffle class="w-3.5 h-3.5" /> 随机读一篇
          </button>
          <router-link to="/bookmarks" class="inline-flex items-center gap-1 py-1.5 hover:text-[var(--seal)] no-underline">
            <Bookmark class="w-3.5 h-3.5" /> 收藏
          </router-link>
          <router-link to="/history" class="inline-flex items-center gap-1 py-1.5 hover:text-[var(--seal)] no-underline">
            <History class="w-3.5 h-3.5" /> 历史
          </router-link>
        </div>
      </div>
    </header>

    <XSkeleton v-if="loading" :rows="5" height="96px" class="mt-8" />
    <XErrorState v-else-if="error" :message="error" class="mt-8" @retry="load" />
    <XEmptyState v-else-if="!articles.length" title="暂无文章" class="mt-8" />

    <div v-else class="mt-10 grid lg:grid-cols-12 gap-12 lg:gap-16">
      <div class="lg:col-span-8 space-y-10">
        <!-- 单层阴影提升，绝不叠加粗边框 -->
        <router-link
          v-if="leadArticle"
          :to="`/article/${String(leadArticle.slug)}`"
          class="group block p-7 sm:p-9 rounded-[var(--r-lg)] bg-[var(--paper-raised)] shadow-[var(--shadow-sheet)] no-underline transition-transform duration-300 hover:-translate-y-0.5"
        >
          <div class="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-data text-[var(--ink-muted)] mb-3">
            <time>{{ formatShortDate(leadArticle.published_at as string) }}</time>
            <span v-if="leadArticle.category_name" class="text-[var(--seal)]">{{ leadArticle.category_name }}</span>
            <span class="inline-flex items-center gap-1"><Eye class="w-3.5 h-3.5" /> {{ formatNumber(leadArticle.views || 0) }}</span>
          </div>
          <h2 class="font-display text-[clamp(1.32rem,2.8vw,2.25rem)] font-normal leading-tight text-[var(--ink)] group-hover:text-[var(--seal)] transition-colors m-0 [text-wrap:pretty]">
            {{ leadArticle.title }}
          </h2>
          <p v-if="leadArticle.summary" class="mt-3 font-editorial text-base leading-relaxed text-[var(--ink-soft)] m-0">
            {{ cleanSummary(leadArticle.summary) }}
          </p>
          <span class="mt-5 inline-flex items-center gap-1 text-sm font-medium text-[var(--ink)] group-hover:text-[var(--seal)] transition-colors">
            阅读全文 <ArrowUpRight class="w-4 h-4" />
          </span>
        </router-link>

        <section v-if="restArticles.length" aria-label="更多文章">
          <div class="flex items-baseline justify-between pb-3 border-b border-[var(--rule)]">
            <h2 class="font-display text-xl font-normal m-0">近期文章</h2>
            <router-link to="/articles" class="ink-link text-xs text-[var(--ink-soft)]">全部文章</router-link>
          </div>
          <ArticleCard v-for="a in restArticles" :key="String(a.id)" :article="a" />
        </section>
      </div>

      <aside class="lg:col-span-4 space-y-10 lg:sticky lg:top-24 h-fit">
        <div v-if="site.stats" class="grid grid-cols-2 gap-6 pb-8 border-b border-[var(--rule)]">
          <div>
            <div class="font-display text-3xl text-[var(--ink)] tabular-nums">{{ formatNumber(site.stats.articles ?? 0) }}</div>
            <div class="mt-1 text-xs text-[var(--ink-muted)]">文章</div>
          </div>
          <div>
            <div class="font-display text-3xl text-[var(--ink)] tabular-nums">{{ formatNumber(site.stats.views ?? 0) }}</div>
            <div class="mt-1 text-xs text-[var(--ink-muted)]">累计阅读</div>
          </div>
          <div>
            <div class="font-display text-3xl text-[var(--ink)] tabular-nums">{{ formatNumber(site.stats.comments ?? 0) }}</div>
            <div class="mt-1 text-xs text-[var(--ink-muted)]">评论</div>
          </div>
          <div>
            <div class="font-display text-3xl text-[var(--ink)] tabular-nums">{{ formatNumber(site.stats.days ?? 0) }}</div>
            <div class="mt-1 text-xs text-[var(--ink-muted)]">运行天数</div>
          </div>
        </div>

        <div v-if="site.categories.length">
          <h2 class="font-display text-lg font-normal pb-3 border-b border-[var(--rule)] m-0">分类索引</h2>
          <div class="mt-4 flex flex-wrap gap-2">
            <router-link
              v-for="c in site.categories"
              :key="String(c.id)"
              :to="`/articles?category=${encodeURIComponent(String(c.slug))}`"
              class="px-3.5 py-1.5 rounded-full text-xs border border-[var(--rule-strong)] text-[var(--ink-soft)] hover:border-[var(--seal)] hover:text-[var(--seal)] no-underline transition-colors"
            >
              {{ c.name }}
            </router-link>
          </div>
        </div>
      </aside>
    </div>
  </div>
</template>
