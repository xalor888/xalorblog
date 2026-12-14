<template>
  <div class="home-page">
    <div class="home-container">
      <!-- ============ 首屏名片 ============
           浅色实底大卡：左侧头像与身份，右侧状态与统计。
           不再用圆环/玻璃堆叠——信息先于材质。 -->
      <section class="profile-card" aria-label="个人名片">
        <div class="profile-main">
          <div class="profile-avatar-wrap">
            <img class="hero-avatar" :src="avatar" :alt="siteName" width="140" height="140" loading="eager" fetchpriority="high" decoding="async" />
            <span class="hero-status" :class="statusClass" :title="statusText"></span>
          </div>

          <div class="profile-copy">
            <p class="hero-kicker">{{ hero.greeting || "Hi, I'm" }}</p>
            <h1 class="hero-title">{{ siteName }}</h1>
            <p v-if="hero.role" class="hero-role">{{ hero.role }}</p>
            <p class="hero-quote">{{ hero.quote || siteDesc }}</p>

            <div class="hero-actions">
              <a v-if="social.github" class="hero-btn primary" :href="social.github" target="_blank" rel="noopener noreferrer">
                <XIcon name="Github" :size="16" /> GitHub
              </a>
              <a v-if="social.email" class="hero-btn" :href="`mailto:${social.email}`">
                <XIcon name="Mail" :size="16" /> 邮箱
              </a>
              <a v-for="s in social.extra" :key="s.url" class="hero-btn" :href="s.url" target="_blank" rel="noopener noreferrer">
                <XIcon name="Link2" :size="15" /> {{ s.label }}
              </a>
              <a class="hero-btn ghost" :href="blogUrl('articles')">
                阅读文章 <XIcon name="ArrowUpRight" :size="14" />
              </a>
            </div>
          </div>
        </div>

        <aside class="profile-side" aria-label="当前状态">
          <p class="side-label">CURRENTLY</p>
          <p class="profile-live">
            <span class="live-dot" :class="statusClass" aria-hidden="true"></span>
            <span>{{ statusText }}</span>
            <span v-if="runningDays" class="profile-days num" :title="sinceHint">{{ runningDays }} DAYS</span>
          </p>

          <!-- 加载失败时不要显示「0 文章 0 手记」：那看起来像真实数据，会误导访客 -->
          <dl v-if="!home.failed" class="profile-stats">
            <div>
              <dt>文章</dt>
              <dd class="num">{{ stats.article_count || 0 }}</dd>
            </div>
            <div>
              <dt>手记</dt>
              <dd class="num">{{ stats.note_count || 0 }}</dd>
            </div>
            <div>
              <dt>运行</dt>
              <dd class="num">{{ runningDays || 0 }}</dd>
            </div>
          </dl>
          <button v-else class="hero-retry" @click="retry">
            <XIcon name="RefreshCw" :size="14" /> 内容加载失败，点击重试
          </button>

          <p class="profile-note">记录手记、日常和朋友。慢一点写，认真一点生活。</p>
        </aside>
      </section>

      <div class="home-columns">
        <div class="home-main-col">
      <!-- ============ 最近手记 ============ -->
      <section class="block notes-block">
        <header class="block-head">
          <div class="block-title">
            <p class="eyebrow">JOURNAL</p>
            <h2><XIcon name="MessageCircleHeart" :size="16" /> 最近手记</h2>
          </div>
          <router-link to="/notes" class="block-more">全部 <XIcon name="ArrowRight" :size="13" /></router-link>
        </header>

        <div v-if="notesLoading" class="skeleton-list">
          <div v-for="i in 6" :key="i" class="skeleton"></div>
        </div>
        <div v-else-if="notesFailed" class="notes-error" role="alert">
          <p>手记加载失败，可能是网络波动或服务暂时不可用</p>
          <button class="hero-retry" type="button" :disabled="notesLoading" @click="retryNotes">
            <XIcon name="RefreshCw" :size="14" /> 重试
          </button>
        </div>
        <div v-else-if="notes.length" class="note-list timeline">
          <div v-for="n in notes" :key="n.id" class="timeline-item">
            <div class="timeline-rail" aria-hidden="true">
              <span class="timeline-dot"></span>
              <time :datetime="n.published_at">{{ formatDate(n.published_at) }}</time>
            </div>
            <NoteCard
              :note="n"
              :avatar="avatar"
              :author-name="siteName"
              :like-action="onLike"
            />
          </div>
        </div>
        <p v-else class="empty">还没有手记，等待第一条 ✍️</p>
      </section>

      <!-- ============ 最近文章 ============ -->
      <section v-if="recentPosts.length" class="block posts-block">
        <header class="block-head">
          <div class="block-title">
            <p class="eyebrow">WRITING</p>
            <h2><XIcon name="FileText" :size="16" /> 最近文章</h2>
          </div>
          <a class="block-more" :href="blogUrl('articles')">全部 <XIcon name="ArrowRight" :size="13" /></a>
        </header>
        <ul class="post-list">
          <li v-for="(p, i) in recentPosts" :key="p.id">
            <a class="post-item" :href="blogUrl(`article/${p.slug}`)">
              <span class="post-index num">{{ String(i + 1).padStart(2, '0') }}</span>
              <div class="post-main">
                <span class="post-title">{{ p.title }}</span>
                <span v-if="p.summary" class="post-summary">{{ p.summary }}</span>
                <span class="post-meta">
                  <time :datetime="p.published_at">{{ formatDate(p.published_at) }}</time>
                  <span class="post-read">≈ {{ readingOf(p) }} 分钟</span>
                </span>
              </div>
              <img v-if="p.cover" class="post-cover" :src="p.cover" alt="" width="52" height="38" loading="lazy" decoding="async" />
            </a>
          </li>
        </ul>
      </section>
        </div>

      <!-- ============ 友链 + 关于 ============ -->
      <aside class="home-side-col">
      <div class="duo" :class="{ single: !links.length }">
        <section v-if="links.length" class="block links-block">
          <header class="block-head">
            <div class="block-title">
              <p class="eyebrow">FRIENDS</p>
              <h2><XIcon name="Link2" :size="16" /> 朋友们</h2>
            </div>
            <a class="block-more" :href="blogUrl('links')">更多 <XIcon name="ArrowRight" :size="13" /></a>
          </header>
          <div class="link-grid">
            <a v-for="l in links" :key="l.id" class="link-item" :href="l.url" target="_blank" rel="noopener noreferrer" :title="l.description">
              <img v-if="l.avatar" class="link-avatar" :src="l.avatar" alt="" width="20" height="20" loading="lazy" decoding="async" />
              <span v-else class="link-avatar fallback">{{ (l.name || '?').slice(0, 1) }}</span>
              <span class="link-copy">
                <span class="link-name">{{ l.name }}</span>
                <span v-if="l.description" class="link-desc">{{ l.description }}</span>
              </span>
              <XIcon class="link-arrow" name="ArrowUpRight" :size="13" />
            </a>
          </div>
        </section>

        <section class="block about-block">
          <header class="block-head">
            <div class="block-title">
              <p class="eyebrow">ABOUT</p>
              <h2><XIcon name="User" :size="16" /> 关于我</h2>
            </div>
            <a class="block-more" :href="blogUrl('about')">详情 <XIcon name="ArrowRight" :size="13" /></a>
          </header>
          <p class="about-text">{{ aboutText }}</p>
        </section>
      </div>
      </aside>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, ref, watchEffect } from 'vue';
