<template>
  <div class="home">
    <!-- 首屏：浅色编辑式名片 -->
    <section class="hero" aria-label="站点横幅">
      <div ref="heroBg" class="hero-bg" aria-hidden="true"></div>
      <div class="hero-veil" aria-hidden="true"></div>
      <div class="hero-dots" aria-hidden="true"></div>

      <div class="container hero-inner">
        <div class="hero-topline">
          <span class="hero-kicker"><span class="hero-mark" aria-hidden="true"></span> XALOR / NOTES &amp; ARCHIVE</span>
          <span class="hero-status num"><i aria-hidden="true"></i> OPEN FOR READING</span>
        </div>

        <div class="hero-layout">
          <div class="hero-card">
            <h1 class="hero-title">{{ site.settings.site_name || 'Xalor的小站' }}</h1>
            <p class="hero-desc" :title="typedFull">
              <span>{{ typed }}</span><span class="type-caret"></span>
            </p>
            <div class="hero-actions">
              <a class="hero-btn primary" :href="githubHref" target="_blank" rel="noopener noreferrer">
                <XIcon name="Github" :size="17" /> GitHub
              </a>
              <a class="hero-btn" :href="'mailto:' + mailHref">
                <XIcon name="Mail" :size="17" /> 邮箱
              </a>
              <button class="hero-btn ghost" type="button" @click="scrollToFeed">
                阅读文章 <XIcon name="ChevronDown" :size="16" />
              </button>
            </div>
          </div>

          <aside class="hero-aside" aria-label="站点概览">
            <p class="aside-label">AT A GLANCE</p>
            <dl class="aside-stats">
              <div>
                <dt>文章</dt>
                <dd class="num">{{ display.articles }}</dd>
              </div>
              <div>
                <dt>评论</dt>
                <dd class="num">{{ display.comments }}</dd>
              </div>
              <div>
                <dt>浏览</dt>
                <dd class="num">{{ formatNumber(display.pv) }}</dd>
              </div>
            </dl>
            <p class="aside-note">把技术、生活与思考留在同一张纸上。慢写，认真维护。</p>
            <button class="aside-cue" type="button" @click="scrollToFeed">
              浏览最新文章 <XIcon name="ChevronDown" :size="14" />
            </button>
          </aside>
        </div>
      </div>
    </section>

    <div id="home-feed" class="home-body container">
      <div class="home-grid">
        <!-- 文章列 -->
        <div class="feed">
          <div class="feed-head">
            <div>
              <p class="eyebrow">LATEST WRITING</p>
              <h2>最新文章</h2>
            </div>
            <span class="feed-count num">{{ total }} POSTS</span>
          </div>
          <SkeletonList v-if="loading" :count="4" />
          <div v-else-if="homeError" class="home-error" role="alert">
            <p>内容加载失败，请检查网络后重试</p>
            <button class="more-btn" @click="retryHome">
              重新加载 <XIcon name="RefreshCw" :size="15" />
            </button>
          </div>
          <div v-else-if="!feedArticles.length" class="home-empty">
            <p>还没有文章，等待第一篇诞生 ✍️</p>
          </div>
          <ul v-else class="feed-list" v-reveal="'stagger'">
            <li v-for="a in feedArticles" :key="a.id">
              <ArticleCard :article="a" variant="feed" heading-level="2" :reading="readingOf(a)" />
            </li>
          </ul>

          <div v-if="total > feedArticles.length && !loading" class="more-wrap">
            <router-link to="/articles" class="more-btn">
              查看全部 {{ total }} 篇文章 <XIcon name="ArrowRight" :size="15" />
            </router-link>
          </div>
        </div>

        <!-- 侧栏 -->
        <aside class="sidebar">
          <div class="side-sticky">
            <div class="side-card author-card">
              <div class="author-halo">
                <img class="author-avatar" :src="site.settings.avatar || '/logo-256.webp'" alt="" width="96" height="96" loading="lazy" decoding="async" />
              </div>
              <!-- 作者卡里的站点名是**重复** hero 里的 h1，不是这一节的标题。
                   占一个 heading 层级会让读屏用户听到两遍同样的标题；改成普通段落。
                   （历史上它曾是 h2，被降成 h3 以避免重复占层级 —— 但那样 h1→h3 又是跳级。
                   正解是不让它参与 heading 层级。有门禁 test-heading-order.mjs 盯着。） -->
              <p class="author-name">{{ site.settings.site_name || 'Xalor' }}</p>
              <p>{{ site.settings.site_desc || '记录技术、生活与思考' }}</p>
              <div class="author-links">
                <router-link to="/about" class="alink">关于</router-link>
                <router-link to="/archive" class="alink">归档</router-link>
                <router-link to="/messages" class="alink">留言</router-link>
              </div>
            </div>

            <div v-if="categories.length" class="side-card">
              <h2>分类</h2>
              <router-link
                v-for="c in categories"
                :key="c.id"
                :to="{ path: '/articles', query: { category: c.slug } }"
                class="side-row"
              >
                <span class="dot" :style="{ background: c.color || 'var(--accent)' }"></span>
                <span class="grow">{{ c.name }}</span>
                <span class="muted">{{ c.article_count }}</span>
              </router-link>
            </div>

            <div v-if="hotArticles.length" class="side-card">
              <div class="side-head">
                <h2>{{ hotSort === 'hot' ? '热门' : '热议' }}</h2>
                <div class="hot-tabs">
                  <button :class="{ active: hotSort === 'hot' }" @click="setHotSort('hot')">热</button>
                  <button :class="{ active: hotSort === 'commented' }" @click="setHotSort('commented')">议</button>
                </div>
              </div>
              <router-link
                v-for="(h, i) in hotArticles"
                :key="h.id"
                :to="`/article/${h.slug}`"
                class="hot-row"
              >
                <span class="rank" :class="{ top: i < 3 }">{{ i + 1 }}</span>
                <span class="hot-title">{{ h.title }}</span>
              </router-link>
            </div>

            <div v-if="recentComments.length" class="side-card">
              <h2>最新评论</h2>
              <router-link
                v-for="c in recentComments.slice(0, 5)"
                :key="c.id"
                :to="`/article/${c.article_slug}?comment=${c.id}`"
                class="comment-row"
              >
                <span class="rc-avatar">{{ (c.nickname || '?').charAt(0).toUpperCase() }}</span>
                <span>
                  <span class="rc-nick">{{ c.nickname }}</span>
                  <span class="rc-text">{{ c.content }}</span>
                </span>
              </router-link>
            </div>

            <!-- 阅读统计：只在拿到真实数据时渲染（site.reading 为 null 时整块不出现），
                 宁可不显示也不要给读者一排「0 字 / 0 分钟」。 -->
            <div v-if="site.reading && site.reading.total_articles" class="side-card reading-card">
              <h2>阅读统计</h2>
              <p class="rc-lead">
                全站 <b>{{ formatNumber(site.reading.total_words) }}</b> 字，
                约 <b>{{ site.reading.total_reading_minutes }}</b> 分钟读完
              </p>
              <!-- dt 在前 dd 在后：这里要做的是「值大、标签小」，
                   所以视觉顺序反过来，DOM 顺序保持语义（先标签后值）。 -->
              <dl class="rc-stats">
                <div>
                  <dd>{{ site.reading.total_articles }}</dd>
                  <dt>篇文章</dt>
                </div>
                <div>
                  <dd>{{ formatNumber(site.reading.avg_words) }}</dd>
                  <dt>篇均字数</dt>
                </div>
              </dl>
              <router-link
                v-if="site.reading.longest"
                :to="`/article/${site.reading.longest.slug}`"
                class="rc-longest"
                :title="`最长一篇：${site.reading.longest.title}`"
              >
                <XIcon name="ScrollText" :size="13" />
                <span class="rc-longest-title">{{ site.reading.longest.title }}</span>
                <span class="rc-longest-words">{{ formatNumber(site.reading.longest.words) }} 字</span>
              </router-link>
            </div>

            <div v-if="tags.length" class="side-card">
              <h2>标签</h2>
              <div class="tag-cloud">
                <router-link
                  v-for="t in tags.slice(0, 18)"
                  :key="t.id"
                  :to="{ path: '/articles', query: { tag: t.slug } }"
                >#{{ t.name }}</router-link>
              </div>
            </div>
          </div>
        </aside>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, watchEffect, onMounted, onUnmounted } from 'vue';
