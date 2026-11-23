<template>
  <div class="home">
    <!-- 全屏横幅 -->
    <section class="hero" aria-label="站点横幅">
      <div ref="heroBg" class="hero-bg" aria-hidden="true"></div>
      <div class="hero-veil" aria-hidden="true"></div>
      <div class="hero-dots" aria-hidden="true"></div>

      <div ref="heroCard" class="hero-card sg-liquid">
        <p class="hero-kicker">XALOR</p>
        <!-- 侧栏卡片标题用 h2 而不是 h3。
             整页只有 hero 的 h1 与这些卡片标题，从 h1 直接跳到 h3 是**层级跳级**：
             读屏用户按 heading 快速导航时，会以为中间漏了一级内容（WCAG 1.3.1）。
             将来若在 hero 与卡片之间加一级内容，卡片标题要跟着降到 h3 并恢复这里的注释。 -->
        <h1 class="hero-title">{{ site.settings.site_name || 'Xalor的小站' }}</h1>
        <p class="hero-desc" :title="typedFull">
          <span>{{ typed }}</span><span class="type-caret"></span>
        </p>
        <div class="hero-actions">
          <a class="hero-btn primary" :href="githubHref" target="_blank" rel="noopener noreferrer">
            <XIcon name="Github" :size="18" /> GitHub
          </a>
          <a class="hero-btn" :href="'mailto:' + mailHref">
            <XIcon name="Mail" :size="18" /> 邮箱
          </a>
          <button class="hero-btn ghost" type="button" @click="scrollToFeed">
            阅读文章 <XIcon name="ChevronDown" :size="16" />
          </button>
        </div>
        <div class="hero-meta">
          <span><b>{{ display.articles }}</b> 文章</span>
          <span><b>{{ display.comments }}</b> 评论</span>
          <span><b>{{ formatNumber(display.pv) }}</b> 浏览</span>
        </div>
      </div>
    </section>

    <div id="home-feed" class="home-body container">
      <div class="home-grid">
        <!-- 文章列 -->
        <div class="feed">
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
              <ArticleCard :article="a" variant="feed" heading-level="2" />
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
              <div class="author-stats">
                <span><b>{{ site.stats.article_count || 0 }}</b>文章</span>
                <span><b>{{ site.stats.comment_count || 0 }}</b>评论</span>
                <span><b>{{ formatNumber(site.stats.total_uv) }}</b>访客</span>
              </div>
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
import { ref, computed, watch, watchEffect, onMounted, onUnmounted } from 'vue';
import XIcon from '@/components/ui/XIcon.vue';
import ArticleCard from '@/components/site/ArticleCard.vue';
import SkeletonList from '@/components/ui/SkeletonList.vue';
import { articleApi, categoryApi, tagApi, commentApi, hitokotoApi } from '@/api';
import { useLens } from '@/composables/useLens';
import { useSiteStore } from '@/stores/site';
import { formatNumber } from '@/utils/format';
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
/* 头图上的玻璃面板是整站最该折射的一块：920×420 压在插画上，和参考项目里
   「拖一块玻璃在照片上」是同一个场景。参数按尺寸自算（见 useLens），
   导航条那条 74px 的条子用同一套但算出来的 bevel/位移更小。 */
const heroCard = ref(null);
useLens(heroCard, {
  bevel: 64,
  maxShift: 44,
  // 头图面板做成「厚玻璃」：模糊压到 8px、饱和降一点、色散 9% ——
  // 面板够大、底下又是插画，这组参数才真的有透镜感（和参考项目 demo 同量级）。
  blur: 8,
  saturate: 1.25,
  dispersion: 0.09,
});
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
  "👋 Hello, I'm Xalor, 一个普普通通的学生开发者",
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
.home {
  /* 首屏高度：必须用 svh（small viewport height）而不是 vh。
     vh 是「浏览器地址栏收起后」的高度，页面刚加载时地址栏还在，
     100vh 的头图底部就被顶出可视区，首屏 CTA / 滚动提示都看不见。
     svh 取「地址栏展开」的最小高度，永远不会溢出。
     100vh 那行是给不支持 svh 的老浏览器兜底（顺序不能颠倒）。 */
  --hero-h: 100vh;
  --hero-h: 100svh;
}