import XIcon from '@/components/ui/XIcon.vue';
import NoteCard from '@/components/home/NoteCard.vue';
import { useHomeStore } from '@/stores/home';
import { noteApi } from '@/api';
import { blogUrl } from '@/utils/siteLinks';
import { articleReadingMinutes, formatDate } from '@/utils/format';
import { applyPageMeta } from '@/utils/pageMeta';

const home = useHomeStore();
const notes = ref([]);
const notesLoading = ref(true);
const notesFailed = ref(false);

const siteName = computed(() => home.summary?.site_name || 'Xalor');
const siteDesc = computed(() => home.summary?.site_desc || '手记、日常和朋友');
const avatar = computed(() => home.summary?.avatar || '/logo-256.webp');
const hero = computed(() => home.summary?.hero || {});
// 服务端保存时已用 safeUrl 清洗过，这里再过滤一次协议：
// 万一设置表被直接改写，javascript:/data: 会随 <a href> 进入 DOM（纵深防御，成本两行）
const social = computed(() => {
  const raw = home.summary?.social || {};
  const extra = (Array.isArray(raw.extra) ? raw.extra : [])
    .filter((it) => it && /^https?:\/\//i.test(String(it.url || '')))
    .map((it) => ({ label: String(it.label || ''), url: String(it.url) }));
  return { ...raw, extra };
});
const stats = computed(() => home.summary?.stats || {});
const runningDays = computed(() => home.summary?.running_days || 0);
/* 起算日是后台 `home_since_date`（默认 2024-01-01），由服务端算出 running_days 再下发 */
const sinceHint = computed(() => {
  const d = home.summary?.since_date;
  return d ? `自 ${d} 起算的站点运行天数` : '站点运行天数';
});
const aboutExcerpt = computed(() => home.summary?.about_excerpt || '');
// 「加载失败」和「后台还没填」是两回事，不能都显示成「还没有填写关于内容」
const aboutText = computed(() => {
  if (home.failed) return '内容加载失败，请点击上方重试。';
  return aboutExcerpt.value || '还没有填写关于内容。';
});
const links = computed(() => home.summary?.links || []);
const recentPosts = computed(() => home.summary?.recent_posts || []);
/** 列表接口不返回正文时按摘要估算，卡片上用 ≈ 明示（见 utils/format）。 */
function readingOf(article) {
  return articleReadingMinutes(article);
}

const STATUS = {
  online: { cls: 'online', text: '在线' },
  busy: { cls: 'busy', text: '忙碌' },
  away: { cls: 'away', text: '离开' },
  offline: { cls: 'offline', text: '离线' },
};
const statusClass = computed(() => `is-${(STATUS[hero.value.status] || STATUS.online).cls}`);
const statusText = computed(() => (STATUS[hero.value.status] || STATUS.online).text);

async function loadNotes() {
  notesLoading.value = true;
  notesFailed.value = false;
  try {
    // 首屏手记直接吃免票摘要里的 recent_notes（与 rss.xml 同一批公开字段）。
    // 原先这里要等 PoW 取票后再跨洋拉一次 /api/notes，首访因此多出一次往返；
    // 摘要已经拿到就先渲染，摘要里没有时才回退到票据接口。
    const fromSummary = home.summary?.recent_notes;
    if (Array.isArray(fromSummary)) {
      notes.value = fromSummary;
      return;
    }
    const data = await noteApi.list({ page: 1, pageSize: 6 });
    notes.value = data?.list || [];
  } catch (e) {
    notesFailed.value = true;
  } finally {
    notesLoading.value = false;
  }
}

/** 交给 NoteCard 调用：抛出异常即表示失败，卡片据此不标记「已赞」 */
async function onLike(note) {
  const data = await noteApi.like(note.id);
  note.likes = data?.likes ?? note.likes;
}

async function retry() {
  await home.load(true);
  loadNotes();
}

/** 只重试手记区块：名片已经成功时不该整页重取 */
function retryNotes() {
  loadNotes();
}


/**
 * 个人主页首页的 meta。
 *
 * 这个入口原先连 document.title 都没设，标签页靠 home.html 那句静态标题，
 * og:image / canonical 全缺 —— 主页是整个站点最可能被直接分享的地址之一。
 * 标题就是主页本身，所以不重复传 title（避免「X · X」）。
 */
watchEffect(() => {
  const st = home.summary || {};
  const siteName = st.site_name || 'Xalor 的个人主页';
  document.title = siteName;
  applyPageMeta({
    description: st.site_desc || '',
    path: '/',
    site: { settings: { site_name: siteName } },
  });
});
onMounted(async () => {
  // 先拿免票摘要：首屏手记就藏在它的 recent_notes 里，
  // 摘要到手即渲染，不再等 PoW 票据。
  await home.load();
  loadNotes();
});
</script>

<style scoped>
/* ============================================================================
   个人主页 · 圆环名片
   ----------------------------------------------------------------------------
   不再沿用博客那套「通栏大图 + 深色玻璃板」—— 那是博客的语言，搬到这里只是
   把同一个版式再做一遍。这一版只用**一圈玻璃环**：头像在环心，信息落在环下，
   整页没有一块压在图上的深色底板。

   环的做法：`padding: 18px` + 两层 mask（content-box ⊕ border-box）挖出环带，
   `border-radius: 50%` 让它天然是圆的；环上同时开 `backdrop-filter`，
   所以环带里的背景是被折射/模糊过的，而不是涂一层白。
   ============================================================================ */

.home-page {
  width: 100%;
  position: relative;
  /* 底部浮钮 / 环上的微光都用绝对定位，窄屏时别让它们把页面撑出横向滚动 */
  max-width: 100vw;
  overflow-x: clip;
}

/* ============ 名片 ============ */
.hero-zone {
  text-align: center;
  padding: 10px 0 4px;
}

.orbit {
  position: relative;
  width: 240px;
  height: 240px;
  margin: 2px auto 8px;
}

/* 环带本体：玻璃材质 + 亮边，挖空环心 */
.orbit-ring,
.orbit-sheen {
  position: absolute;
  inset: 0;
  border-radius: 50%;
  padding: 16px;
  -webkit-mask: linear-gradient(var(--white) 0 0) content-box, linear-gradient(var(--white) 0 0);
  -webkit-mask-composite: xor;
  mask-composite: exclude;
}

.orbit-ring {
  /* 背后是一张很浅的纸，纯白玻璃几乎看不见 —— 这里把面加一点色温与描边，
     环才有「一圈实体」的边界，而不是一团雾。 */
  background: var(--sg-sheen), var(--sg-tint), var(--sg-surface),
    color-mix(in srgb, var(--accent) 7%, transparent);
  border: 1px solid var(--sg-edge);
  box-shadow: var(--sg-inner), 0 18px 44px rgba(26, 24, 20, 0.10);
  backdrop-filter: var(--sg-blur-soft);
  -webkit-backdrop-filter: var(--sg-blur-soft);
}

/* 折射（Chromium）：`useLens` 判定引擎后才写 data-lens；
   Safari / Firefox 上它永远不在，看到的就是上面那条普通雾面环。 */
.orbit-ring[data-lens] {
  backdrop-filter: var(--lens-chain, var(--sg-blur-soft));
  -webkit-backdrop-filter: var(--lens-chain, var(--sg-blur-soft));
}

/* 强调色弧：环外 6px 处一条 2px 宽的弧，占圆周约 26%，缓慢自转 */
.orbit-arc {
  position: absolute;
  inset: -8px;
  border-radius: 50%;
  padding: 2px;
  -webkit-mask: linear-gradient(var(--white) 0 0) content-box, linear-gradient(var(--white) 0 0);
  -webkit-mask-composite: xor;
  mask-composite: exclude;
  background: conic-gradient(
    from 0deg,
    color-mix(in srgb, var(--accent) 85%, transparent) 0deg,
    color-mix(in srgb, var(--accent) 0%, transparent) 92deg,
    transparent 360deg
  );
  animation: orbit-spin 18s linear infinite;
  pointer-events: none;
}
@media (prefers-reduced-motion: reduce) {
  .orbit-arc { animation: none; }
}

/* 环上一道缓慢绕行的镜面高光 —— 「液态」的那口气，只画在环带上 */
.orbit-sheen {
  background: conic-gradient(
    from 0deg,
    rgba(255, 255, 255, 0) 0deg,
    rgba(255, 255, 255, 0.55) 54deg,
    rgba(255, 255, 255, 0) 128deg,
    rgba(255, 255, 255, 0) 250deg,
    rgba(255, 255, 255, 0.3) 310deg,
    rgba(255, 255, 255, 0) 360deg
  );
  animation: orbit-spin 14s linear infinite;
  pointer-events: none;
}
@keyframes orbit-spin {
  to { transform: rotate(360deg); }
}
@media (prefers-reduced-motion: reduce) {
  .orbit-sheen { animation: none; }
}

/* 环心：头像 + 状态点 */
.orbit-core {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
}
.hero-avatar {
  width: 140px;
  height: 140px;
  border-radius: 50%;
  object-fit: cover;
  border: 1px solid var(--line);
  background: var(--card);
  box-shadow:
    0 14px 34px rgba(26, 24, 20, 0.16),
    0 0 0 1px color-mix(in srgb, var(--card) 90%, transparent);
}
.hero-status {
  position: absolute;
  right: 44px;
  bottom: 48px;
  width: 15px;
  height: 15px;
  border-radius: 50%;
  border: 2px solid var(--card);
}
.hero-status.is-online { background: var(--status-online); }
.hero-status.is-busy { background: var(--status-busy); }
.hero-status.is-away { background: var(--status-away); }
.hero-status.is-offline { background: var(--status-offline); }

.hero-kicker {
  margin: 10px 0 0;
  font-size: 11.5px;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  color: var(--text-3);
  font-family: var(--font-mono);
}
.hero-title {
  margin: 4px 0 2px;
  font-size: clamp(1.6rem, 4vw, 2.05rem);
  font-weight: 700;
  letter-spacing: -0.02em;
  line-height: 1.25;
  color: var(--text);
}
.hero-role {
  margin: 0;
  font-size: 13px;
  letter-spacing: 0.02em;
  color: var(--accent-text);
}
.hero-quote {
  margin: 8px auto 0;
  max-width: 24em;
  font-size: 14px;
  line-height: 1.75;
  color: var(--text-2);
}
/* 站名/身份/签名都是后台自由文本：一个 120 字不带空格的串必须能断行 */
.hero-title,
.hero-role,
.hero-quote {
  overflow-wrap: anywhere;
}

.hero-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px;
  margin-top: 14px;
}
.hero-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 36px;
  padding: 7px 14px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: var(--card);
  color: var(--text-2);
  font-size: 13px;
  text-decoration: none;
  transition: background var(--dur) var(--ease), border-color var(--dur) var(--ease),
    transform var(--dur) var(--ease);
}
.hero-btn:hover {
  background: var(--accent-soft);
  border-color: var(--accent);
  color: var(--accent-text);
  transform: translateY(-1px);
}
.hero-btn.primary {
  background: var(--accent-fill);
  border-color: transparent;
  color: var(--accent-contrast);
}
.hero-btn.primary:hover { color: var(--accent-contrast); }
.hero-btn.ghost { background: transparent; }
.hero-btn.ghost:hover { background: var(--accent-soft); }