import XIcon from '@/components/ui/XIcon.vue';
import ArticleCard from '@/components/site/ArticleCard.vue';
import SkeletonList from '@/components/ui/SkeletonList.vue';
import { articleApi, categoryApi, tagApi, commentApi, hitokotoApi } from '@/api';
import { useSiteStore } from '@/stores/site';
import { articleReadingMinutes, formatNumber } from '@/utils/format';
import { applyPageMeta } from '@/utils/pageMeta';

const site = useSiteStore();

watchEffect(() => {
  const name = site.settings.site_name || 'Xalor的小站';
  const slogan = site.settings.site_slogan;
  document.title = slogan ? `${name} · ${slogan}` : name;
  // 首页也需要分享元数据 —— 原来这里只设了 document.title，
  // 于是 og:image / og:url / canonical / description 全是空的。
  // 实测：全站八条路由里**只有首页的 og:image 是 null**，
  // 而首页恰恰是被分享得最多的那一个。
  // 首页的标题就是站名本身，所以这里不传 title（避免出现「Xalor的小站 · Xalor的小站」）。
  applyPageMeta({
    description: site.settings.site_desc || slogan || '',
    path: '/',
    site: site.settings,
  });
});
const heroBg = ref(null);
const articles = ref([]);
const categories = ref([]);
const tags = ref([]);
const hotArticles = ref([]);
const recentComments = ref([]);
const hotSort = ref('hot');
const total = ref(0);
const loading = ref(true);
const homeError = ref(false);

