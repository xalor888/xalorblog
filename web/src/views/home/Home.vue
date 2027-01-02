<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { ArrowUpRight } from 'lucide-vue-next';
import heroDefault from '@/assets/hero.webp';
import { useHomeStore } from '@/stores/home';
import { formatShortDate, safeHttpUrl } from '@/utils/format';
import { prefersReducedMotion } from '@/motion/lenis';
import IntroOverlay from '@/components/shell/IntroOverlay.vue';
import ChapterRail from '@/components/shell/ChapterRail.vue';
import HeadlineLines from '@/components/editorial/HeadlineLines.vue';
import SlotWordPill from '@/components/editorial/SlotWordPill.vue';
import OilPortraitFrame from '@/components/editorial/OilPortraitFrame.vue';
import OrbitalPortal from '@/components/editorial/OrbitalPortal.vue';
import ArchCurtain from '@/components/editorial/ArchCurtain.vue';
import ScrubManifesto from '@/components/editorial/ScrubManifesto.vue';
import OdometerNumber from '@/components/editorial/OdometerNumber.vue';
import ProjectStage from '@/components/editorial/ProjectStage.vue';
import FloraDivider from '@/components/editorial/FloraDivider.vue';
import NoteCard from '@/components/home/NoteCard.vue';
import XErrorState from '@/components/ui/XErrorState.vue';
import XSkeleton from '@/components/ui/XSkeleton.vue';

const homeStore = useHomeStore();
const introDone = ref(false);
const heroReady = ref(
  typeof window !== 'undefined'
    ? prefersReducedMotion() || new URLSearchParams(window.location.search).get('intro') === '0'
    : true,
);
const bandRef = ref<HTMLElement | null>(null);
const pixelCanvasRef = ref<HTMLCanvasElement | null>(null);

let unmountPolarity: (() => void) | null = null;
let unmountPixels: (() => void) | null = null;

const profile = computed(() => homeStore.summary?.profile || {});
const stats = computed(() => homeStore.summary?.stats || null);
const notes = computed(() => homeStore.summary?.recent_notes || []);
const articles = computed(() => homeStore.summary?.recent_articles || []);
const links = computed(() => homeStore.summary?.links || []);
const projects = computed(() => homeStore.summary?.projects || []);
const blogUrl = computed(() => safeHttpUrl(profile.value.blog_site_url) || 'https://blog.xalor.cn');
const heroSrc = computed(() => String(profile.value.home_hero_image || '') || heroDefault);
// 使用 512px 原图 /logo.png，避免 256px 缩略图在「关于」栏被拉伸发糊
const avatarSrc = computed(() => {
  const configured = String(profile.value.author_avatar || (profile.value as Record<string, unknown>).avatar || '');
  if (!configured || configured === '/logo-256.webp') return '/logo.png';
  return configured;
});
const authorName = computed(() => {
  const raw = String(profile.value.author_name || profile.value.site_name || 'Xalor').trim();
  return raw.replace(/的小站$/, '').trim() || 'Xalor';
});
const locationLabel = computed(() => {
  const loc = String(profile.value.home_card_location || '').trim();
  return loc && loc !== 'UTC+8' ? loc : '';
});
const brokenAvatars = ref<Record<string, boolean>>({});
function markAvatarBroken(id: string | number) {
  brokenAvatars.value = { ...brokenAvatars.value, [String(id)]: true };
}
const githubUrl = computed(() => safeHttpUrl(profile.value.social_github));

const chapters = [
  { id: 'sec-hero', label: '序言' },
  { id: 'sec-about', label: '关于' },
  { id: 'sec-portal', label: '近况' },
  { id: 'sec-projects', label: '项目' },
  { id: 'sec-notes', label: '手记' },
];