.hero-retry {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-top: 16px;
  padding: 7px 14px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: var(--card);
  color: var(--text-2);
  font-family: inherit;
  font-size: 12.5px;
  cursor: pointer;
}
.hero-retry:hover { border-color: var(--accent); color: var(--accent-text); }

/* 统计：每个数字放进一枚小圆环里，和上面的环呼应 */
.hero-meta {
  display: flex;
  justify-content: center;
  gap: 16px;
  margin-top: 14px;
  font-size: 12.5px;
  color: var(--text-3);
}
.hero-meta span {
  display: inline-flex;
  align-items: center;
  gap: 7px;
}
.hero-meta b {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border-radius: 50%;
  background: var(--sg-sheen), var(--sg-surface);
  border: 1px solid var(--sg-hairline);
  box-shadow: var(--sg-inner);
  color: var(--text);
  font-size: 12px;
  font-weight: 650;
  font-variant-numeric: tabular-nums;
}

/* ============ 版块：内容层用实色卡片，不用玻璃 ============ */
.block {
  margin-top: 12px;
  padding: 13px;
  border-radius: var(--radius);
  border: 1px solid var(--border);
  background: var(--card);
  box-shadow: var(--shadow-1);
}
.block-head {
  display: flex;
  align-items: center;
  gap: 9px;
  margin-bottom: 8px;
}
.block-head h2 {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  margin: 0;
  font-size: 15px;
  font-weight: 650;
  letter-spacing: -0.01em;
  color: var(--text);
}
.block-head h2 :deep(svg) { color: var(--accent-text); }
.block-more {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  /* 触摸目标：原来 42×23，手指点「全部 / 更多 / 详情」经常落空。
     视觉上字号不变，靠 min-height + 负 margin 把可点区域撑到 40px，
     不改变这一行的排版节奏。 */
  min-height: 40px;
  margin-top: -8px;
  margin-bottom: -8px;
  padding: 0 2px;
  font-size: 12.5px;
  color: var(--text-3);
  text-decoration: none;
  transition: color var(--dur) var(--ease);
}
.block-more:hover { color: var(--accent-text); }