const feedArticles = computed(() => articles.value);
/** 列表接口不返回正文时按摘要估算，卡片上用 ≈ 明示（见 utils/format）。 */
function readingOf(article) {
  return articleReadingMinutes(article);
}
const githubHref = computed(() => {
  const u = String(site.settings.social_github || '').trim();
  if (!u || /^https?:\/\/github\.com\/?$/i.test(u)) return 'https://github.com/xalor888';
  return u;
});
const mailHref = computed(() => {
  const u = String(site.settings.social_email || '').trim();
  return u || 'xalor888@gmail.com';
});

async function setHotSort(s) {
  if (hotSort.value === s) return;
  hotSort.value = s;
  const res = await articleApi.list({ pageSize: 5, sort: s }).catch(() => null);
  if (res) hotArticles.value = res.list;
}

const typed = ref('');
const typedFull = ref('');
const INTRO_LINES = [
  "Hello, I'm Xalor — 一个普普通通的学生开发者",
  'The future is now. Infinite. Relentless. Evolving',
];
let typeTimer = null;
let hitokotoRetry = null;
let typingAlive = false;

const display = ref({ articles: 0, comments: 0, pv: 0 });

function animateNumber(target, onFrame, duration = 1200) {
  const start = performance.now();
  const ease = (t) => 1 - Math.pow(1 - t, 3);
  function step(now) {
    const p = Math.min(1, (now - start) / duration);
    onFrame(Math.round(target * ease(p)));
    if (p < 1) requestAnimationFrame(step);
  }
  requestAnimationFrame(step);
}

function runCountUps() {
  const targets = {
    articles: site.stats.article_count || 0,
    comments: site.stats.comment_count || 0,
    pv: site.stats.total_pv || 0,
  };
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    Object.assign(display.value, targets);
    return;
  }
  Object.entries(targets).forEach(([key, target], i) => {
    setTimeout(() => animateNumber(target, (v) => { display.value[key] = v; }), i * 140);
  });
}

function stopTyping() {
  clearInterval(typeTimer);
  typeTimer = null;
}

function typeText(text, { hold = false, onDone } = {}) {
  stopTyping();
  const full = String(text || '');
  typedFull.value = full;
  let i = 0;
  let deleting = false;
  let pause = 0;
  typed.value = '';
  typeTimer = setInterval(() => {
    if (pause > 0) {
      pause -= 1;
      return;
    }
    if (!deleting) {
      i += 1;
      typed.value = full.slice(0, i);
      if (i >= full.length) {
        if (hold) {
          stopTyping();
          onDone?.();
          return;
        }
        deleting = true;
        pause = full.length > 40 ? 36 : 28;
      }
    } else {
      i -= 1;
      typed.value = full.slice(0, Math.max(0, i));
      if (i <= 0) {
        stopTyping();
        onDone?.();
      }
    }
  }, 42);
}

async function fetchHitokoto() {
  try {
    const data = await hitokotoApi.get();
    return String(data?.hitokoto || '').trim();
  } catch (e) {
    return '';
  }
}

function scheduleHitokoto(delay = 8000) {
  clearTimeout(hitokotoRetry);
  hitokotoRetry = setTimeout(playNextHitokoto, delay);
}

