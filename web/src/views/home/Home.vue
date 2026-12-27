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
   个人主页 · 暖纸刊物（无框套框、发丝分隔线、衬线展示字体）
   ============================================================================ */
.home-page {
  width: 100%;
  min-height: 100vh;
  padding: 20px 0 72px;
  overflow-x: clip;
}

/* ---------- 首屏名片 ---------- */
.profile-card {
  display: grid;
  grid-template-columns: minmax(0, 1.55fr) minmax(248px, 0.55fr);
  gap: clamp(28px, 4vw, 52px);
  align-items: center;
  padding: clamp(28px, 4.2vw, 52px) 0 clamp(32px, 4.5vw, 54px);
  border-bottom: 1px solid var(--ed-rule);
}

.profile-main {
  display: flex;
  align-items: center;
  gap: clamp(20px, 3vw, 32px);
  min-width: 0;
}

.profile-avatar-wrap {
  position: relative;
  flex-shrink: 0;
  padding: 5px;
  border: 1px solid var(--ed-border);
  border-radius: 50%;
  background: var(--ed-card);
  box-shadow: var(--ed-shadow);
}

.hero-avatar {
  width: 112px;
  height: 112px;
  border-radius: 50%;
  object-fit: cover;
  display: block;
  background: var(--ed-soft);
}

.hero-status {
  position: absolute;
  right: 13px;
  bottom: 13px;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  border: 2px solid var(--bg);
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
  font-size: 0.68rem;
  font-weight: 500;
  letter-spacing: 0.2em;
  text-transform: uppercase;
  color: var(--text-3);
}

.hero-title {
  margin: 0;
  font-family: var(--font-serif);
  font-size: clamp(2.3rem, 4.8vw, 3.6rem);
  font-weight: 700;
  letter-spacing: -0.03em;
  line-height: 1.06;
  color: var(--text);
  overflow-wrap: anywhere;
  text-wrap: balance;
}

.hero-role {
  margin: 8px 0 0;
  font-size: 0.88rem;
  font-weight: 500;
  letter-spacing: 0.02em;
  color: var(--accent-text);
  overflow-wrap: anywhere;
}

.hero-quote {
  max-width: 34em;
  margin: 12px 0 0;
  font-size: 0.96rem;
  line-height: 1.75;
  color: var(--text-2);
  overflow-wrap: anywhere;
}

.hero-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-top: 20px;
}

.hero-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 38px;
  padding: 6px 15px;
  border: 1px solid var(--ed-border-strong);
  border-radius: 999px;
  background: transparent;
  color: var(--text-2);
  font-size: 0.82rem;
  font-weight: 600;
  text-decoration: none;
  transition: color var(--dur) var(--ease), border-color var(--dur) var(--ease),
    background var(--dur) var(--ease), transform var(--dur) var(--ease);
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
  color: var(--text-2);
}

.hero-btn.ghost:hover {
  background: transparent;
  border-color: transparent;
  color: var(--accent-text);
}

/* ---------- 右侧状态栏：单条左发丝边 ---------- */
.profile-side {
  display: flex;
  flex-direction: column;
  min-width: 0;
  padding: 4px 0 4px clamp(20px, 3vw, 32px);
  border-left: 1px solid var(--ed-rule);
}

.side-label {
  margin: 0;
  font-family: var(--font-mono);
  font-size: 0.64rem;
  letter-spacing: 0.2em;
  color: var(--text-3);
}

.profile-live {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin: 12px 0 0;
  font-size: 0.88rem;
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
  font-size: 0.66rem;
  letter-spacing: 0.1em;
  color: var(--text-3);
  white-space: nowrap;
}

.profile-stats {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
  margin: 20px 0 0;
  padding-top: 16px;
  border-top: 1px solid var(--ed-rule);
}

.profile-stats > div {
  min-width: 0;
}

.profile-stats dt {
  font-size: 0.72rem;
  color: var(--text-3);
}

.profile-stats dd {
  margin: 4px 0 0;
  font-family: var(--font-serif);
  font-size: 1.7rem;
  font-weight: 600;
  line-height: 1.05;
  letter-spacing: -0.02em;
  color: var(--text);
  font-variant-numeric: tabular-nums;
}

.profile-note {
  margin: 18px 0 0;
  padding-top: 14px;
  border-top: 1px solid var(--ed-rule);
  font-size: 0.8rem;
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
  padding: 7px 14px;
  border: 1px solid var(--ed-border-strong);
  border-radius: 999px;
  background: var(--ed-card);
  color: var(--text-2);
  font-size: 0.78rem;
  cursor: pointer;
  transition: border-color var(--dur) var(--ease), color var(--dur) var(--ease);
}

.hero-retry:hover {
  border-color: var(--accent);
  color: var(--accent-text);
}