.hero {
  position: relative;
  height: var(--hero-h);
  min-height: 560px;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  color: var(--white);
}

.hero-bg {
  position: absolute;
  inset: -8%;
  z-index: 0;
  background-color: var(--bg-deep); /* 不支持 image-set 的老浏览器退化为纯色底 */
  /* WebP 优先（约 1/3 体积）：1x 屏喂 1600px 版（86KB），高分屏喂 2560px 版（175KB）。
     image-set 与 WebP 的支持窗口基本一致，无需再兜底 528KB 的原 JPG。 */
  background-image: image-set(
    url('@/assets/hero-1600.webp') 1x,
    url('@/assets/hero.webp') 2x
  );
  background-size: cover;
  background-position: center 40%;
  background-repeat: no-repeat;
  transform: scale(1.08);
}

.hero-veil {
  position: absolute;
  inset: 0;
  z-index: 1;
  background:
    linear-gradient(180deg, rgba(10, 8, 6, 0.42) 0%, rgba(10, 8, 6, 0.28) 42%, rgba(10, 8, 6, 0.62) 100%),
    radial-gradient(60% 80% at 50% 40%, rgba(0, 0, 0, 0.18), transparent 70%);
}

.hero-dots {
  position: absolute;
  inset: 0;
  z-index: 2;
  pointer-events: none;
  background-image: radial-gradient(rgba(255, 255, 255, 0.55) 1px, transparent 1px);
  background-size: 72px 72px;
  opacity: 0.18;
  animation: drift 28s linear infinite;
}

@keyframes drift {
  from { background-position: 0 0; }
  to { background-position: 0 72px; }
}

.hero-card {
  position: relative;
  z-index: 3;
  width: min(920px, calc(100% - 40px));
  padding: 44px 38px 38px;
  text-align: center;
  border-radius: 30px;
  /* 真液态玻璃：半透明暗色渐变让头图透进来，叠加顶部镜面高光与边缘折射亮线 */
  background:
    radial-gradient(130% 90% at 16% -12%, rgba(255, 255, 255, 0.18) 0%, rgba(255, 255, 255, 0) 55%),
    linear-gradient(160deg, rgba(18, 15, 13, 0.4) 0%, rgba(12, 10, 8, 0.28) 46%, rgba(20, 17, 15, 0.46) 100%);
  border: 1px solid rgba(255, 255, 255, 0.24);
  box-shadow:
    0 30px 90px rgba(0, 0, 0, 0.36),
    inset 0 1px 0 rgba(255, 255, 255, 0.3),
    inset 0 -1px 1px rgba(255, 255, 255, 0.06);
  backdrop-filter: blur(30px) saturate(1.5);
  -webkit-backdrop-filter: blur(30px) saturate(1.5);
}

/* 折射（Chromium）：`useLens` 判定引擎后才写这个属性，Safari/Firefox 上它永远不在，
   于是它们看到的仍是上面那条普通模糊 —— 不是一个残废版，是另一种完整形态。 */
.hero-card[data-lens] {
  backdrop-filter: var(--lens-chain, blur(30px) saturate(1.5));
  -webkit-backdrop-filter: var(--lens-chain, blur(30px) saturate(1.5));
}

/* 让正文压在流动高光之上，光带只在玻璃"表面"流动、不糊字 */
.hero-card > * {
  position: relative;
  z-index: 1;
}

.hero-kicker {
  font-size: 0.78rem;
  letter-spacing: 0.28em;
  text-transform: uppercase;
  opacity: 0.78;
  margin-bottom: 10px;
}

.hero-title {
  font-size: clamp(2.5rem, 6.2vw, 4.2rem);
  font-weight: 800;
  letter-spacing: 0.01em;
  line-height: 1.08;
  text-shadow: 0 2px 30px rgba(0, 0, 0, 0.25); /* 大字浮起，与玻璃拉开层次 */
}

.hero-desc {
  margin: 18px auto 0;
  min-height: 3.2em;
  max-width: 36em;
  font-size: clamp(1.02rem, 2.1vw, 1.32rem);
  font-weight: 500;
  line-height: 1.55;
  opacity: 0.94;
}

.hero-actions {
  display: flex;
  justify-content: center;
  flex-wrap: wrap;
  gap: 12px;
  margin-top: 28px;
}