const aboutBio = computed(() => {
  const raw = String(profile.value.about_content || profile.value.author_bio || '')
    .replace(/^\s*#+\s*[^\n]*\n*/g, '')
    .replace(/^\s*关于我[：:\s]*/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return raw || '一个普通的学生开发者，想到什么就记下来。';
});
const orbitLabels = ['手记', '博客', '代码', '日常', '小东西', '朋友'];

onMounted(async () => {
  if (bandRef.value) {
    const { mountPolarityBand } = await import('@/motion/polarityBand');
    unmountPolarity = mountPolarityBand(bandRef.value);
  }
  if (!prefersReducedMotion() && pixelCanvasRef.value) {
    const { mountPixelField } = await import('@/motion/pixelField');
    unmountPixels = mountPixelField(pixelCanvasRef.value);
  }
});

onBeforeUnmount(() => {
  unmountPolarity?.();
  unmountPixels?.();
});
</script>

<template>
  <div>
    <IntroOverlay @reveal="heroReady = true" @done="heroReady = true; introDone = true" />
    <ChapterRail :chapters="chapters" />

    <!-- 01 刊头式序言：克制大字排印 + 全幅画廊主视觉（黄金一屏裁切） -->
    <section id="sec-hero" class="editorial-wide pt-7 sm:pt-10 lg:pt-12 pb-12 sm:pb-18">
      <div class="grid lg:grid-cols-12 gap-7 lg:gap-12 items-end mb-7 sm:mb-10">
        <div class="lg:col-span-8">
          <h1 class="hero-display">
            <HeadlineLines :lines="['随便写写，', '偶尔折腾。']" tag="span" :active="heroReady" />
          </h1>
        </div>

        <div class="lg:col-span-4 space-y-4 lg:pb-2">
          <p class="font-editorial text-[0.95rem] sm:text-base leading-relaxed text-[var(--ink-soft)] m-0">
            我是 {{ authorName }}，平时折腾
            <SlotWordPill :words="['前端', '工具', '代码', '小东西']" />。
          </p>
          <nav class="flex flex-wrap items-center gap-x-5 gap-y-1 text-[0.82rem] font-data text-[var(--ink-soft)]" aria-label="快捷入口">
            <a :href="blogUrl" class="inline-flex items-center gap-0.5 py-1.5 hover:text-[var(--seal)] no-underline transition-colors" rel="noopener">
              博客 <ArrowUpRight class="w-3.5 h-3.5" />
            </a>
            <router-link to="/notes" class="inline-flex items-center gap-0.5 py-1.5 hover:text-[var(--seal)] no-underline transition-colors">
              手记 <ArrowUpRight class="w-3.5 h-3.5" />
            </router-link>
            <router-link to="/card" class="inline-flex items-center gap-0.5 py-1.5 hover:text-[var(--seal)] no-underline transition-colors">
              名片 <ArrowUpRight class="w-3.5 h-3.5" />
            </router-link>
            <a v-if="githubUrl" :href="githubUrl" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-0.5 py-1.5 hover:text-[var(--seal)] no-underline transition-colors">
              GitHub <ArrowUpRight class="w-3.5 h-3.5" />
            </a>
          </nav>
        </div>
      </div>

      <OilPortraitFrame
        :src="heroSrc"
        :alt="`${authorName} 封面图`"
        class="w-full"
      />
    </section>

    <!-- 02 杂志式「关于」对页（留足底距，避免星盘标题压到悬浮底栏） -->
    <section id="sec-about" class="editorial-wide pt-16 sm:pt-24 pb-28 sm:pb-40">
      <div class="grid md:grid-cols-12 gap-10 lg:gap-16 items-start">
        <div class="md:col-span-4 lg:col-span-3">
          <figure class="m-0 w-36 sm:w-44 md:w-full max-w-[230px]">
            <div class="aspect-square rounded-[var(--r-lg)] overflow-hidden bg-[var(--paper-wash)] shadow-[var(--shadow-sheet)]">
              <img :src="avatarSrc" :alt="authorName" class="w-full h-full object-cover object-top" loading="lazy" />
            </div>
            <figcaption class="mt-3 text-xs font-data text-[var(--ink-muted)]">
              {{ authorName }}<template v-if="locationLabel"> · {{ locationLabel }}</template>
            </figcaption>
          </figure>
        </div>

        <div class="md:col-span-8 lg:col-span-9 space-y-12">
          <ScrubManifesto
            :text="aboutBio"
          />

          <div
            v-if="stats"
            class="grid grid-cols-2 sm:grid-cols-4 gap-8 pt-6"
          >
            <div class="pt-4 border-t border-[var(--rule)]">
              <div class="text-4xl sm:text-5xl text-[var(--ink)]">
                <OdometerNumber :value="stats.articles || 0" />
              </div>
              <div class="mt-2 text-xs text-[var(--ink-muted)]">文章</div>
            </div>
            <div class="pt-4 border-t border-[var(--rule)]">
              <div class="text-4xl sm:text-5xl text-[var(--ink)]">
                <OdometerNumber :value="stats.notes || 0" />
              </div>
              <div class="mt-2 text-xs text-[var(--ink-muted)]">手记</div>
            </div>
            <div class="pt-4 border-t border-[var(--rule)]">
              <div class="text-4xl sm:text-5xl text-[var(--ink)]">
                <OdometerNumber :value="stats.projects || 0" />
              </div>
              <div class="mt-2 text-xs text-[var(--ink-muted)]">项目</div>
            </div>
            <div class="pt-4 border-t border-[var(--rule)]">
              <div class="text-4xl sm:text-5xl text-[var(--ink)]">
                <OdometerNumber :value="stats.days || 0" suffix="天" />
              </div>
              <div class="mt-2 text-xs text-[var(--ink-muted)]">建站</div>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- 03 星盘轨道穿梭：展开桌面级实时书桌 -->
    <div id="sec-portal">
      <OrbitalPortal
        :avatar-src="avatarSrc"
        :author-name="authorName"
        :orbit-labels="orbitLabels"
        :blog-url="blogUrl"
        :stats="stats"
      >
        <XErrorState
          v-if="homeStore.error && !homeStore.summary"
          title="没加载出来"
          :message="homeStore.error"
          @retry="homeStore.fetchSummary(true)"
        />
        <XSkeleton v-else-if="homeStore.loading && !homeStore.summary" :rows="4" height="58px" />
        <div v-else class="grid lg:grid-cols-2 gap-8 lg:gap-10">
          <div>
            <div class="flex items-center justify-between pb-3 border-b border-[var(--rule)]">
              <h3 class="font-display text-lg font-normal m-0">最近手记</h3>
              <router-link to="/notes" class="inline-flex items-center py-1.5 px-1 text-xs text-[var(--seal)] no-underline hover:underline">全部</router-link>
            </div>
            <div v-if="notes.length" class="divide-y divide-[var(--rule)]">
              <router-link
                v-for="n in notes.slice(0, 3)"
                :key="n.id"
                :to="`/notes/${n.id}`"
                class="block py-4 no-underline group"
              >
                <span class="font-data text-[11px] text-[var(--ink-muted)]">{{ formatShortDate(n.published_at) }}</span>
                <p class="text-sm text-[var(--ink)] group-hover:text-[var(--seal)] transition-colors m-0 mt-1 line-clamp-2 leading-relaxed">
                  {{ n.excerpt }}
                </p>
              </router-link>
            </div>
            <p v-else class="text-sm text-[var(--ink-muted)] py-6 m-0">还没发手记。</p>
          </div>

          <div>
            <div class="flex items-center justify-between pb-3 border-b border-[var(--rule)]">
              <h3 class="font-display text-lg font-normal m-0">最近文章</h3>
              <a :href="`${blogUrl}#/articles`" class="inline-flex items-center py-1.5 px-1 text-xs text-[var(--seal)] no-underline hover:underline" rel="noopener">全部</a>
            </div>
            <div v-if="articles.length" class="divide-y divide-[var(--rule)]">
              <a
                v-for="a in articles.slice(0, 3)"
                :key="a.id"
                :href="`${blogUrl}#/article/${encodeURIComponent(a.slug)}`"
                class="block py-4 no-underline group"
                rel="noopener"
              >
                <span class="font-data text-[11px] text-[var(--ink-muted)]">{{ formatShortDate(a.published_at) }}</span>
                <p class="font-display text-[0.98rem] leading-snug text-[var(--ink)] group-hover:text-[var(--seal)] transition-colors m-0 mt-1 line-clamp-2">
                  {{ a.title }}
                </p>
              </a>
            </div>
            <p v-else class="text-sm text-[var(--ink-muted)] py-6 m-0">还没写文章。</p>
          </div>
        </div>
      </OrbitalPortal>
    </div>

    <!-- 弧线地平线切入午夜海曜石暗房章节 -->
    <ArchCurtain fill="var(--obsidian)" bg="var(--paper)" />

    <section
      id="sec-projects"
      ref="bandRef"
      class="polarity-band relative py-20 sm:py-28 lg:py-32"
    >
      <canvas
        ref="pixelCanvasRef"
        aria-hidden="true"
        class="absolute inset-0 w-full h-full pointer-events-none"
      />
      <div class="editorial-wide relative z-10">
        <div class="max-w-2xl mb-12 sm:mb-16">
          <HeadlineLines :lines="['小项目']" tag="h2" class="section-heading !text-[var(--obsidian-ink)]" />
        </div>

        <ProjectStage v-if="projects.length" :projects="projects" />
        <p v-else class="py-10 text-[var(--obsidian-soft)] text-sm m-0 border-t border-[var(--obsidian-rule)]">
          还没放项目上来。
        </p>
      </div>
    </section>

    <ArchCurtain fill="var(--paper)" bg="var(--obsidian)" />

    <!-- 05 近况手记与朋友索引 -->
    <section id="sec-notes" class="editorial-wide py-16 sm:py-24">
      <div class="grid lg:grid-cols-12 gap-14 lg:gap-16">
        <div class="lg:col-span-7">
          <div class="flex items-baseline justify-between pb-4 border-b border-[var(--rule-strong)]">
            <h2 class="section-heading">手记</h2>
            <router-link to="/notes" class="ink-link text-sm text-[var(--ink-soft)]">全部</router-link>
          </div>
          <div v-if="notes.length">
            <NoteCard v-for="n in notes" :key="n.id" :note="n" eager />
          </div>
          <p v-else class="py-10 text-sm text-[var(--ink-muted)] m-0">还没发手记。</p>
        </div>

        <div class="lg:col-span-5">
          <div class="flex items-baseline justify-between pb-4 border-b border-[var(--rule-strong)]">
            <h2 class="section-heading">朋友</h2>
            <a :href="`${blogUrl}#/links`" class="ink-link text-sm text-[var(--ink-soft)]" rel="noopener">申请友链</a>
          </div>
          <ul v-if="links.length" class="divide-y divide-[var(--rule)] p-0 m-0 list-none">
            <li v-for="link in links" :key="link.id">
              <a
                :href="safeHttpUrl(link.url) || '#'"
                target="_blank"
                rel="noopener noreferrer"
                referrerpolicy="no-referrer"
                class="flex items-center justify-between gap-4 py-4 no-underline group"
              >
                <div class="flex items-center gap-3 min-w-0">
                  <img
                    v-if="link.avatar && !brokenAvatars[String(link.id)]"
                    :src="link.avatar"
                    :alt="link.name"
                    referrerpolicy="no-referrer"
                    class="w-9 h-9 rounded-full object-cover bg-[var(--paper-wash)] shrink-0 ring-1 ring-[var(--rule)]"
                    loading="lazy"
                    @error="markAvatarBroken(link.id)"
                  />
                  <span
                    v-else
                    aria-hidden="true"
                    class="w-9 h-9 rounded-full bg-[var(--paper-wash)] ring-1 ring-[var(--rule)] shrink-0 inline-flex items-center justify-center font-display italic text-sm text-[var(--ink-soft)]"
                  >
                    {{ String(link.name || '?').slice(0, 1).toUpperCase() }}
                  </span>
                  <div class="min-w-0">
                    <div class="font-display text-base text-[var(--ink)] group-hover:text-[var(--seal)] transition-colors truncate">
                      {{ link.name }}
                    </div>
                    <div v-if="link.description" class="text-xs text-[var(--ink-muted)] truncate">
                      {{ link.description }}
                    </div>
                  </div>
                </div>
                <ArrowUpRight class="w-4 h-4 text-[var(--ink-muted)] shrink-0 group-hover:text-[var(--seal)] transition-colors" />
              </a>
            </li>
          </ul>
          <p v-else class="py-10 text-sm text-[var(--ink-muted)] m-0">还没加友链。</p>
        </div>
      </div>

      <FloraDivider motif="ridge" class="mt-10" />
    </section>
  </div>
</template>