.note-list,
.skeleton-list {
  display: grid;
  gap: 8px;
  /* 明确三档而不是 auto-fill：1024 下 auto-fill 会排成三列、每列只有 309px，
     正文挤成窄条；这里 1024 仍两列（约 480px），≥1100 的三列只给宽屏。 */
  grid-template-columns: minmax(0, 1fr);
  max-width: 560px;
  margin-inline: auto;
}
/* 740 而不是 720：720 下两列每列只有 319px，比手机单列还窄一截；
   740 起每列约 331px，宽度不再往回缩。 */
@media (min-width: 740px) {
  .note-list,
  .skeleton-list {
    max-width: none;
    margin-inline: 0;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
@media (min-width: 1100px) {
  .note-list,
  .skeleton-list { grid-template-columns: repeat(3, minmax(0, 1fr)); }
}
/* 条数不足时不要留空列：1 条只占一列、2 条各占一半。
   实测 1440px 下只有 1 条手记时，三列网格把它塞进第一格，
   右侧空出两列（约 700px 的空白），看起来像内容没加载完。 */
@media (min-width: 740px) {
  /* 单条时铺满区块：NoteCard 的 flat 模式会把它排成一行（作者|摘要|封面|操作），
     横向铺满不会留出大块空白，也不会有「框套框」。 */
  .note-list.single {
    grid-template-columns: minmax(0, 1fr);
  }
  .note-list.double { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
.skeleton {
  height: 128px;
  border-radius: var(--radius-sm);
  background: linear-gradient(90deg, var(--bg-soft) 25%, var(--card) 50%, var(--bg-soft) 75%);
  background-size: 200% 100%;
  animation: shimmer 1.4s linear infinite;
}
@keyframes shimmer {
  from { background-position: 200% 0; }
  to { background-position: -200% 0; }
}
.notes-error {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  /* 一条两行的提示不需要铺满 1120px 的版面：收窄到正文阅读宽度并居中，
     否则空态本身又变成一块「大框」。 */
  max-width: 560px;
  margin-inline: auto;
  padding: 22px 16px;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--card);
  justify-content: center;
}
.notes-error p { margin: 0; font-size: 13px; color: var(--text-2); }
.notes-error .hero-retry { margin-top: 2px; }

.empty {
  margin: 0;
  max-width: 560px;
  margin-inline: auto;
  padding: 24px 16px;
  text-align: center;
  font-size: 13px;
  color: var(--text-3);
  border: 1px dashed var(--line);
  border-radius: 14px;
  display: flex;
  align-items: center;
  justify-content: center;
}

/* ============ 文章列表：行在卡片里，所以行本身不再叠一层框 ============ */
.post-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 4px;
  /* 一定要显式给列：grid 的隐式列是 `auto`，会被标题的 max-content 撑开，
     390 宽的屏上曾经把行撑到 562（整页横向溢出 187px、标题被切在屏幕外）。
     minmax(0, 1fr) 才允许行比内容窄，`text-overflow: ellipsis` 这时才生效。 */
  grid-template-columns: minmax(0, 1fr);
}
.post-item {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 12px;
  border-radius: 12px;
  background: color-mix(in srgb, var(--text) 3.5%, transparent);
  text-decoration: none;
  color: inherit;
  transition: background var(--dur) var(--ease), transform var(--dur) var(--ease);
}
.post-item:hover {
  background: var(--accent-soft);
  transform: translateX(2px);
}
.post-main { min-width: 0; flex: 1; display: flex; flex-direction: column; gap: 2px; }
.post-title {
  font-size: 14px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.post-summary {
  font-size: 12px;
  color: var(--text-3);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.post-time {
  font-size: 12px;
  color: var(--text-3);
  flex-shrink: 0;
}
.post-cover {
  width: 52px;
  height: 38px;
  border-radius: 10px;
  object-fit: cover;
  flex-shrink: 0;
}

/* ============ 友链 / 关于 ============ */
.duo {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
  margin-top: 12px;
}
.duo > .block { margin-top: 0; }
/* 没有友链时只剩「关于」一张卡：单列铺满，否则右半边留一大块空白 */
.duo.single { grid-template-columns: 1fr; }
.link-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(118px, 1fr));
  gap: 6px;
}
.link-item {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 38px;
  padding: 6px 10px;
  border-radius: 10px;
  background: color-mix(in srgb, var(--text) 3.5%, transparent);
  text-decoration: none;
  color: var(--text-2);
  font-size: 12.5px;
  transition: background var(--dur) var(--ease), color var(--dur) var(--ease);
}
.link-item:hover { background: var(--accent-soft); color: var(--accent-text); }
.link-avatar {
  width: 20px;
  height: 20px;
  border-radius: 50%;
  object-fit: cover;
  flex-shrink: 0;
}
.link-avatar.fallback {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: var(--accent-soft);
  color: var(--accent-text);
  font-size: 11px;
  font-weight: 700;
}
.link-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.about-text {
  margin: 0;
  padding: 12px 14px;
  border-radius: 12px;
  background: color-mix(in srgb, var(--text) 3.5%, transparent);
  font-size: 13px;
  line-height: 1.8;
  color: var(--text-2);
}

/* ============ 窄屏：环收小一档，其余照旧 ============ */
@media (min-width: 960px) {
  .post-list {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .post-list { gap: 6px; }
}

/* 手机单列只留三格骨架，六格会先撑出一屏空白再被内容替换 */
@media (max-width: 739px) {
  .skeleton-list > :nth-child(n + 4) { display: none; }
}

@media (max-width: 900px) {
  .orbit { width: 208px; height: 208px; }
  .orbit-ring, .orbit-sheen { padding: 14px; }
  .hero-avatar { width: 124px; height: 124px; }
  .hero-status { right: 42px; bottom: 46px; }
  .hero-zone { padding-top: 2px; }
}

@media (max-width: 640px) {
  /* 手机上首屏的任务是「让人尽快看到第一条手记」。
     原来环 + 签名 + 按钮 + 统计一共占掉约 550px（900 高的屏要滚过半屏才见内容），
     这里把环收小一档、行距压紧，省出约 110px，第一条手记落进首屏。 */
  .orbit { width: 152px; height: 152px; margin-bottom: 4px; }
  .orbit-ring, .orbit-sheen { padding: 11px; }
  .hero-avatar {
    width: 90px;
    height: 90px;
    box-shadow:
      0 8px 20px rgba(26, 24, 20, 0.14),
      0 0 0 6px color-mix(in srgb, var(--card) 55%, transparent);
  }
  .hero-status { right: 32px; bottom: 34px; width: 13px; height: 13px; }
  .hero-kicker { margin-top: 6px; font-size: 10.5px; }
  .hero-title { font-size: 1.5rem; }
  .hero-role { font-size: 12.5px; }
  .hero-quote { margin-top: 6px; font-size: 13px; line-height: 1.65; }
  .hero-actions { margin-top: 10px; gap: 7px; }
  .hero-btn { min-height: 34px; padding: 6px 12px; font-size: 12.5px; }
  .hero-meta { margin-top: 10px; gap: 12px; font-size: 12px; }
  .hero-meta b { width: 28px; height: 28px; font-size: 11.5px; }
  .block { padding: 12px; margin-top: 10px; }
  .duo { grid-template-columns: 1fr; }
  .post-cover { display: none; }
}
</style>

<style scoped>
/* ============================================================================
   个人主页 · 浅色编辑式名片
   ----------------------------------------------------------------------------
   首屏是一张「名片 + 状态栏」的大圆角卡；手记用时间线，文章用索引行，
   友链与关于落在右栏。所有材质都走 --ed-*，深色主题沿用同一套令牌。
   ============================================================================ */
.home-page {
  width: 100%;
  min-height: 100vh;
  padding: 14px 0 64px;
  background: var(--bg);
  overflow-x: clip;
}

.profile-card {
  display: grid;
  grid-template-columns: minmax(0, 1.48fr) minmax(276px, 0.52fr);
  gap: clamp(22px, 3.6vw, 42px);
  padding: clamp(22px, 3vw, 34px);
  border: 1px solid var(--ed-border);
  border-radius: clamp(26px, 3vw, 34px);
  background: var(--ed-card);
  box-shadow: var(--ed-shadow);
}

.profile-main {
  display: flex;
  align-items: center;
  gap: clamp(18px, 2.6vw, 28px);
  min-width: 0;
}

.profile-avatar-wrap {
  position: relative;
  flex-shrink: 0;
  padding: 6px;
  border: 1px solid var(--ed-border);
  border-radius: 50%;
  background: var(--ed-soft);
}

.hero-avatar {
  width: 104px;
  height: 104px;
  border-radius: 50%;
  object-fit: cover;
  background: var(--ed-card);
  box-shadow: none;
}

.hero-status {
  position: absolute;
  right: 8px;
  bottom: 8px;
  width: 15px;
  height: 15px;
  border-radius: 50%;
  border: 2px solid var(--ed-card);
}

.hero-status.is-online { background: var(--status-online); }
.hero-status.is-busy { background: var(--status-busy); }
.hero-status.is-away { background: var(--status-away); }
.hero-status.is-offline { background: var(--status-offline); }

.profile-copy {
  min-width: 0;
}

.hero-kicker {
  margin: 0 0 8px;
  font-family: var(--font-mono);
  font-size: 0.64rem;
  font-weight: 500;
  letter-spacing: 0.2em;
  text-transform: uppercase;
  color: var(--text-3);
}

.hero-title {
  margin: 0;
  font-size: clamp(2.2rem, 4.4vw, 3.3rem);
  font-weight: 750;
  letter-spacing: -0.05em;
  line-height: 1.02;
  color: var(--text);
  overflow-wrap: anywhere;
}

.hero-role {
  margin: 7px 0 0;
  font-size: 0.82rem;
  letter-spacing: 0.02em;
  color: var(--accent-text);
  overflow-wrap: anywhere;
}

.hero-quote {
  max-width: 33em;
  margin: 12px 0 0;
  font-size: 0.9rem;
  line-height: 1.75;
  color: var(--text-2);
  overflow-wrap: anywhere;
}

.hero-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-start;
  gap: 7px;
  margin-top: 18px;
}

.hero-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 38px;
  padding: 6px 13px;
  border: 1px solid var(--ed-border);
  border-radius: 999px;
  background: var(--ed-card);
  color: var(--text-2);
  font-size: 0.78rem;
  font-weight: 600;
  text-decoration: none;
  transition: color var(--dur) var(--ease), border-color var(--dur) var(--ease),
    background var(--dur) var(--ease), transform var(--dur) var(--ease);
}

.hero-btn:hover {
  transform: translateY(-1px);
  border-color: var(--ed-border-strong);
  background: var(--ed-soft);
  color: var(--accent-text);
}

.hero-btn.primary {
  border-color: transparent;
  background: var(--accent-fill);
  color: var(--accent-contrast);
}

.hero-btn.primary:hover {
  background: var(--accent-fill);
  color: var(--accent-contrast);
}

.hero-btn.ghost {
  background: transparent;
}

.profile-side {
  display: flex;
  flex-direction: column;
  min-width: 0;
  padding: 20px;
  border: 1px solid var(--ed-border);
  border-radius: 22px;
  background: var(--ed-soft);
}

.side-label {
  margin: 0;
  font-family: var(--font-mono);
  font-size: 0.6rem;
  letter-spacing: 0.18em;
  color: var(--text-3);
}

.profile-live {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 7px;
  margin: 11px 0 0;
  font-size: 0.8rem;
  font-weight: 600;
  color: var(--text);
}

.live-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex-shrink: 0;
}