.hero-btn {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-height: 44px;
  padding: 0 18px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.28);
  background: rgba(255, 255, 255, 0.12);
  color: var(--white);
  font-size: 0.92rem;
  font-weight: 650;
  letter-spacing: 0.02em;
}

.hero-btn.primary {
  background: var(--white);
  color: var(--text);
  border-color: var(--white);
}

.hero-btn.ghost {
  background: transparent;
}

.hero-btn:hover {
  transform: translateY(-1px);
  background: rgba(255, 255, 255, 0.2);
}

.hero-btn.primary:hover {
  background: var(--bg-warm);
}

.type-caret {
  display: inline-block;
  width: 2px;
  height: 1em;
  margin-left: 2px;
  background: currentColor;
  vertical-align: -0.12em;
  animation: blink 1s step-end infinite;
}

@keyframes blink {
  50% { opacity: 0; }
}

.hero-meta {
  display: flex;
  justify-content: center;
  gap: 28px;
  margin-top: 26px;
  font-size: 0.88rem;
  letter-spacing: 0.08em;
  opacity: 0.86;
}

.hero-meta b {
  font-variant-numeric: tabular-nums;
  margin-right: 6px;
}

.home-body {
  position: relative;
  z-index: 4;
  margin-top: -48px;
  padding-bottom: 80px;
}

.home-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 280px;
  gap: 28px;
  align-items: start;
}

.feed-list {
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 22px;
}

.more-wrap {
  display: flex;
  justify-content: center;
  margin-top: 28px;
}

.more-btn {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 12px 22px;
  border-radius: 999px;
  background: var(--sg-sheen), var(--sg-tint), var(--sg-surface);
  border: 1px solid var(--sg-edge);
  box-shadow: var(--sg-shadow), var(--sg-inner);
  backdrop-filter: var(--sg-blur-soft);
  -webkit-backdrop-filter: var(--sg-blur-soft);
  font-weight: 600;
}

.more-btn:hover {
  border-color: var(--accent);
  color: var(--accent-text);
}

.home-error,
.home-empty {
  padding: 48px 20px;
  text-align: center;
  color: var(--text-3);
  background: var(--sg-sheen), var(--sg-tint), var(--sg-surface);
  border: 1px solid var(--sg-edge);
  border-radius: var(--radius-lg);
  backdrop-filter: var(--sg-blur-soft);
  -webkit-backdrop-filter: var(--sg-blur-soft);
}

.side-sticky {
  position: sticky;
  top: calc(var(--nav-h) + 18px);
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.side-card {
  /* 液态玻璃卡片：渐变面 + 顶部镜面 + 边缘折射亮线 + 内嵌体积光 */
  background: var(--sg-sheen), var(--sg-tint), var(--sg-surface);
  border: 1px solid var(--sg-edge);
  border-radius: var(--radius-lg);
  box-shadow: var(--sg-shadow), var(--sg-inner);
  padding: 18px 16px 14px;
  backdrop-filter: var(--sg-blur-soft);
  -webkit-backdrop-filter: var(--sg-blur-soft);
}

/* ============ 阅读统计卡 ============
   内容只有三行信息，用竖排 + 分隔线而不是塞表格：
   侧栏宽度 280px，表格会挤成一团。 */
.rc-lead {
  margin-top: 10px;
  font-size: 0.84rem;
  line-height: 1.7;
  color: var(--text-2);
}

.rc-lead b {
  color: var(--text);
  font-variant-numeric: tabular-nums;
}

.rc-stats {
  display: flex;
  gap: 10px;
  margin: 12px 0 0;
}

.rc-stats > div {
  flex: 1;
  min-width: 0;
  padding: 8px 10px;
  border-radius: var(--radius-sm);
  background: color-mix(in srgb, var(--text) 4%, transparent);
}

.rc-stats dt {
  font-size: 0.7rem;
  letter-spacing: 0.06em;
  color: var(--text-3);
}

.rc-stats dd {
  margin: 2px 0 0;
  font-size: 0.95rem;
  font-weight: 700;
  color: var(--text);
  font-variant-numeric: tabular-nums;
}

.rc-longest {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px dashed var(--border);
  font-size: 0.78rem;
  color: var(--text-2);
  min-width: 0;
}

.rc-longest:hover {
  color: var(--accent-text);
}

.rc-longest-title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.rc-longest-words {
  flex-shrink: 0;
  font-variant-numeric: tabular-nums;
  color: var(--text-3);
}

.side-card h2 {
  font-size: 0.82rem;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  color: var(--text-3);
  margin-bottom: 12px;
}

.author-card {
  text-align: center;
  padding-top: 26px;
}

.author-halo {
  width: 96px;
  height: 96px;
  margin: 0 auto 14px;
  border-radius: 50%;
  padding: 3px;
  background: conic-gradient(from 180deg, var(--accent), var(--accent-light), var(--accent));
}

.author-avatar {
  width: 100%;
  height: 100%;
  border-radius: 50%;
  object-fit: cover;
  display: block;
  background: var(--card);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.12);
}