async function playNextHitokoto() {
  if (!typingAlive) return;
  const quote = await fetchHitokoto();
  if (!typingAlive) return;
  if (!quote) {
    scheduleHitokoto(6000);
    return;
  }
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    typed.value = quote;
    typedFull.value = quote;
    scheduleHitokoto(8000);
    return;
  }
  typeText(quote, { onDone: playNextHitokoto });
}

function startTyping() {
  typingAlive = true;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    typed.value = INTRO_LINES[0];
    typedFull.value = INTRO_LINES[0];
    hitokotoRetry = setTimeout(() => {
      if (!typingAlive) return;
      typed.value = INTRO_LINES[1];
      typedFull.value = INTRO_LINES[1];
      scheduleHitokoto(1800);
    }, 1800);
    return;
  }
  typeText(INTRO_LINES[0], {
    onDone: () => {
      typeText(INTRO_LINES[1], { onDone: playNextHitokoto });
    },
  });
}

function scrollToFeed() {
  document.getElementById('home-feed')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function loadHome() {
  const [articleRes, catRes, tagRes, hotRes, commentRes] = await Promise.allSettled([
    articleApi.list({ pageSize: 8 }),
    categoryApi.list(),
    tagApi.list(),
    articleApi.list({ pageSize: 5, sort: 'hot' }),
    commentApi.recent(),
  ]);
  if (articleRes.status === 'fulfilled') {
    articles.value = articleRes.value.list;
    total.value = articleRes.value.pagination.total;
  }
  if (catRes.status === 'fulfilled') categories.value = catRes.value;
  if (tagRes.status === 'fulfilled') tags.value = tagRes.value;
  if (hotRes.status === 'fulfilled') hotArticles.value = hotRes.value.list;
  if (commentRes.status === 'fulfilled') recentComments.value = commentRes.value;
  homeError.value =
    articleRes.status === 'rejected' &&
    catRes.status === 'rejected' &&
    tagRes.status === 'rejected' &&
    hotRes.status === 'rejected';
}

/**
 * 头图视差。
 *
 * 一帧只写一次：scroll 事件的派发频率跟着滚动帧率走（120Hz 屏上比渲染帧
 * 还密），原来每个事件都直接 `style.transform = ...`，等于每次滚动都触发
 * 一次样式重算 + 合成层更新。用 rAF 收敛到「每帧最多一次」。
 *
 * 两个额外收敛：
 *  - 头图已经滚出视口后不再算（此时 translateY 的结果没人看得见，
 *    继续写只是白烧 CPU）；
 *  - `prefers-reduced-motion: reduce` 下整段关掉（视差是最典型的
 *    前庭不适触发源，这类用户明确表示过不要这种位移）。
 */
let heroTicking = false;
let heroRafId = 0;

function heroMotionAllowed() {
  return !(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true);
}

function applyHeroParallax() {
  // 先复位节流位再干任何事：任何一条 return 路径漏掉复位，
  // 视差都会「冻住」且再也不更新（滚过一屏再滚回来就永远不动了）。
  heroTicking = false;

  const hero = heroBg.value;
  if (!hero) return;

  if (!heroMotionAllowed()) {
    // 关掉视差时确保不残留位移（用户可能是在页面打开后改的系统设置）
    if (hero.style.transform !== 'scale(1.08)') hero.style.transform = 'scale(1.08)';
    return;
  }

  const y = window.scrollY;
  // 滚过一整屏后头图已完全离开视区，末值保持不动即可 —— 不是 bug，
  // 是刻意省掉看不见的写入；滚回来时下面的分支会重新接管。
  if (y > window.innerHeight) return;

  hero.style.transform = `scale(1.08) translate3d(0, ${(y * 0.18).toFixed(2)}px, 0)`;
}

function onHeroScroll() {
  if (heroTicking) return;
  heroTicking = true;
  heroRafId = requestAnimationFrame(applyHeroParallax);
}

// 数字动画只在 onMounted 的 runCountUps() 触发一次：stats 仅在 site.init() 里变化，
// 再挂 watch 会与手动调用并发跑两遍动画（数字来回跳动）

onMounted(async () => {
  await site.init();
  await loadHome();
  loading.value = false;
  startTyping();
  runCountUps();
  window.addEventListener('scroll', onHeroScroll, { passive: true });
});

async function retryHome() {
  homeError.value = false;
  loading.value = true;
  try {
    await site.init();
    await loadHome();
  } catch (e) {
    homeError.value = true;
  } finally {
    loading.value = false;
  }
}

onUnmounted(() => {
  typingAlive = false;
  stopTyping();
  clearTimeout(hitokotoRetry);
  cancelAnimationFrame(heroRafId);
  window.removeEventListener('scroll', onHeroScroll);
});
</script>

<style scoped>
/* ============================================================================
   博客首页 · 暖纸刊物（去外框、衬线刊头、开放发丝侧栏）
   ============================================================================ */
.home {
  --hero-h: 100vh;
  --hero-h: 100svh;
  min-height: var(--hero-h);
  overflow-x: clip;
}

.hero {
  position: relative;
  height: auto;
  min-height: 0;
  display: block;
  padding: clamp(28px, 4vw, 48px) 0 0;
  overflow: hidden;
  color: var(--text);
}

.hero-bg {
  position: absolute;
  inset: -8%;
  z-index: 0;
  background-color: transparent;
  background-image: image-set(
    url('@/assets/hero-1600.webp') 1x,
    url('@/assets/hero.webp') 2x
  );
  background-size: cover;
  background-position: 94% 26%;
  background-repeat: no-repeat;
  opacity: 0.055;
  filter: saturate(0.35) contrast(0.95);
  transform: scale(1.08);
  mask-image: radial-gradient(46% 80% at 90% 26%, var(--black) 0%, transparent 72%);
  -webkit-mask-image: radial-gradient(46% 80% at 90% 26%, var(--black) 0%, transparent 72%);
}

[data-theme="dark"] .hero-bg {
  opacity: 0.05;
}

.hero-veil {
  position: absolute;
  inset: 0;
  z-index: 1;
  pointer-events: none;
  background: linear-gradient(180deg, transparent 58%, var(--bg) 100%);
}

.hero-dots {
  display: none;
}

.hero-inner {
  position: relative;
  z-index: 3;
  box-sizing: border-box;
  padding: 0 28px clamp(20px, 3vw, 32px);
}

.hero-topline {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding-bottom: 18px;
  border-bottom: 1px solid var(--ed-rule);
}

.hero-kicker {
  display: inline-flex;
  align-items: center;
  gap: 9px;
  margin: 0;
  font-family: var(--font-mono);
  font-size: 0.66rem;
  letter-spacing: 0.2em;
  color: var(--text-3);
  text-transform: uppercase;
}

.hero-mark {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--accent);
  box-shadow: 0 0 0 4px var(--ed-accent-wash);
}