.live-dot.is-online {
  background: var(--status-online);
  box-shadow: 0 0 0 4px color-mix(in srgb, var(--status-online) 16%, transparent);
}
.live-dot.is-busy { background: var(--status-busy); }
.live-dot.is-away { background: var(--status-away); }
.live-dot.is-offline { background: var(--status-offline); }

.profile-days {
  margin-left: auto;
  font-family: var(--font-mono);
  font-size: 0.62rem;
  letter-spacing: 0.08em;
  color: var(--text-3);
  white-space: nowrap;
}

.profile-stats {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
  margin: 18px 0 0;
  padding-top: 15px;
  border-top: 1px solid var(--ed-border);
}

.profile-stats > div {
  min-width: 0;
}

.profile-stats dt {
  font-size: 0.68rem;
  color: var(--text-3);
}

.profile-stats dd {
  margin: 3px 0 0;
  font-family: var(--font-mono);
  font-size: 1.45rem;
  font-weight: 500;
  line-height: 1.1;
  letter-spacing: -0.04em;
  color: var(--text);
  font-variant-numeric: tabular-nums;
}

.profile-note {
  margin: 17px 0 0;
  padding-top: 14px;
  border-top: 1px solid var(--ed-border);
  font-size: 0.74rem;
  line-height: 1.7;
  color: var(--text-3);
  overflow-wrap: anywhere;
}