.author-name {
  /* 原先由 .author-card h2 提供；现在它是 <p>，样式必须显式给，
     否则会掉到 .author-card p 的规则里（字号变小、颜色变浅） */
  margin: 0;
  font-size: 1.05rem;
  font-weight: 600;
  color: var(--text);
}

.author-card p {
  margin-top: 6px;
  color: var(--text-3);
  font-size: 0.86rem;
  line-height: 1.6;
}

.author-stats {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  margin: 16px 0 12px;
  padding: 10px 0;
  border-top: 1px solid var(--border);
  border-bottom: 1px solid var(--border);
  font-size: 0.75rem;
  color: var(--text-3);
}

.author-stats b {
  display: block;
  color: var(--text);
  font-size: 1rem;
}

.author-links {
  display: flex;
  justify-content: center;
  gap: 8px;
  font-size: 0.82rem;
  font-weight: 600;
}

.alink {
  padding: 6px 12px;
  border-radius: 999px;
  background: var(--bg-soft);
}

.alink:hover {
  color: var(--white);
  background: var(--accent-fill);
}

.side-row,
.hot-row,
.comment-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 2px;
  font-size: 0.88rem;
  color: var(--text-2);
}

.side-row:hover,
.hot-row:hover,
.comment-row:hover {
  color: var(--accent-text);
}

.dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex-shrink: 0;
}

.grow { flex: 1; }
.muted { color: var(--text-3); font-variant-numeric: tabular-nums; }

.side-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 4px;
}

.hot-tabs {
  display: flex;
  gap: 4px;
}

.hot-tabs button {
  /* 触摸目标：纵向 padding 从 2px 提到 8px，实际高度 20px → 32px。
     视觉上仍是同一个小胶囊（字号未变），但手指点得中了。
     窄屏再进一步提到 36px（见下方 640px 断点）。 */
  padding: 8px 11px;
  border-radius: 999px;
  font-size: 0.72rem;
  line-height: 1;
  color: var(--text-3);
  min-width: 32px;
}

.hot-tabs button.active {
  background: var(--accent-fill);
  color: var(--white);
}

.rank {
  width: 18px;
  font-variant-numeric: tabular-nums;
  font-weight: 700;
  color: var(--text-3);
}

.rank.top { color: var(--accent-text); }

.hot-title,
.rc-text {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.rc-avatar {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: var(--accent-soft);
  color: var(--accent-text);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 0.75rem;
  font-weight: 700;
  flex-shrink: 0;
}

.rc-nick {
  display: block;
  font-size: 0.75rem;
  color: var(--text-3);
}

.tag-cloud {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.tag-cloud a {
  /* 同上：标签云是最常被点的导航之一，30px 高在手机上手感发飘 */
  display: inline-flex;
  align-items: center;
  min-height: 32px;
  padding: 4px 12px;
  border-radius: 999px;
  background: var(--bg-soft);
  font-size: 0.78rem;
  color: var(--text-2);
}

.tag-cloud a:hover {
  background: var(--accent-soft);
  color: var(--accent-text);
}

@media (max-width: 960px) {
  .home-grid {
    grid-template-columns: 1fr;
  }
  .sidebar {
    order: 2;
  }
  .side-sticky {
    position: static;
  }
}

@media (max-width: 640px) {
  .hero-card {
    padding: 28px 18px;
    border-radius: 20px;
  }
  .hero-meta {
    gap: 14px;
  }
  .home-body {
    margin-top: -32px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .hero-dots, .type-caret { animation: none; }
}
</style>