.hero-status {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-family: var(--font-mono);
  font-size: 0.64rem;
  letter-spacing: 0.14em;
  color: var(--text-3);
  white-space: nowrap;
}

.hero-status i {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--status-online);
  box-shadow: 0 0 0 4px color-mix(in srgb, var(--status-online) 16%, transparent);
}

.hero-layout {
  display: grid;
  grid-template-columns: minmax(0, 1.48fr) minmax(260px, 0.52fr);
  gap: clamp(28px, 5vw, 64px);
  align-items: end;
  padding-top: clamp(26px, 3.8vw, 44px);
  padding-bottom: clamp(24px, 3.2vw, 36px);
  border-bottom: 1px solid var(--ed-rule);
}

.hero-card {
  width: auto;
  min-width: 0;
  padding: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
  box-shadow: none;
  text-align: left;
}

.hero-title {
  margin: 0;
  font-family: var(--font-serif);
  font-size: clamp(2.65rem, 5.6vw, 4.5rem);
  font-weight: 700;
  line-height: 1.04;
  letter-spacing: -0.035em;
  color: var(--text);
  overflow-wrap: anywhere;
  text-wrap: balance;
}

.hero-desc {
  min-height: 2.2em;
  max-width: 34em;
  margin: 18px 0 0;
  font-size: clamp(0.98rem, 1.45vw, 1.12rem);
  font-weight: 400;
  line-height: 1.72;
  color: var(--text-2);
  overflow-wrap: anywhere;
}

.type-caret {
  display: inline-block;
  width: 2px;
  height: 1em;
  margin-left: 3px;
  background: var(--accent);
  vertical-align: -0.14em;
  animation: blink 1s step-end infinite;
}

.hero-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 9px;
  margin-top: 24px;
}