.hero-retry {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  align-self: flex-start;
  margin-top: 16px;
  padding: 7px 12px;
  border: 1px solid var(--ed-border);
  border-radius: 999px;
  background: var(--ed-card);
  color: var(--text-2);
  font-size: 0.74rem;
  cursor: pointer;
}

.hero-retry:hover {
  border-color: var(--accent);
  color: var(--accent-text);
}

.home-columns {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 340px;
  gap: 18px;
  align-items: start;
  margin-top: 18px;
}

.home-main-col,
.home-side-col {
  display: flex;
  flex-direction: column;
  gap: 18px;
  min-width: 0;
}

.block {
  margin: 0;
  padding: clamp(16px, 2vw, 22px);
  border: 1px solid var(--ed-border);
  border-radius: var(--ed-radius);
  background: var(--ed-card);
  box-shadow: var(--ed-shadow);
}

.block-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 14px;
}

.block-title {
  min-width: 0;
}

.block-title .eyebrow {
  margin: 0 0 5px;
  font-family: var(--font-mono);
  font-size: 0.6rem;
  letter-spacing: 0.18em;
  color: var(--accent-text);
}

.block-head h2 {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  margin: 0;
  font-size: 1.02rem;
  font-weight: 700;
  letter-spacing: -0.02em;
  color: var(--text);
}