/* ---------- 双栏正文：去外框 ---------- */
.home-columns {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 316px;
  gap: clamp(32px, 4.5vw, 56px);
  align-items: start;
  margin-top: clamp(32px, 4vw, 48px);
}

.home-main-col,
.home-side-col {
  display: flex;
  flex-direction: column;
  gap: 44px;
  min-width: 0;
}

.home-side-col {
  position: sticky;
  top: calc(var(--nav-h) + 24px);
}

.block {
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
  box-shadow: none;
}

.block-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 12px;
  padding-bottom: 14px;
  margin-bottom: 18px;
  border-bottom: 1px solid var(--ed-rule);
}

.block-title {
  min-width: 0;
}

.block-title .eyebrow {
  margin: 0 0 6px;
  font-family: var(--font-mono);
  font-size: 0.64rem;
  font-weight: 600;
  letter-spacing: 0.2em;
  color: var(--accent-text);
}

.block-head h2 {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  font-family: var(--font-serif);
  font-size: 1.32rem;
  font-weight: 700;
  letter-spacing: -0.02em;
  color: var(--text);
}

.block-head h2 :deep(svg) {
  color: var(--accent-text);
  width: 15px;
  height: 15px;
  opacity: 0.78;
}

.block-more {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
  min-height: 40px;
  padding: 0 2px;
  font-family: var(--font-mono);
  font-size: 0.72rem;
  color: var(--text-3);
  text-decoration: none;
  transition: color var(--dur) var(--ease), transform var(--dur) var(--ease);
}

.block-more:hover {
  color: var(--accent-text);
  transform: translateX(2px);
}

/* ---------- 手记时间线：开放发丝轨 ---------- */
.note-list,
.skeleton-list {
  display: flex;
  flex-direction: column;
  gap: 0;
}

.skeleton-list {
  gap: 12px;
}

.timeline-item {
  display: grid;
  grid-template-columns: 92px minmax(0, 1fr);
  gap: 18px;
  min-width: 0;
}

.timeline-rail {
  position: relative;
  padding: 16px 18px 0 0;
  border-right: 1px solid var(--ed-rule);
  text-align: right;
}

.timeline-dot {
  position: absolute;
  top: 22px;
  right: -4px;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--accent);
  box-shadow: 0 0 0 4px var(--bg);
}

.timeline-rail time {
  font-family: var(--font-mono);
  font-size: 0.68rem;
  line-height: 1.5;
  color: var(--text-3);
  font-variant-numeric: tabular-nums;
}

.timeline-item :deep(.note-card) {
  min-width: 0;
  margin-bottom: 4px;
  padding: 14px 14px 12px;
  border-radius: 12px;
}

.timeline-item + .timeline-item :deep(.note-card) {
  border-top: 1px solid var(--ed-rule);
  border-top-left-radius: 0;
  border-top-right-radius: 0;
}

.skeleton {
  height: 108px;
  border-radius: var(--ed-radius-sm);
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
  padding: 28px 16px;
  border: 1px solid color-mix(in srgb, var(--danger) 30%, var(--ed-border));
  border-radius: var(--ed-radius-sm);
  background: var(--ed-soft);
}

.notes-error p {
  margin: 0;
  font-size: 0.86rem;
  color: var(--text-2);
}

.notes-error .hero-retry {
  margin-top: 2px;
  align-self: center;
}

.empty {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 36px 16px;
  border: 1px dashed var(--ed-border-strong);
  border-radius: var(--ed-radius-sm);
  text-align: center;
  font-size: 0.86rem;
  color: var(--text-3);
}

/* ---------- 最近文章：发丝索引行 ---------- */
.post-list {
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 0;
  margin: 0;
  padding: 0;
}

.post-list li + li {
  border-top: 1px solid var(--ed-rule);
}

.post-item {
  display: grid;
  grid-template-columns: 32px minmax(0, 1fr) auto;
  align-items: center;
  gap: 14px;
  min-width: 0;
  padding: 16px 8px;
  border-radius: 10px;
  color: inherit;
  text-decoration: none;
  transition: background var(--dur) var(--ease), opacity var(--dur) var(--ease);
}

.post-item:hover {
  background: var(--ed-wash);
}

.post-item:hover .post-index,
.post-item:hover .post-title {
  color: var(--accent-text);
}

@media (hover: hover) and (pointer: fine) {
  .post-list:hover .post-item:not(:hover) {
    opacity: 0.62;
  }
}

.post-index {
  font-family: var(--font-mono);
  font-size: 0.72rem;
  color: var(--text-3);
  transition: color var(--dur) var(--ease);
}