.hero-btn {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-height: 40px;
  padding: 0 16px;
  border: 1px solid var(--ed-border-strong);
  border-radius: 999px;
  background: transparent;
  color: var(--text-2);
  font-size: 0.84rem;
  font-weight: 600;
  letter-spacing: 0.01em;
  transition: color var(--dur) var(--ease), background var(--dur) var(--ease),
    border-color var(--dur) var(--ease), transform var(--dur) var(--ease);
}

.hero-btn:hover {
  transform: translateY(-1px);
  border-color: var(--accent);
  background: var(--ed-soft);
  color: var(--accent-text);
}

.hero-btn.primary {
  border-color: transparent;
  background: var(--accent-fill);
  color: var(--accent-contrast);
}

.hero-btn.primary:hover {
  opacity: 0.92;
  background: var(--accent-fill);
  color: var(--accent-contrast);
}

.hero-btn.ghost {
  border-color: transparent;
  padding-inline: 8px;
}

.hero-btn.ghost:hover {
  background: transparent;
  border-color: transparent;
  color: var(--accent-text);
}

/* ---------- 右侧概览：开放发丝栏 ---------- */
.hero-aside {
  min-width: 0;
  padding: 4px 0 4px clamp(20px, 3vw, 32px);
  border-left: 1px solid var(--ed-rule);
}

.aside-label {
  margin: 0 0 14px;
  font-family: var(--font-mono);
  font-size: 0.64rem;
  letter-spacing: 0.2em;
  color: var(--text-3);
}

.aside-stats {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
  margin: 0;
}

.aside-stats > div {
  min-width: 0;
}

.aside-stats dt {
  font-size: 0.72rem;
  color: var(--text-3);
}

.aside-stats dd {
  margin: 4px 0 0;
  font-family: var(--font-serif);
  font-size: 1.75rem;
  font-weight: 600;
  line-height: 1.05;
  letter-spacing: -0.02em;
  color: var(--text);
  font-variant-numeric: tabular-nums;
}

.aside-note {
  margin: 16px 0 0;
  padding-top: 14px;
  border-top: 1px solid var(--ed-rule);
  font-size: 0.82rem;
  line-height: 1.7;
  color: var(--text-3);
  overflow-wrap: anywhere;
}

.aside-cue {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-top: 14px;
  padding: 6px 0;
  border: 0;
  background: transparent;
  color: var(--accent-text);
  font-size: 0.8rem;
  font-weight: 600;
  transition: transform var(--dur) var(--ease);
}

.aside-cue:hover {
  transform: translateY(1px);
}

/* ---------- 正文流与侧栏 ---------- */
.home-body {
  position: relative;
  z-index: 4;
  padding-top: 8px;
  padding-bottom: 84px;
}

.home-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 292px;
  gap: clamp(32px, 4.5vw, 56px);
  align-items: start;
}

.feed {
  min-width: 0;
}

.feed-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 18px;
  padding-bottom: 16px;
  margin: 0;
  border-bottom: 1px solid var(--ed-rule);
}

.feed-head h2 {
  margin: 4px 0 0;
  font-family: var(--font-serif);
  font-size: clamp(1.5rem, 2.5vw, 1.95rem);
  font-weight: 700;
  letter-spacing: -0.025em;
  line-height: 1.16;
}

.feed-head .eyebrow {
  margin: 0;
  font-family: var(--font-mono);
  font-size: 0.64rem;
  font-weight: 600;
  letter-spacing: 0.2em;
  color: var(--accent-text);
}

.feed-count {
  flex-shrink: 0;
  padding-bottom: 4px;
  font-family: var(--font-mono);
  font-size: 0.68rem;
  letter-spacing: 0.1em;
  color: var(--text-3);
}

.feed-list {
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 0;
  margin: 0;
  padding: 0;
}

.feed-list li + li {
  border-top: 1px solid var(--ed-rule);
}

.more-wrap {
  display: flex;
  justify-content: center;
  margin-top: 32px;
}

.more-btn {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-height: 42px;
  padding: 9px 22px;
  border: 1px solid var(--ed-border-strong);
  border-radius: 999px;
  background: transparent;
  color: var(--text-2);
  font-size: 0.86rem;
  font-weight: 600;
  transition: color var(--dur) var(--ease), border-color var(--dur) var(--ease),
    background var(--dur) var(--ease);
}

.more-btn:hover {
  border-color: var(--accent);
  background: var(--ed-soft);
  color: var(--accent-text);
}

.home-error,
.home-empty {
  padding: 52px 20px;
  margin-top: 20px;
  text-align: center;
  color: var(--text-3);
  border: 1px dashed var(--ed-border-strong);
  border-radius: var(--ed-radius-sm);
  background: transparent;
}