.block-head h2 :deep(svg) {
  color: var(--accent-text);
}

.block-more {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  flex-shrink: 0;
  min-height: 40px;
  padding: 0 2px;
  font-size: 0.72rem;
  color: var(--text-3);
  text-decoration: none;
  transition: color var(--dur) var(--ease);
}

.block-more:hover {
  color: var(--accent-text);
}

.note-list,
.skeleton-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.timeline-item {
  display: grid;
  grid-template-columns: 82px minmax(0, 1fr);
  gap: 14px;
  min-width: 0;
}

.timeline-rail {
  position: relative;
  padding: 12px 15px 0 0;
  border-right: 1px solid var(--ed-border);
  text-align: right;
}

.timeline-dot {
  position: absolute;
  top: 16px;
  right: -4px;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--accent);
  box-shadow: 0 0 0 4px var(--ed-accent-wash);
}

.timeline-rail time {
  font-family: var(--font-mono);
  font-size: 0.62rem;
  line-height: 1.5;
  color: var(--text-3);
  font-variant-numeric: tabular-nums;
}

.timeline-item :deep(.note-card) {
  min-width: 0;
  padding: 14px 16px 10px;
  border: 1px solid var(--ed-border);
  border-radius: 18px;
  background: var(--ed-card);
  box-shadow: none;
}

.timeline-item :deep(.note-card:hover) {
  transform: translateY(-2px);
  border-color: var(--ed-border-strong);
  box-shadow: var(--ed-shadow);
}

.timeline-item :deep(.nc-avatar) {
  width: 24px;
  height: 24px;
  border-radius: 50%;
  border-color: var(--ed-border);
}

.timeline-item :deep(.nc-mood) {
  background: var(--accent-soft);
  color: var(--accent-deep);
}

.timeline-item :deep(.nc-cover) {
  border-radius: 10px;
  border-color: var(--ed-border);
}

.skeleton {
  height: 118px;
  border-radius: 18px;
  background: linear-gradient(
    90deg,
    var(--ed-soft) 25%,
    var(--ed-card-soft) 50%,
    var(--ed-soft) 75%
  );
  background-size: 200% 100%;
  animation: shimmer 1.4s linear infinite;
}