.post-main {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.post-title {
  font-family: var(--font-serif);
  font-size: 1.06rem;
  font-weight: 700;
  line-height: 1.4;
  color: var(--text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  transition: color var(--dur) var(--ease);
}

.post-summary {
  font-size: 0.84rem;
  line-height: 1.6;
  color: var(--text-2);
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
  gap: 10px;
  margin-top: 2px;
  font-family: var(--font-mono);
  font-size: 0.68rem;
  color: var(--text-3);
}

.post-cover {
  width: 72px;
  height: 52px;
  border-radius: 8px;
  object-fit: cover;
  border: 1px solid var(--ed-border);
}

/* ---------- 右侧栏：友链与关于 ---------- */
.duo {
  display: flex;
  flex-direction: column;
  gap: 36px;
}

.duo > .block {
  margin-top: 0;
}

.link-grid {
  display: flex;
  flex-direction: column;
  gap: 0;
}

.link-item {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
  min-height: 52px;
  padding: 10px 6px;
  border-radius: 8px;
  color: var(--text-2);
  text-decoration: none;
  transition: background var(--dur) var(--ease), color var(--dur) var(--ease);
}

.link-item + .link-item {
  border-top: 1px solid var(--ed-rule);
  border-top-left-radius: 0;
  border-top-right-radius: 0;
}

.link-item:hover {
  background: var(--ed-wash);
}

.link-item:hover .link-name,
.link-item:hover .link-arrow {
  color: var(--accent-text);
}

.link-item:hover .link-arrow {
  transform: translate(2px, -2px);
}

.link-avatar {
  width: 32px;
  height: 32px;
  border-radius: 50%;
  object-fit: cover;
  flex-shrink: 0;
  border: 1px solid var(--ed-border);
}

.link-avatar.fallback {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: var(--accent-soft);
  color: var(--accent-deep);
  font-size: 0.72rem;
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
  font-size: 0.86rem;
  font-weight: 600;
  color: var(--text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  transition: color var(--dur) var(--ease);
}

.link-desc {
  font-size: 0.74rem;
  line-height: 1.45;
  color: var(--text-3);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.link-arrow {
  flex-shrink: 0;
  color: var(--text-3);
  transition: color var(--dur) var(--ease), transform var(--dur) var(--ease);
}

.about-text {
  margin: 0;
  font-size: 0.9rem;
  line-height: 1.85;
  color: var(--text-2);
  overflow-wrap: anywhere;
}

/* ---------- 响应式 ---------- */
@media (max-width: 980px) {
  .profile-card {
    grid-template-columns: minmax(0, 1fr);
    gap: 26px;
  }
  .profile-side {
    padding: 22px 0 0;
    border-left: 0;
    border-top: 1px solid var(--ed-rule);
  }
  .home-columns {
    grid-template-columns: minmax(0, 1fr);
    gap: 36px;
  }
  .home-side-col {
    position: static;
  }
  .home-side-col .duo {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 28px;
    align-items: start;
  }
  .home-side-col .duo.single {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (max-width: 640px) {
  .home-page {
    padding: 8px 0 56px;
  }
  .profile-card {
    padding: 24px 0 28px;
    gap: 22px;
  }
  .profile-main {
    flex-direction: column;
    align-items: flex-start;
    gap: 16px;
  }
  .profile-avatar-wrap {
    padding: 4px;
  }
  .hero-avatar {
    width: 84px;
    height: 84px;
  }
  .hero-status {
    right: 8px;
    bottom: 8px;
  }
  .hero-title {
    font-size: clamp(2rem, 10vw, 2.75rem);
  }
  .hero-quote {
    font-size: 0.9rem;
  }
  .profile-stats dd {
    font-size: 1.45rem;
  }
  .home-columns {
    margin-top: 28px;
    gap: 32px;
  }
  .home-main-col,
  .home-side-col {
    gap: 32px;
  }
  .home-side-col .duo {
    display: flex;
    gap: 32px;
  }
  .timeline-item {
    grid-template-columns: minmax(0, 1fr);
    gap: 4px;
  }
  .timeline-rail {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 12px 0 2px;
    border-right: 0;
    text-align: left;
  }
  .timeline-item + .timeline-item .timeline-rail {
    border-top: 1px solid var(--ed-rule);
    margin-top: 4px;
  }
  .timeline-item + .timeline-item :deep(.note-card) {
    border-top: 0;
  }
  .timeline-dot {
    position: static;
    flex-shrink: 0;
    box-shadow: none;
  }
  .timeline-item :deep(.note-card) {
    padding: 8px 4px 12px;
  }
  .post-item {
    grid-template-columns: 26px minmax(0, 1fr);
    padding: 14px 4px;
  }
  .post-cover {
    display: none;
  }
  .post-title {
    font-size: 0.98rem;
  }
}
@media (prefers-reduced-motion: reduce) {
  .skeleton { animation: none; }
}
</style>