/* ---------- 侧栏：开放发丝分段 ---------- */
.side-sticky {
  position: sticky;
  top: calc(var(--nav-h) + 24px);
  display: flex;
  flex-direction: column;
  gap: 28px;
}

.side-card {
  padding: 20px 0 0;
  border: 0;
  border-top: 1px solid var(--ed-rule);
  border-radius: 0;
  background: transparent;
  box-shadow: none;
}

.side-card:first-child {
  padding-top: 0;
  border-top: 0;
}

.side-card h2 {
  margin: 0 0 12px;
  font-family: var(--font-mono);
  font-size: 0.68rem;
  font-weight: 600;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  color: var(--text-3);
}

.author-card {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  padding: 4px 0 4px;
}

.author-halo {
  display: inline-flex;
  padding: 4px;
  border: 1px solid var(--ed-border);
  border-radius: 50%;
  background: var(--ed-card);
  box-shadow: var(--ed-shadow);
}

.author-avatar {
  width: 68px;
  height: 68px;
  border-radius: 50%;
  object-fit: cover;
  display: block;
  background: var(--ed-soft);
}

.author-name {
  margin: 14px 0 0;
  font-family: var(--font-serif);
  font-size: 1.16rem;
  font-weight: 700;
  letter-spacing: -0.02em;
  color: var(--text);
  overflow-wrap: anywhere;
}

.author-card > p:not(.author-name) {
  margin: 6px 0 0;
  font-size: 0.84rem;
  line-height: 1.7;
  color: var(--text-2);
  overflow-wrap: anywhere;
}

.author-links {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 14px;
}

.author-links .alink {
  display: inline-flex;
  align-items: center;
  min-height: 30px;
  padding: 4px 12px;
  border: 1px solid var(--ed-border);
  border-radius: 999px;
  color: var(--text-2);
  font-size: 0.74rem;
  font-weight: 500;
  transition: border-color var(--dur) var(--ease), color var(--dur) var(--ease),
    background var(--dur) var(--ease);
}

.author-links .alink:hover {
  border-color: var(--accent);
  background: var(--ed-soft);
  color: var(--accent-text);
}

.side-row {
  display: flex;
  align-items: center;
  gap: 9px;
  min-height: 34px;
  padding: 4px 6px;
  border-radius: 8px;
  color: var(--text-2);
  font-size: 0.84rem;
  transition: color var(--dur) var(--ease), background var(--dur) var(--ease);
}

.side-row:hover {
  color: var(--accent-text);
  background: var(--ed-wash);
}

.side-row .dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex-shrink: 0;
}

.side-row .grow {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.side-row .muted {
  font-family: var(--font-mono);
  font-size: 0.7rem;
  color: var(--text-3);
}

.side-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 10px;
}

.side-head h2 {
  margin: 0;
}

.hot-tabs {
  display: flex;
  gap: 2px;
  padding: 2px;
  border: 1px solid var(--ed-border);
  border-radius: 999px;
  background: var(--ed-soft);
}

.hot-tabs button {
  padding: 8px 10px;
  border-radius: 999px;
  color: var(--text-3);
  font-family: var(--font-mono);
  font-size: 0.64rem;
  line-height: 1;
  transition: color var(--dur) var(--ease), background var(--dur) var(--ease);
}

.hot-tabs button.active {
  background: var(--ed-card);
  color: var(--accent-text);
  box-shadow: 0 1px 3px color-mix(in srgb, var(--black) 10%, transparent);
}

.hot-row {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 8px 0;
  border-top: 1px solid var(--ed-rule);
  color: var(--text-2);
  font-size: 0.82rem;
  line-height: 1.5;
  transition: color var(--dur) var(--ease);
}

.hot-row:first-of-type {
  border-top: 0;
}

.hot-row:hover {
  color: var(--accent-text);
}

.rank {
  width: 20px;
  flex-shrink: 0;
  font-family: var(--font-mono);
  font-size: 0.7rem;
  color: var(--text-3);
}

.rank.top {
  color: var(--accent-text);
  font-weight: 700;
}

.hot-title {
  min-width: 0;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  overflow-wrap: anywhere;
}

.comment-row {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 8px 0;
  border-top: 1px solid var(--ed-rule);
}

.comment-row:first-of-type {
  border-top: 0;
}