@keyframes shimmer {
  from { background-position: 200% 0; }
  to { background-position: -200% 0; }
}

.notes-error {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  max-width: 560px;
  margin-inline: auto;
  padding: 24px 16px;
  border: 1px solid var(--ed-border);
  border-radius: 18px;
  background: var(--ed-soft);
}

.notes-error p {
  margin: 0;
  font-size: 0.8rem;
  color: var(--text-2);
}

.notes-error .hero-retry {
  margin-top: 2px;
}

.empty {
  display: flex;
  align-items: center;
  justify-content: center;
  max-width: 560px;
  margin: 0 auto;
  padding: 28px 16px;
  border: 1px dashed var(--ed-border);
  border-radius: 18px;
  text-align: center;
  font-size: 0.8rem;
  color: var(--text-3);
}

.post-list {
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 9px;
  margin: 0;
  padding: 0;
}

.post-item {
  display: grid;
  grid-template-columns: 30px minmax(0, 1fr) auto;
  align-items: center;
  gap: 12px;
  min-width: 0;
  padding: 12px 13px;
  border: 1px solid var(--ed-border);
  border-radius: 16px;
  background: var(--ed-soft);
  color: inherit;
  text-decoration: none;
  transition: border-color var(--dur) var(--ease), background var(--dur) var(--ease),
    transform var(--dur) var(--ease);
}

.post-item:hover {
  transform: translateX(2px);
  border-color: var(--ed-border-strong);
  background: var(--ed-card-soft);
}

.post-index {
  font-size: 0.7rem;
  color: var(--text-3);
}

.post-main {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.post-title {
  font-size: 0.9rem;
  font-weight: 650;
  line-height: 1.45;
  color: var(--text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.post-summary {
  font-size: 0.76rem;
  line-height: 1.55;
  color: var(--text-3);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  overflow-wrap: anywhere;
}

.post-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 9px;
  margin-top: 1px;
  font-family: var(--font-mono);
  font-size: 0.62rem;
  color: var(--text-3);
}

.post-cover {
  width: 56px;
  height: 42px;
  border-radius: 10px;
  object-fit: cover;
  border: 1px solid var(--ed-border);
}

.duo {
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.duo > .block {
  margin-top: 0;
}

.link-grid {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.link-item {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  min-height: 48px;
  padding: 8px 10px;
  border: 1px solid var(--ed-border);
  border-radius: 14px;
  background: var(--ed-soft);
  color: var(--text-2);
  text-decoration: none;
  transition: border-color var(--dur) var(--ease), background var(--dur) var(--ease);
}

.link-item:hover {
  border-color: var(--ed-border-strong);
  background: var(--ed-card-soft);
}

.link-avatar {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  object-fit: cover;
  flex-shrink: 0;
}

.link-avatar.fallback {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: var(--accent-soft);
  color: var(--accent-deep);
  font-size: 0.68rem;
  font-weight: 700;
}

.link-copy {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  flex: 1;
}

.link-name {
  font-size: 0.78rem;
  font-weight: 600;
  color: var(--text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.link-desc {
  font-size: 0.68rem;
  line-height: 1.45;
  color: var(--text-3);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.link-arrow {
  flex-shrink: 0;
  color: var(--text-3);
}

.about-text {
  margin: 0;
  padding: 14px;
  border: 1px solid var(--ed-border);
  border-radius: 14px;
  background: var(--ed-soft);
  font-size: 0.8rem;
  line-height: 1.8;
  color: var(--text-2);
  overflow-wrap: anywhere;
}

@media (max-width: 980px) {
  .profile-card {
    grid-template-columns: minmax(0, 1fr);
  }
  .profile-side {
    max-width: none;
  }
  .home-columns {
    grid-template-columns: minmax(0, 1fr);
  }
  .home-side-col .duo {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    align-items: start;
  }
  .home-side-col .duo.single {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (max-width: 640px) {
  .home-page {
    padding-top: 6px;
  }
  .profile-card {
    padding: 18px;
    border-radius: 24px;
    gap: 18px;
  }
  .profile-main {
    flex-direction: column;
    align-items: flex-start;
    gap: 15px;
  }
  .profile-avatar-wrap {
    padding: 5px;
  }
  .hero-avatar {
    width: 82px;
    height: 82px;
  }
  .hero-title {
    font-size: clamp(2rem, 10vw, 2.6rem);
  }
  .hero-quote {
    font-size: 0.86rem;
  }
  .profile-side {
    padding: 16px;
    border-radius: 18px;
  }
  .profile-stats dd {
    font-size: 1.25rem;
  }
  .home-columns {
    margin-top: 14px;
    gap: 14px;
  }
  .home-main-col,
  .home-side-col {
    gap: 14px;
  }
  .home-side-col .duo {
    display: flex;
  }
  .block {
    padding: 15px;
    border-radius: 20px;
  }
  .timeline-item {
    grid-template-columns: minmax(0, 1fr);
    gap: 7px;
  }
  .timeline-rail {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0 0 2px;
    border-right: 0;
    text-align: left;
  }
  .timeline-dot {
    position: static;
    flex-shrink: 0;
    box-shadow: 0 0 0 3px var(--ed-accent-wash);
  }
  .post-item {
    grid-template-columns: 24px minmax(0, 1fr);
    padding: 11px 12px;
  }
  .post-cover {
    display: none;
  }
  .post-title {
    font-size: 0.86rem;
  }
}
</style>