.rc-avatar {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  flex-shrink: 0;
  border-radius: 50%;
  background: var(--accent-soft);
  color: var(--accent-deep);
  font-size: 0.68rem;
  font-weight: 700;
}

.comment-row > span:last-child {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.rc-nick {
  font-size: 0.76rem;
  font-weight: 600;
  color: var(--text);
}

.rc-text {
  font-size: 0.76rem;
  line-height: 1.5;
  color: var(--text-3);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.rc-lead {
  margin: 0;
  font-size: 0.82rem;
  line-height: 1.7;
  color: var(--text-2);
}

.rc-lead b {
  font-family: var(--font-mono);
  color: var(--text);
}

.rc-stats {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  margin: 13px 0 0;
}

.rc-stats dd {
  margin: 0;
  font-family: var(--font-serif);
  font-size: 1.35rem;
  font-weight: 600;
  line-height: 1.15;
  color: var(--text);
  font-variant-numeric: tabular-nums;
}

.rc-stats dt {
  font-size: 0.7rem;
  color: var(--text-3);
}

.rc-longest {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 13px;
  padding-top: 12px;
  border-top: 1px solid var(--ed-rule);
  font-size: 0.74rem;
  color: var(--text-3);
  transition: color var(--dur) var(--ease);
}

.rc-longest:hover {
  color: var(--accent-text);
}

.rc-longest-title {
  min-width: 0;
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.rc-longest-words {
  flex-shrink: 0;
  font-family: var(--font-mono);
}

.tag-cloud {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.tag-cloud a {
  display: inline-flex;
  align-items: center;
  min-height: 32px;
  padding: 4px 10px;
  border: 1px solid var(--ed-border);
  border-radius: 999px;
  background: transparent;
  color: var(--text-2);
  font-size: 0.74rem;
  transition: border-color var(--dur) var(--ease), color var(--dur) var(--ease),
    background var(--dur) var(--ease);
}

.tag-cloud a:hover {
  border-color: var(--accent);
  background: var(--ed-soft);
  color: var(--accent-text);
}

@keyframes blink {
  50% { opacity: 0; }
}

@media (max-width: 980px) {
  .hero-layout {
    grid-template-columns: minmax(0, 1fr);
    gap: 26px;
    align-items: start;
    padding-top: 28px;
  }
  .hero-aside {
    padding: 20px 0 0;
    border-left: 0;
    border-top: 1px solid var(--ed-rule);
    max-width: 560px;
  }
  .home-grid {
    grid-template-columns: minmax(0, 1fr);
    gap: 40px;
  }
  .side-sticky {
    position: static;
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 28px;
    align-items: start;
  }
  .author-card {
    grid-column: 1 / -1;
    flex-direction: row;
    align-items: center;
    gap: 16px;
    flex-wrap: wrap;
    padding-bottom: 18px;
    border-bottom: 1px solid var(--ed-rule);
  }
  .author-name,
  .author-card > p:not(.author-name) {
    margin-top: 0;
  }
  .author-links {
    margin-top: 0;
    margin-left: auto;
  }
  .side-card:nth-child(2),
  .side-card:nth-child(3) {
    border-top: 0;
    padding-top: 0;
  }
}

@media (max-width: 640px) {
  .hero-bg {
    display: none;
  }
  .hero {
    padding: 16px 0 0;
  }
  .hero-inner {
    padding: 0 16px 24px;
  }
  .hero-topline {
    display: none;
  }
  .hero-layout {
    padding-top: 18px;
    padding-bottom: 24px;
  }
  .hero-title {
    font-size: clamp(2.1rem, 11vw, 2.85rem);
  }
  .hero-desc {
    margin-top: 12px;
    font-size: 0.94rem;
  }
  .hero-actions {
    margin-top: 18px;
  }
  .hero-btn {
    min-height: 38px;
    padding: 0 14px;
    font-size: 0.82rem;
  }
  .aside-stats dd {
    font-size: 1.45rem;
  }
  .home-body {
    padding-bottom: 56px;
  }
  .home-grid {
    gap: 32px;
  }
  .side-sticky {
    display: flex;
    gap: 28px;
  }
  .author-card {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    padding-bottom: 20px;
  }
  .author-links {
    margin-left: 0;
  }
  .side-card:nth-child(2),
  .side-card:nth-child(3) {
    border-top: 1px solid var(--ed-rule);
    padding-top: 20px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .hero-dots, .type-caret { animation: none; }
}
</style>
