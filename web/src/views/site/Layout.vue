<template>
  <div class="site-layout" :class="{ 'is-home': isHome }">
    <!-- 键盘无障碍：跳过导航直达正文（仅在 Tab 聚焦时可见） -->
    <!-- skip-link：**不能用 href="#main-content"**。
         本项目用 hash 路由，`#main-content` 会被当成路由地址 ——
         实测在文章页/留言页/带筛选的列表页按回车，URL 变成 `#/`，
         **当前页面和查询参数全部丢失，人被送回首页**。
         改成按钮 + JS 聚焦：只移动焦点，不碰 URL。
         （保留 <a> 的语义与样式，用 role/tabindex 让它仍可被 Tab 到。） -->
    <a
      class="skip-link"
      href="#main-content"
      @click.prevent="skipToMain"
    >跳到主要内容</a>
    <!-- 顶部导航 -->
    <header ref="navRef" class="site-nav sg-liquid" :class="{ scrolled: scrolled, overlay: navOverlay }">
      <div class="nav-progress" :style="{ transform: `scaleX(${scrollPercent / 100})` }"></div>
      <div class="container nav-inner">
        <router-link to="/" class="brand">
          <img src="/logo-256.webp" alt="logo" class="brand-mark-img" width="34" height="34" loading="eager" fetchpriority="high" decoding="async" />
          <span class="brand-text">{{ site.settings.site_name || 'Xalor的小站' }}</span>
        </router-link>

        <nav class="nav-links" aria-label="主导航">
          <!-- 跨站项（个人主页）走 <a>：两个站点不同域名，router-link 会当成站内路径 -->
          <template v-for="item in navItems" :key="item.to || item.href">
            <a
              v-if="item.external"
              :href="item.href"
              class="nav-link external"
              rel="noopener"
            >{{ item.short }}</a>
            <router-link
              v-else
              :to="item.to"
              class="nav-link"
              :class="{ active: isActive(item) }"
              :aria-current="isActive(item) ? 'page' : undefined"
            >
              {{ item.short }}
            </router-link>
          </template>
        </nav>

        <!-- 移动端菜单 -->
        <button
          ref="hamburgerRef"
          class="hamburger"
          :class="{ open: mobileOpen }"
          :aria-expanded="mobileOpen"
          aria-controls="mobile-nav"
          :aria-label="mobileOpen ? '关闭菜单' : '打开菜单'"
          @click="toggleMobile"
        >
          <span></span><span></span><span></span>
        </button>

        <div class="nav-actions">
          <button class="icon-btn" title="搜索 (/)" aria-label="搜索（按斜杠键）" @click="openSearch">
            <XIcon name="Search" :size="17" />
          </button>

          <!-- 快捷键入口。
               实测：全站原本没有任何 kbd 提示或帮助按钮，
               也就是说 `/` 搜索、`?` 帮助、`Esc` 关闭这些**只有知道的人才会用**。
               快捷键的价值完全取决于能否被发现，所以给一个看得见的按钮。 -->
          <button
            class="icon-btn shortcut-btn"
            title="键盘快捷键 (?)"
            aria-label="查看键盘快捷键"
            @click="openShortcuts"
          >
            <XIcon name="Keyboard" :size="17" />
          </button>

          <button
            class="icon-btn"
            :title="theme.mode === 'auto' ? '跟随系统 · 点击切换亮色' : theme.isDark ? '点击切换自动' : '点击切换暗色'"
            :aria-label="theme.mode === 'auto' ? '主题：跟随系统，点击切换为亮色' : theme.isDark ? '主题：暗色，点击切换为跟随系统' : '主题：亮色，点击切换为暗色'"
            @click="theme.toggleTheme"
          >
            <XIcon :name="theme.mode === 'auto' ? 'MonitorSmartphone' : theme.isDark ? 'Sun' : 'Moon'" :size="17" />
          </button>

          <el-popover placement="bottom-end" :width="230" trigger="click" popper-class="theme-popover">
            <template #reference>
              <!-- 这个按钮里只有一个纯色圆点，没有任何文字 ——
                   title 是兜底、多数读屏会读，但读屏用户听到的仍是一个
                   「没有名字的按钮」，不知道它是选主题色的。
                   aria-label 同时说出操作与当前色（当前色本身无法从圆点视觉之外得知）。 -->
              <button
                class="icon-btn"
                title="主题色"
                :aria-label="`更换主题色，当前为 ${accentLabel}`"
              >
                <span class="accent-dot" :style="{ background: theme.accent }"></span>
              </button>
            </template>
            <div class="theme-panel">
              <p class="panel-label">主题色</p>
              <div class="color-grid">
                <button
                  v-for="c in THEME_COLORS"
                  :key="c.value"
                  class="color-swatch"
                  :class="{ active: theme.accent === c.value }"
                  :style="{ background: c.value }"
                  :title="c.name"
                  @click="theme.setAccent(c.value)"
                >
                  <XIcon v-if="theme.accent === c.value" name="Check" :size="14" :stroke-width="3" />
                </button>
              </div>
            </div>
          </el-popover>

        </div>
      </div>
    </header>

    <!-- 移动端抽屉菜单 -->
    <transition name="drawer">
      <div v-if="mobileOpen" class="drawer-scrim" @click="closeMobile(false)" aria-hidden="true"></div>
    </transition>
    <transition name="drawer">
      <nav v-if="mobileOpen" id="mobile-nav" class="mobile-menu" aria-label="移动端导航">
        <template v-for="item in navItems" :key="item.to || item.href">
          <a
            v-if="item.external"
            :href="item.href"
            class="mobile-link external"
            rel="noopener"
            @click="closeMobile(false)"
          >
            <span>{{ item.short }}</span>
            <span class="mobile-zh">{{ item.label }}</span>
          </a>
          <router-link
            v-else
            :to="item.to"
            class="mobile-link"
            :class="{ active: isActive(item) }"
            :aria-current="isActive(item) ? 'page' : undefined"
            @click="closeMobile(false)"
          >
            <span>{{ item.short }}</span>
            <span class="mobile-zh">{{ item.label }}</span>
          </router-link>
        </template>
        <div class="mobile-actions">
          <button class="mobile-action" @click="openSearch">
            <XIcon name="Search" :size="16" /> 搜索
          </button>
          <button class="mobile-action" @click="theme.toggleTheme">
            <XIcon :name="theme.isDark ? 'Sun' : 'Moon'" :size="16" /> {{ theme.isDark ? '亮色模式' : '暗色模式' }}
          </button>
          <!-- 320px 下顶栏收起了快捷键按钮（见样式末尾 @media 注释），
               入口挪进抽屉，功能不丢。 -->
          <button class="mobile-action narrow-only" @click="openShortcuts">
            <XIcon name="Keyboard" :size="16" /> 快捷键
          </button>
        </div>
      </nav>
    </transition>

    <!-- 公告：浮在导航下方的第二块玻璃胶囊 -->
    <transition name="ticker-slide">
      <div v-if="site.settings.announcement && !announcementClosed" class="ticker" :class="{ overlay: isHome, compact: isHome && scrolled }">
        <div class="ticker-inner">
          <span class="ticker-badge">
            <XIcon name="Megaphone" :size="12" />
            <em>公告</em>
          </span>
          <span class="ticker-text">{{ site.settings.announcement }}</span>
          <button class="ticker-close" @click="closeAnnouncement" title="关闭公告">
            <XIcon name="X" :size="13" />
          </button>
        </div>
      </div>
    </transition>

    <!-- 主体 -->
    <main id="main-content" class="site-main" :class="{ 'home-main': isHome }" tabindex="-1">
      <router-view v-slot="{ Component }">
        <!-- 显式 duration：结束时机走固定 setTimeout，不依赖 transitionend/帧回调。
             后台标签页/被遮挡窗口里渲染帧会冻结，纯帧检测的过渡可能永远不收尾，
             页面表现为切换后内容区空白（需再点一次才恢复）。 -->
        <transition name="page" mode="out-in" :duration="{ enter: 260, leave: 240 }">
          <component :is="Component" :key="route.path" />
        </transition>
      </router-view>
    </main>

    <!-- 页脚上沿的「霜」：正文向上溶进页脚的玻璃，而不是撞到一条硬边。
         为什么是**兄弟节点**而不是 `.site-footer::before`：页脚自己带
         backdrop-filter，是 backdrop root —— 它内部的模糊只能采到页脚自己，
         采不到页面。放在外面这一层（`.site-layout` 不模糊）才真的糊得住正文。
         材质与渐隐都来自全局 `.sg-frost`（见 main.css「边缘羽化」段落）。 -->
    <div class="footer-frost sg-frost" aria-hidden="true"></div>

    <!-- 页脚 -->
    <footer class="site-footer">
      <div class="container footer-inner">
        <div class="footer-grid">
          <div class="footer-col brand-col">
            <div class="footer-brand">
              <img src="/logo-256.webp" alt="" class="footer-logo" width="28" height="28" loading="lazy" decoding="async" />
              <span class="footer-name">{{ site.settings.site_name }}</span>
            </div>
            <p class="footer-desc">{{ site.settings.site_desc }}</p>
            <div class="footer-social">
              <a :href="githubHref" target="_blank" rel="noopener noreferrer" class="social-link" title="GitHub"><XIcon name="Github" :size="16" /></a>
              <a v-if="site.settings.social_weibo" :href="site.settings.social_weibo" target="_blank" rel="noopener noreferrer" class="social-link" title="微博"><XIcon name="AtSign" :size="16" /></a>
              <a :href="'mailto:' + mailHref" class="social-link" title="邮箱"><XIcon name="Mail" :size="16" /></a>
              <a :href="rssUrl" class="social-link rss-link" title="RSS 订阅"><XIcon name="Rss" :size="16" /></a>
            </div>
          </div>

          <div class="footer-col">
            <p class="footer-col-title">浏览</p>
            <router-link to="/articles" class="footer-link">全部文章</router-link>
            <router-link to="/archive" class="footer-link">文章归档</router-link>
            <router-link to="/tags" class="footer-link">标签云</router-link>
          </div>

          <div class="footer-col">
            <p class="footer-col-title">互动</p>
            <router-link to="/messages" class="footer-link">留言板</router-link>
            <router-link to="/links" class="footer-link">友情链接</router-link>
            <router-link to="/about" class="footer-link">关于本站</router-link>
            <router-link to="/bookmarks" class="footer-link">我的收藏</router-link>
            <router-link to="/history" class="footer-link">阅读足迹</router-link>
            <a :href="rssUrl" class="footer-link" target="_blank" rel="noopener noreferrer">RSS 订阅</a>
          </div>

          <div class="footer-col stats-col">
            <p class="footer-col-title">站点数据</p>
            <p class="footer-stat"><span class="num">{{ site.stats.article_count || 0 }}</span> 篇文章</p>
            <p class="footer-stat"><span class="num">{{ site.stats.comment_count || 0 }}</span> 条评论</p>
            <p class="footer-stat"><span class="num">{{ formatNumber(site.stats.total_pv) }}</span> 次浏览</p>
            <p class="footer-stat"><span class="num">{{ formatNumber(site.stats.total_uv) }}</span> 位访客</p>
            <p class="footer-stat"><span class="num">{{ formatNumber(site.stats.today_uv) }}</span> 今日访客</p>
          </div>
        </div>

        <div class="footer-bottom">
          <div class="footer-bottom-left">
            <span>{{ footerText }}</span>
            <a
              v-if="site.settings.icp"
              :href="'https://beian.miit.gov.cn/'"
              target="_blank"
              rel="noopener noreferrer nofollow"
              class="footer-icp"
              title="工信部备案查询"
            >{{ site.settings.icp }}</a>
          </div>
          <span class="footer-powered">Designed with care · Vue 3</span>
        </div>
      </div>
    </footer>

    <AmbientParticles />

    <!-- 全局工具按钮：并进右下角浮层栈（静态容器，见 index.html），
         避免与文章页的互动按钮、问 AI 各自 fixed 定位互相压住 -->
    <Teleport to="#float-dock">
      <div class="side-tools-group">
      <button class="dock-btn tool-btn theme-tool" :title="theme.isDark ? '切换亮色' : '切换暗色'" @click="theme.toggleTheme">
        <XIcon :name="theme.isDark ? 'Sun' : 'Moon'" :size="18" />
      </button>
      <button class="dock-btn tool-btn" title="搜索" @click="openSearch">
        <XIcon name="Search" :size="17" />
      </button>
      <a class="dock-btn tool-btn" :href="rssUrl" target="_blank" rel="noopener noreferrer" title="RSS">
        <XIcon name="Rss" :size="17" />
      </a>
      <transition name="pop">
        <!-- 阅读进度绕在按钮外圈：SVG 画在固定尺寸的 wrapper 上，严格同心 -->
        <div v-if="showTop" class="back-top-wrap">
          <svg class="back-ring" viewBox="0 0 40 40" aria-hidden="true">
            <circle class="ring-track" cx="20" cy="20" r="18.5" />
            <circle
              class="ring-fill"
              cx="20"
              cy="20"
              r="18.5"
              :stroke-dasharray="RING_C"
              :stroke-dashoffset="ringOffset"
            />
          </svg>
          <button class="dock-btn tool-btn back-top" @click="scrollTop" title="回到顶部" aria-label="回到顶部">
            <XIcon name="ArrowUp" :size="18" />
          </button>
        </div>
      </transition>
      </div>
    </Teleport>

    <!-- 全局搜索 (Ctrl+K) -->
    <SearchModal />

    <!-- 快捷键帮助（`?` 键或导航栏按钮） -->
    <ShortcutHelp ref="shortcutHelpRef" />
  </div>
</template>

<script setup>
import { ref, onMounted, onUnmounted, computed, watch, nextTick } from 'vue';
import { useRoute } from 'vue-router';
import XIcon from '@/components/ui/XIcon.vue';
import SearchModal from '@/components/ui/SearchModal.vue';
import ShortcutHelp from '@/components/ui/ShortcutHelp.vue';
import AmbientParticles from '@/components/site/AmbientParticles.vue';
import { useLens } from '@/composables/useLens';
import { useThemeStore, THEME_COLORS } from '@/stores/theme';
import { useSiteStore } from '@/stores/site';
import { rssHref } from '@/utils/siteLinks';
import { homeUrl } from '@/utils/siteLinks';
import { statsApi } from '@/api';
import { formatNumber } from '@/utils/format';

import { warmFormToken } from '@/utils/formToken';
import { lockBodyScroll, unlockBodyScroll, resetBodyScroll } from '@/utils/scrollLock';
import { setGlobalCopyAllowed } from '@/utils/copyGuard';

const route = useRoute();
const theme = useThemeStore();

/** 当前主题色的中文名（供 aria-label 用）。
 *  纯色圆点对读屏没有任何信息，只说「更换主题色」也没告诉用户现在是什么色。
 *  从 THEME_COLORS 反查名称；找不到（自定义值）时回落成色号，总比空着好。 */
const accentLabel = computed(() => {
  const cur = String(theme.accent || '').toLowerCase();
  const hit = THEME_COLORS.find((c) => String(c.value).toLowerCase() === cur);
  return hit ? hit.name : cur || '默认';
});
const site = useSiteStore();
/** RSS 跟随 VITE_API_PREFIX（唯一来源见 utils/siteLinks.js） */
const rssUrl = rssHref();

/* 折射：只挂给导航条（页面上唯一一块「背后是大图」的常驻玻璃）。
   Safari / Firefox 上 `backdrop-filter: url(#f)` 解析通过但不渲染，
   所以能不能挂由 `useLens` 里的引擎判定说了算，CSS 侧只认 `data-lens` 属性。 */
const navRef = ref(null);
useLens(navRef, { bevel: 24, maxShift: 14 });

const scrolled = ref(false);
const showTop = ref(false);
const mobileOpen = ref(false);
const scrollPercent = ref(0);
// 抽屉打开时锁定背景滚动（防双滚动与移动端底部误触）
watch(mobileOpen, (open) => {
  if (open) lockBodyScroll();
  else unlockBodyScroll();
});
watch(() => route.path, () => {
  if (mobileOpen.value) mobileOpen.value = false;
});
// 公告关闭记忆：点过 × 的按内容记住「不再显示」，但只记一段有效期——
// 过期、或你在后台改了文案，都会重新显示。避免「关一次就再也看不到」的困惑。
const announcementClosed = ref(false);
const ANNOUNCEMENT_KEY = 'xalor_announcement_hidden';
const ANNOUNCEMENT_HIDE_DAYS = 3;

/** 读取关闭记录（兼容旧格式：旧版存的是纯文本，没有关闭时间——解析失败即视为未关闭，公告重新显示） */
function readAnnouncementDismissal() {
  try {
    const raw = localStorage.getItem(ANNOUNCEMENT_KEY);
    if (!raw) return null;
    const rec = JSON.parse(raw);
    if (!rec || typeof rec.text !== 'string') return null;
    return rec;
  } catch (e) {
    return null; // 旧格式纯文本 / 损坏 → 当作未关闭
  }
}

// 关键：在公告文本就绪的那一刻就同步判定关闭态（watch immediate + pre-flush），
// 已关闭的公告从第一帧起就不渲染——而不是先闪一帧、再由 checkAnnouncement 把它藏掉。
// 「弹一下就消失」的观感正是这个「先渲染后判定」的竞态造成的。
watch(
  () => site.settings.announcement,
  () => {
    const text = site.settings.announcement || '';
    if (!text) {
      announcementClosed.value = false;
      return;
    }
    const rec = readAnnouncementDismissal();
    if (!rec || rec.text !== text) {
      announcementClosed.value = false; // 没关过、或文案已更新 → 显示
      return;
    }
    const expired = Date.now() - (Number(rec.at) || 0) > ANNOUNCEMENT_HIDE_DAYS * 864e5;
    announcementClosed.value = !expired; // 关闭已超过有效期 → 重新显示
  },
  { immediate: true }
);

// 复制守卫：全站开关跟随设置（`allow_copy` 默认 true —— 默认允许复制）。
// 文章页还会叠加单篇开关，由 ArticleDetail 声明。见 utils/copyGuard.js
watch(
  () => site.settings.allow_copy,
  (v) => setGlobalCopyAllowed(v),
  { immediate: true }
);

// 页脚年份自动跟随当前年份（© 2026 → © 2027）
const footerText = computed(() => {
  const f = site.settings.footer || '';
  const name = site.settings.site_name || 'Xalor的小站';
  if (!f) return `© ${new Date().getFullYear()} ${name}`;
  return f.replace(/©\s*\d{4}/, `© ${new Date().getFullYear()}`);
});

function closeAnnouncement() {
  announcementClosed.value = true;
  try {
    localStorage.setItem(
      ANNOUNCEMENT_KEY,
      JSON.stringify({ text: site.settings.announcement || '', at: Date.now() })
    );
  } catch (e) { /* 隐私模式忽略 */ }
}

// 进度环：环心线正好压在按钮轮廓上（40 viewBox 里 r=18.5，直径 37 = 按钮 40 - 边框）
const RING_R = 18.5;
const RING_C = 2 * Math.PI * RING_R;
const ringOffset = computed(() => RING_C * (1 - scrollPercent.value / 100));

const navItems = [
  // 跨站入口：个人主页（xalor.cn）—— 与本站同属一个站点体系，后台也是同一套
  { href: homeUrl(''), label: '主页', short: 'MAIN', external: true },
  { to: '/', label: '首页', short: 'HOME', exact: true },
  { to: '/articles', label: '文章', short: 'POSTS' },
  { to: '/archive', label: '归档', short: 'ARCHIVE' },
  { to: '/tags', label: '标签', short: 'TAGS' },
  { to: '/bookmarks', label: '书签', short: 'SAVED' },
  { to: '/messages', label: '留言', short: 'BOARD' },
  { to: '/links', label: '友链', short: 'LINKS' },
  { to: '/about', label: '关于', short: 'ABOUT' },
];

const isHome = computed(() => route.path === '/');
const navOverlay = computed(() => isHome.value && !scrolled.value);
const githubHref = computed(() => {
  const u = String(site.settings.social_github || '').trim();
  if (!u || /^https?:\/\/github\.com\/?$/i.test(u)) return 'https://github.com/xalor888';
  return u;
});
const mailHref = computed(() => {
  const u = String(site.settings.social_email || '').trim();
  return u || 'xalor888@gmail.com';
});

function isActive(item) {
  if (item.external) return false; // 跨站项永不显示为当前页
  if (item.exact) return route.path === '/';
  if (item.to === '/articles') {
    return route.path === '/articles' || route.path.startsWith('/article/');
  }
  return route.path.startsWith(item.to);
}

function onScroll() {
  if (scrollTicking) return;
  scrollTicking = true;
  requestAnimationFrame(() => {
    scrolled.value = window.scrollY > 24;
    showTop.value = window.scrollY > 480;
    const doc = document.documentElement;
    const max = doc.scrollHeight - window.innerHeight;
    scrollPercent.value = max > 0 ? Math.min(100, (window.scrollY / max) * 100) : 0;
    scrollTicking = false;
  });
}
let scrollTicking = false;

function scrollTop() {
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function openSearch() {
  closeMobile(false); // 搜索弹窗打开前收起抽屉（避免两层 UI 叠加）
  window.dispatchEvent(new Event('xalor-open-search'));
}

/**
 * 移动端抽屉的开关与焦点管理。
 *
 * 为什么需要：抽屉打开后焦点留在 body 上，键盘用户按 Tab 不会先进入菜单，
 * 而是从页面顶部重新走一遍；关闭后焦点也不回到汉堡按钮。
 * 对「覆盖式抽屉」来说这是必修项 —— 它遮住了内容，焦点却还在后面。
 *
 * 同时把汉堡按钮的 aria-label 随状态切换（「打开菜单」/「关闭菜单」），
 * 读屏用户才知道再按一次会发生什么；aria-controls 指向抽屉，关联可判定。
 */
const hamburgerRef = ref(null);

/**
 * 跳到主内容：只转移焦点，不改 URL。
 * 为什么不用原生锚点跳转：hash 路由下 `#main-content` 会被 router 拦截成
 * 「导航到主内容这个路由」，而它不存在 → 回退到首页，查询参数全丢。
 */
function skipToMain(e) {
  // preventDefault 已在模板上做了，这里兜底
  e?.preventDefault?.();
  const main = document.getElementById('main-content');
  if (!main) return;
  // main 自带 tabindex="-1"，可以直接聚焦
  main.focus({ preventScroll: true });
  main.scrollIntoView({ block: 'start', behavior: 'auto' });
}

function openMobile() {
  mobileOpen.value = true;
  // 等抽屉渲染完再把焦点送进第一个链接
  nextTick(() => {
    const first = document.querySelector('.mobile-menu .mobile-link');
    if (first && typeof first.focus === 'function') first.focus();
  });
}

function closeMobile(restoreFocus = true) {
  if (!mobileOpen.value) return;
  mobileOpen.value = false;
  if (restoreFocus) nextTick(() => hamburgerRef.value?.focus?.());
}

function toggleMobile() {
  if (mobileOpen.value) closeMobile();
  else openMobile();
}

// 快捷键：/ 快速唤起搜索（输入框内不触发）
const shortcutHelpRef = ref(null);

/** 打开快捷键帮助面板（与 `?` 键同一入口） */
function openShortcuts() {
  shortcutHelpRef.value?.openHelp?.();
}

function onGlobalKeydown(e) {
  // ESC：关闭移动端菜单，并把焦点还给汉堡按钮
  if (e.key === 'Escape' && mobileOpen.value) {
    closeMobile();
    return;
  }
  // Ctrl/Cmd + K —— 帮助面板里一直列着它。
  // SearchModal 自己也处理这个组合键，但它在**懒加载**：
  // 首次进站、或从没开过搜索时，那一屏的 SearchModal 还没挂载，它的 handler 也就不存在。
  // 实测：只在 #/articles 测时 Ctrl+K 没反应，而把这段删掉后**仍然没反应** ——
  // 说明确实需要这一份，且放在 Layout（始终挂载）里才覆盖得到。
  //
  // 它比 "/" 更该优先：多数键盘布局上 "/" 要按 Shift，部分布局甚至没有这个键位。
  // 重复触发不会开两次（openSearch 只是派发 'xalor-open-search' 事件，
  // SearchModal 的 open() 是幂等的），实测只派发 1 次。
  if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) {
    e.preventDefault();
    openSearch();
    return;
  }
  if (e.key !== '/') return;
  const tag = e.target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || e.target.isContentEditable) return;
  e.preventDefault();
  openSearch();
}

onMounted(async () => {
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('keydown', onGlobalKeydown);
  await site.init();
  // 预热评论表单令牌（减少首次提交等待）
  warmFormToken();
  // 空闲时预取常用页面 chunk（浏览器空闲期提前加载，导航即点即开）。
  //
  // 两个细节：
  //   1. `requestIdleCallback` **必须带 timeout**。不带的话，在一直有小任务的页面
  //      （滚动监听、动画、后台轮询）上它可能永远等不到"真正的空闲"，预取彻底不生效 ——
  //      而"没生效"和"生效了"在功能上完全看不出来，只体现为导航慢一点。
  //   2. 句柄要留着并在卸载时取消：不然组件销毁后 6 个 import 照样发出去，
  //      白白拉几百 KB。
  const prefetch = () => {
    import('@/views/site/ArticleList.vue').catch(() => {});
    import('@/views/site/ArticleDetail.vue').catch(() => {});
    import('@/views/site/Archive.vue').catch(() => {});
    import('@/views/site/Tags.vue').catch(() => {});
    import('@/views/site/Messages.vue').catch(() => {});
    import('@/views/site/About.vue').catch(() => {});
  };
  let cancelPrefetch = () => {};
  if (typeof window.requestIdleCallback === 'function') {
    const handle = window.requestIdleCallback(prefetch, { timeout: 3000 });
    cancelPrefetch = () => window.cancelIdleCallback?.(handle);
  } else {
    // Safari 15.4 之前没有 requestIdleCallback：退回固定延时
    const handle = setTimeout(prefetch, 2000);
    cancelPrefetch = () => clearTimeout(handle);
  }
  onUnmounted(() => cancelPrefetch());
  try {
    await statsApi.record();
    await site.fetchStats();
  } catch (e) {
    /* 忽略统计失败 */
  }
  applyWebSiteLd();
});

/** 注入全站 WebSite 结构化数据（与文章页 BlogPosting 互补，卸载时移除防叠加） */
function applyWebSiteLd() {
  const name = site.settings.site_name || 'Xalor的小站';
  const url = site.settings.site_url || location.origin;
  const ld = {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name,
    url,
    description: (site.settings.site_desc || '').slice(0, 300) || undefined,
  };
  let el = document.getElementById('jsonld-website');
  if (!el) {
    el = document.createElement('script');
    el.type = 'application/ld+json';
    el.id = 'jsonld-website';
    document.head.appendChild(el);
  }
  el.textContent = JSON.stringify(ld).replace(/</g, '\\u003c');
}

onUnmounted(() => {
  window.removeEventListener('scroll', onScroll);
  window.removeEventListener('keydown', onGlobalKeydown);
  document.getElementById('jsonld-website')?.remove();
  resetBodyScroll();
});
</script>

<style scoped>
.site-layout {
  min-height: 100vh;
  min-height: 100dvh;
  display: flex;
  flex-direction: column;
  position: relative;
}

.site-layout.is-home {
  --nav-h: 72px;
}

.site-layout.is-home .site-nav {
  position: fixed;
  left: 0;
  right: 0;
}

/* skip-link 的样式统一放在全局 main.css（两个布局共用）。
   原先这里有一份 scoped 版本，带 [data-v-*] 的更高特指度会压过全局规则，
   而且它和全局的 transform: translateX(-50%) 叠加后把元素推到屏幕外
   （实测 left:-44px，键盘聚焦了却看不见）。 */

.site-main:focus {
  outline: none;
}

/* ============ 顶部导航：浮起的液态玻璃条 ============ */
.site-nav {
  position: sticky;
  /* 离顶 12px 之外再让开状态栏/刘海：不加 --sat 时，刘海屏上导航条
     会有一半压在系统状态栏里（浅色玻璃 + 白色文字直接看不见） */
  top: calc(12px + var(--sat));
  z-index: var(--z-nav);
  /* 离边浮起 + 居中限宽：让玻璃条像真的"浮"在页面上，而不是贴死的一条 */
  width: calc(100% - 28px);
  max-width: calc(var(--content-w) + 48px);
  margin: 12px auto 0; /* 顶部留白：滚动前后都保持离边，玻璃条始终"浮"着 */
  border-radius: 20px;
  /* 液态玻璃：渐变面 + 顶部镜面 + 边缘折射亮线 + 内嵌体积光，底下背景化进来 */
  background: var(--sg-sheen), var(--sg-tint), var(--sg-surface);
  border: 1px solid var(--sg-hairline);
  box-shadow: var(--sg-shadow), var(--sg-inner);
  backdrop-filter: var(--sg-blur);
  -webkit-backdrop-filter: var(--sg-blur);
  transition: border-color var(--dur) var(--ease), box-shadow var(--dur) var(--ease), background var(--dur) var(--ease);
}

/* 折射（Chromium 专属）：`useLens` 判定引擎真的会渲染 `url(#f)` 之后才挂
   `data-lens` 与 `--lens-chain`。为什么不写成 `@supports (backdrop-filter: url(#f))`：
   Safari / Firefox 会**解析通过**这个值然后什么都不画 —— 特性查询给的是假阳性，
   挂上去只会让滤镜节点白跑。所以 CSS 侧只认这个由 JS 写上的属性。 */
.site-nav[data-lens] {
  backdrop-filter: var(--lens-chain, var(--sg-blur));
  -webkit-backdrop-filter: var(--lens-chain, var(--sg-blur));
}

.site-nav.overlay {
  position: fixed;
  top: calc(12px + var(--sat));
  left: 0;
  right: 0;
  /* 浮在首页头图上：用更深的半透明玻璃，白字才压得住，头图也能透进玻璃里 */
  background:
    radial-gradient(130% 70% at 16% -12%, rgba(255, 255, 255, 0.16) 0%, rgba(255, 255, 255, 0) 55%),
    linear-gradient(160deg, rgba(18, 15, 13, 0.36) 0%, rgba(14, 12, 10, 0.26) 46%, rgba(20, 17, 15, 0.4) 100%);
  /* 同上：边交给亮环画（浮在头图上时 0.43 的白环仍然看得见）。
     ⚠ 兜底形态（不支持 mask 合成的老浏览器）会拿到 `--sg-edge`（0.6 白），
       比这里原本手写的 0.2 要亮 —— 这是「一个 token 管两形态」的代价，
       换来的是不必在每个表面各写一份 `!important`。 */
  border-color: var(--sg-hairline);
}

.site-nav.overlay .brand-text,
.site-nav.overlay .icon-btn {
  color: rgba(255, 255, 255, 0.92);
}

.site-nav.overlay .nav-link {
  color: rgba(255, 255, 255, 0.78);
}

.site-nav.overlay .nav-link:hover,
.site-nav.overlay .nav-link.active {
  color: var(--white);
  background: rgba(255, 255, 255, 0.12);
}

/* 跨站入口（个人主页）：观感与站内项一致，末尾带一个外链角标 */
.nav-link.external {
  display: inline-flex;
  align-items: center;
  color: var(--text-3);
  text-decoration: none;
}
.nav-link.external::after {
  content: '↗';
  font-size: 10px;
  margin-left: 2px;
  opacity: 0.7;
}
.site-nav.overlay .nav-link.external {
  color: rgba(255, 255, 255, 0.6);
}

/* 激活态的外链必须比普通态**更亮**，否则「当前所在页面」反而显得最次要。
   实测：这条规则原本写在 .site-nav.overlay .nav-link.active（白色 + 12% 底）之后，
   两者特指度相同（都是 0,2,0），**后写的赢** ——
   于是 MAIN 这个当前页链接拿到了 0.6 的白，比邻居的 0.78 还淡。
   （对比度本身不是问题：玻璃底上 0.6 白实测 6.90:1，远超 4.5。）
   这里只补回「激活 = 最亮」这一层语义。 */
.site-nav.overlay .nav-link.external.active {
  color: var(--white);
}

/* 移动端抽屉里的跨站项：与站内项同样的排版 */
.mobile-link.external {
  display: flex;
  align-items: center;
  justify-content: space-between;
  text-decoration: none;
}
.mobile-link.external::after {
  content: '↗';
  font-size: 13px;
  opacity: 0.6;
}

.site-nav.overlay .nav-link.active::after {
  background: var(--white);
}

.site-nav.overlay .icon-btn:hover {
  background: rgba(255, 255, 255, 0.14);
  color: var(--white);
}

.site-nav.overlay .hamburger span {
  background: var(--white);
}

/* 滚下后就是浅色玻璃面，自身带阴影，无需再加描边 */
.site-nav.scrolled {
  border-color: var(--sg-edge);
}

.nav-inner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: var(--nav-h);
  gap: 20px;
  position: relative;
  z-index: 1; /* 压在流动高光之上 */
}

/* 品牌 */
.brand {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-shrink: 0;
}

.brand-mark-img {
  width: 34px;
  height: 34px;
  border-radius: 50%;
  object-fit: cover;
  flex-shrink: 0;
  box-shadow: 0 0 0 2px rgba(255, 255, 255, 0.35);
}

/* .brand-mark / .brand-mark.sm 已删除：站点 logo 现在统一用 <img class="brand-mark-img">，
   原来的「字母方块」样式没有任何模板引用（含 .sm 变体）。 */

.brand-text {
  font-weight: 700;
  font-size: 1.08rem;
  letter-spacing: 0.02em;
}

/* 导航链接 */
.nav-links {
  display: flex;
  gap: 2px;
  flex: 1;
  justify-content: center;
}

.nav-link {
  padding: 7px 11px;
  border-radius: 999px;
  font-size: 0.72rem;
  font-weight: 700;
  letter-spacing: 0.14em;
  color: var(--text-2);
  position: relative;
  transition: color var(--dur) var(--ease), background var(--dur) var(--ease);
}

.nav-link:hover {
  color: var(--text);
  background: var(--bg-soft);
}

.nav-link.active {
  color: var(--text);
  font-weight: 600;
}

.nav-link.active::after {
  content: '';
  position: absolute;
  left: 14px;
  right: 14px;
  bottom: 2px;
  height: 2px;
  border-radius: 1px;
  background: var(--accent);
}

/* 右侧操作 */
.nav-actions {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}

.icon-btn {
  width: 38px;
  height: 38px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--text-2);
  border: 1px solid transparent;
  transition: all var(--dur) var(--ease);
}

.icon-btn:hover {
  color: var(--text);
  background: var(--bg-soft);
}

.accent-dot {
  width: 14px;
  height: 14px;
  border-radius: 50%;
  display: block;
  box-shadow: inset 0 0 0 2px var(--card);
  border: 1px solid var(--line);
}

/* 主题色面板 */
.theme-panel {
  padding: 4px 0;
}

.panel-label {
  font-size: 0.78rem;
  color: var(--text-3);
  letter-spacing: 0.08em;
  text-transform: uppercase;
  margin-bottom: 12px;
}

.color-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 10px;
}

.color-swatch {
  width: 30px;
  height: 30px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--white);
  transition: transform var(--dur) var(--ease);
  border: 2px solid var(--card);
  box-shadow: 0 1px 4px rgba(29, 27, 22, 0.18);
}

.color-swatch:hover {
  transform: scale(1.12);
}

.color-swatch.active {
  outline: 2px solid var(--text);
  outline-offset: 2px;
}

/* ============ 公告：浮在导航下方的第二块玻璃 ============
   与导航条共用同一套 --sg-* 液态玻璃材质和同样的「离边浮起」语言，
   形成 navigate → 公告 两片玻璃的纵向节奏，而不是一条贴边的实色通栏。
   宽度收敛到内容：短公告是一枚小胶囊，长公告到 760px 才走省略号。 */
.ticker {
  position: relative;
  z-index: calc(var(--z-nav) - 1);
  width: fit-content;
  max-width: min(calc(100% - 40px), 760px);
  margin: 12px auto 0;
  border-radius: 999px;
  color: var(--text-2);
  font-size: 0.82rem;
  line-height: 1.5;
  background: var(--sg-sheen), var(--sg-tint), var(--sg-surface);
  border: 1px solid var(--sg-edge);
  box-shadow: var(--sg-shadow), var(--sg-inner);
  backdrop-filter: var(--sg-blur-soft);
  -webkit-backdrop-filter: var(--sg-blur-soft);
  /* 不能用 overflow: hidden：它会把关闭按钮 44×44 的热区上下各裁掉 4px，
     实测圆环在 18px 处就点不中了。文字溢出的收口交给 .ticker-text 的
     省略号（见下），这里放开裁剪。 */
  overflow: visible;
}

/* 浮在首页头图上：换深色玻璃，白字才压得住，头图也能透进玻璃里 */
.ticker.overlay {
  position: fixed;
  /* 12px 导航上边距 + 导航高度 + 10px 间隔 + 状态栏避让。
     这里必须多让出 11px，而不是刚好贴着导航下沿：
     关闭按钮是 44×44 的热区、以 22px 圆点为中心，所以盒子会向上越界 11px。
     实测原来的 22px 间隔（+ 状态栏）只留出 4px 余量，按钮热区的上沿
     正好钻进导航条（z-index 100 > 公告条 99）下方，被导航吃掉 ——
     表现为「公告右上角那个 × 的上半部分点不到」。
     加 11px 让热区完整落在导航下方，视觉间距也仍然克制。 */
  top: calc(var(--nav-h) + 33px + var(--sat));
  left: 50%;
  transform: translateX(-50%);
  margin: 0;
  z-index: calc(var(--z-nav) - 1);
  background:
    radial-gradient(120% 170% at 12% 0%, rgba(255, 255, 255, 0.18) 0%, rgba(255, 255, 255, 0) 60%),
    linear-gradient(
      160deg,
      rgba(18, 15, 13, 0.44) 0%,
      rgba(14, 12, 10, 0.32) 46%,
      rgba(20, 17, 15, 0.48) 100%
    );
  border-color: rgba(255, 255, 255, 0.2);
  color: rgba(255, 255, 255, 0.9);
}

/* 滚下头图后回到浅色玻璃 */
.ticker.overlay.compact {
  background: var(--sg-sheen), var(--sg-tint), var(--sg-surface);
  border-color: var(--sg-edge);
  color: var(--text-2);
}

.ticker-inner {
  display: flex;
  align-items: center;
  gap: 10px;
  /* 右侧留 0：关闭按钮自带 44×44 的盒子（视觉圆点 22px），
     padding 会把它的热区再往里挤，导致上下被 ticker 的 overflow:hidden 裁掉。
     负 margin 已经让盒子「越界」，这里只需把文字的右侧收口。 */
  padding: 6px 0 6px 10px;
}

/* 左侧「公告」标签：品牌色玻璃小胶囊，让这条通知一眼可辨 */
.ticker-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
  padding: 2px 9px 2px 7px;
  border-radius: 999px;
  font-size: 0.68rem;
  font-weight: 700;
  letter-spacing: 0.04em;
  color: var(--accent-text);
  background: color-mix(in srgb, var(--accent) 15%, transparent);
  border: 1px solid color-mix(in srgb, var(--accent) 30%, transparent);
}

.ticker-badge em {
  font-style: normal;
}

.ticker.overlay .ticker-badge {
  color: var(--white);
  background: rgba(255, 255, 255, 0.16);
  border-color: rgba(255, 255, 255, 0.3);
}

.ticker.overlay.compact .ticker-badge {
  color: var(--accent-text);
  background: color-mix(in srgb, var(--accent) 15%, transparent);
  border-color: color-mix(in srgb, var(--accent) 30%, transparent);
}

.ticker-text {
  /* 容器不再 overflow:hidden，省略号必须由文本自己负责
     （min-width:0 是 flex 子项能收缩的前提，否则永远不换行也不省略） */
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ticker-close {
  flex-shrink: 0;
  /* 可点区域 44×44（iOS HIG / WCAG 2.5.5 的触摸下限），视觉圆点只有 22px。
     为什么用「盒子撑大 + 伪元素画点」而不是给伪元素铺一层透明热区：
     命中的是元素的盒子，透明伪元素不参与命中测试 —— 实测那样点下去
     仍然是 22×22 的区域，在真机上几乎点不中（这是本次扫出来的问题）。
     负 margin 抵消多出来的空间，公告条的行高不变。 */
  width: 44px;
  height: 44px;
  margin: -11px -11px -11px 0;
  border-radius: 50%;
  background: none;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--text-3);
  position: relative;
  transition: color var(--dur) var(--ease), transform var(--dur) var(--ease);
}

/* 视觉圆点：22px 居中，hover 高亮只画在它上面（不糊满 44px） */
.ticker-close::before {
  content: '';
  position: absolute;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: transparent;
  transition: background var(--dur) var(--ease);
}

.ticker-close:hover {
  color: var(--white);
  transform: rotate(90deg);
}

.ticker-close:hover::before {
  background: var(--accent);
}

.ticker.overlay .ticker-close {
  color: rgba(255, 255, 255, 0.72);
}

.ticker.overlay .ticker-close:hover {
  color: var(--white);
}

.ticker.overlay .ticker-close:hover::before {
  background: rgba(255, 255, 255, 0.22);
}

.ticker-slide-enter-active,
.ticker-slide-leave-active {
  transition: opacity var(--dur-base) var(--ease-out);
}

.ticker-slide-enter-from,
.ticker-slide-leave-to {
  opacity: 0;
}

/* ============ 主体 ============ */
.site-main {
  flex: 1;
  display: flex;
  flex-direction: column;
  position: relative;
  z-index: 1;
  /* flex item 默认 min-width:auto 会取内容的 min-content 宽度：
     表格 / 长 URL / 代码块会把主内容区撑得比视口宽，再被 html 的
     overflow-x: clip 裁掉（不滚动，但内容不可见）。显式 0 才允许压缩。 */
  min-width: 0;
}

.site-main.home-main {
  padding-top: 0;
}

/* 路由过渡 */
.page-enter-active,
.page-leave-active {
  transition: opacity var(--dur-base) var(--ease), transform var(--dur-base) var(--ease);
}

.page-enter-from {
  opacity: 0;
  transform: translateY(10px);
}

.page-leave-to {
  opacity: 0;
  transform: translateY(-6px);
}

/* 晕动症用户：不做位移，只保留极短淡入淡出（与 main.css 的 page-fade 降级策略一致） */
@media (prefers-reduced-motion: reduce) {
  .page-enter-active,
  .page-leave-active {
    transition: opacity var(--dur-fast) ease !important;
  }
  .page-enter-from,
  .page-leave-to {
    transform: none;
  }
}

/* ============ 页脚 ============ */
.site-footer {
  position: relative;
  z-index: 1;
  margin-top: 0;
  /* 页脚也是液态玻璃：底部透出彩色渐变底，整站材质统一 */
  background: var(--sg-sheen), var(--sg-tint), var(--sg-surface);
  border-top: 1px solid var(--sg-hairline);
  backdrop-filter: var(--sg-blur-soft);
  -webkit-backdrop-filter: var(--sg-blur-soft);
}

/* 页脚上沿的「霜」几何：**净高 0** —— 页脚位置不变，霜只盖住它上方那 44px。
   模糊与基础遮罩来自全局 `.sg-frost`；这里只改两件事：
   ① `flex: none`，别让 flex 列把它压扁（压扁了就没有渐隐带）；
   ② 遮罩前 40% 完全不糊 —— 只在贴近页脚的那一截结霜，
      否则正文最后一行会整行发虚，这对读书的人来说是「字在飘」。 */
.footer-frost {
  flex: none;
  position: relative;
  z-index: 2;
  height: 44px;
  margin-top: -44px;
  -webkit-mask-image: linear-gradient(to bottom, transparent 0%, transparent 40%, var(--black) 100%);
  mask-image: linear-gradient(to bottom, transparent 0%, transparent 40%, var(--black) 100%);
}

/* 手机上这条霜要更短：375 宽时 44px 已经吃掉约 5% 视口高度，
   而「渐隐带」在窄屏上更容易直接压住正文最后一行。
   收成 34px 并把渐隐起点推到 52% —— 真正发糊的只剩贴近页脚的 ~16px。 */
@media (max-width: 640px) {
  .footer-frost {
    height: 34px;
    margin-top: -34px;
    -webkit-mask-image: linear-gradient(to bottom, transparent 0%, transparent 52%, var(--black) 100%);
    mask-image: linear-gradient(to bottom, transparent 0%, transparent 52%, var(--black) 100%);
  }
}

.footer-inner {
  padding: 52px 24px 24px;
}

.footer-grid {
  display: grid;
  grid-template-columns: 2fr 1fr 1fr 1fr;
  gap: 36px;
  margin-bottom: 40px;
}

.footer-brand {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 12px;
}

.footer-logo {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  object-fit: cover;
}

.footer-name {
  font-weight: 700;
  font-size: 1.05rem;
}

.footer-desc {
  color: var(--text-3);
  font-size: 0.88rem;
  line-height: 1.8;
  max-width: 280px;
  margin-bottom: 16px;
}

.footer-social {
  display: flex;
  gap: 8px;
}

.social-link {
  width: 34px;
  height: 34px;
  border-radius: 8px;
  border: 1px solid var(--border);
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--text-2);
  transition: all var(--dur) var(--ease);
  background: var(--card);
}

/* RSS 订阅：橙色强调，一眼可辨 */
.social-link.rss-link {
  color: var(--orange);
}

.social-link.rss-link:hover {
  color: var(--white);
  background: var(--orange);
  border-color: var(--orange);
}

.social-link:hover {
  color: var(--accent-text);
  border-color: var(--accent);
  transform: translateY(-2px);
}

.footer-col-title {
  font-size: 0.8rem;
  font-weight: 700;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--text-3);
  margin-bottom: 16px;
}

.footer-link {
  display: block;
  color: var(--text-2);
  font-size: 0.92rem;
  padding: 4px 0;
  transition: color var(--dur) var(--ease), transform var(--dur) var(--ease);
}

.footer-link:hover {
  color: var(--accent-text);
  transform: translateX(3px);
}

.footer-stat {
  color: var(--text-2);
  font-size: 0.92rem;
  padding: 4px 0;
}

.footer-stat .num {
  font-weight: 700;
  color: var(--text);
  font-variant-numeric: tabular-nums;
}

.footer-bottom {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  padding-top: 22px;
  border-top: 1px solid var(--border);
  color: var(--text-3);
  font-size: 0.82rem;
  flex-wrap: wrap;
}

.footer-bottom-left {
  display: flex;
  align-items: center;
  gap: 16px;
  flex-wrap: wrap;
}

.footer-icp {
  color: var(--text-3);
  transition: color var(--dur) var(--ease);
}

.footer-icp:hover {
  color: var(--accent-text);
}

/* .footer-powered em 已删除：模板里 .footer-powered 是纯文本 span，其中没有 <em> 子元素 */

.nav-progress {
  position: absolute;
  left: 16px;
  right: 16px;
  top: 0;
  height: 2px;
  border-radius: 2px;
  background: var(--accent);
  transform-origin: left center;
  pointer-events: none;
}

/* 容器样式移到全局 main.css 的 .float-dock（静态容器在 index.html 里） */
.side-tools-group {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

/* 基础几何与玻璃材质来自全局 .dock-btn（main.css），这里只保留工具钮的差异态 */
.tool-btn:hover {
  color: var(--white);
  background: var(--accent-fill);
  border-color: var(--accent);
  transform: translateY(-2px);
}

.theme-tool {
  background: linear-gradient(135deg, var(--accent), color-mix(in srgb, var(--accent) 50%, var(--accent-light)));
  color: var(--white);
  border-color: transparent;
}

.theme-tool:hover {
  transform: translateY(-3px);
}

/* 阅读进度环：绕在按钮轮廓上的 SVG 环。
   容器与 .dock-btn 同为 40×40（移动端 36 随共享类一起缩）；
   环与按钮同尺寸、inset 归零，不再比别家宽出一截 */
.back-top-wrap {
  position: relative;
  width: 40px;
  height: 40px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.back-ring {
  /* 与按钮完全同心同径：viewBox 40、r=18.5（环心线压在按钮边框上） */
  position: absolute;
  inset: 0;
  /* 让进度从 12 点方向起步 */
  transform: rotate(-90deg);
  pointer-events: none;
}

.ring-track {
  fill: none;
  stroke: color-mix(in srgb, var(--border) 45%, transparent);
  stroke-width: 1.5;
}

.ring-fill {
  fill: none;
  stroke: var(--accent);
  stroke-width: 2;
  stroke-linecap: round;
  /* 不加过渡：滚动时每帧刷新，过渡被反复打断会显得发飘/卡顿 */
  transition: none;
}

.pop-enter-active,
.pop-leave-active {
  transition: all var(--dur-base) var(--ease);
}
.pop-enter-from,
.pop-leave-to {
  opacity: 0;
  transform: translateY(10px);
}

/* 汉堡按钮（移动端） */
.hamburger {
  display: none;
  flex-direction: column;
  justify-content: center;
  gap: 4px;
  width: 36px;
  height: 36px;
  padding: 8px;
  border-radius: 8px;
  transition: background var(--dur) var(--ease);
}

.hamburger span {
  display: block;
  height: 2px;
  border-radius: 1px;
  background: var(--text-2);
  transition: transform var(--dur) var(--ease), opacity var(--dur) var(--ease);
}

.hamburger.open span:nth-child(1) {
  transform: translateY(6px) rotate(45deg);
}

.hamburger.open span:nth-child(2) {
  opacity: 0;
}

.hamburger.open span:nth-child(3) {
  transform: translateY(-6px) rotate(-45deg);
}

/* 移动端抽屉菜单 */
.mobile-menu {
  display: none;
  flex-direction: column;
  /* 底部 padding 避让 Home 指示条：抽屉能滚到底，最后一项不该压在手势条下 */
  padding: 18px 22px calc(22px + var(--sab));
  /* 液态玻璃下拉抽屉 */
  background: var(--lg-sheen), var(--lg-surface);
  border-bottom: 1px solid var(--lg-edge);
  position: fixed;
  /* 紧贴导航条下沿：导航离顶 12px + 自身高度 + 状态栏避让。
     只写 var(--nav-h) 会让抽屉顶边钻进导航条下面 12px，首项被压住。 */
  top: calc(var(--nav-h) + 12px + var(--sat));
  left: 0;
  right: 0;
  z-index: calc(var(--z-nav) - 5);
  max-height: calc(100dvh - var(--nav-h) - 12px - var(--sat));
  overflow: auto;
  /* 抽屉自己滚到底就停，不要把后面的页面一起拖动（移动端尤其明显） */
  overscroll-behavior: contain;
  backdrop-filter: var(--lg-blur);
  -webkit-backdrop-filter: var(--lg-blur);
}

/* 抽屉遮罩：点击菜单外区域关闭（移动端导航完整性） */
.drawer-scrim {
  position: fixed;
  inset: 0;
  z-index: calc(var(--z-nav) - 6);
  background: var(--lg-scrim);
  backdrop-filter: var(--lg-scrim-blur);
  -webkit-backdrop-filter: var(--lg-scrim-blur);
}

.mobile-link {
  padding: 14px 8px;
  border-radius: 0;
  font-size: 1.35rem;
  font-weight: 700;
  letter-spacing: 0.04em;
  color: var(--text);
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  border-bottom: 1px solid color-mix(in srgb, var(--text) 9%, transparent);
  transition: all var(--dur) var(--ease);
}

.mobile-zh {
  font-size: 0.78rem;
  font-weight: 500;
  letter-spacing: 0.12em;
  color: var(--text-3);
}

.mobile-link.active {
  color: var(--accent-text);
  background: var(--accent-soft);
  font-weight: 600;
}

/* 抽屉内的辅助操作 */
.mobile-actions {
  display: flex;
  gap: 8px;
  padding: 10px 14px 4px;
}

.mobile-action {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 8px 14px;
  border-radius: 8px;
  border: 1px solid var(--border);
  color: var(--text-2);
  font-size: 0.86rem;
  transition: all var(--dur) var(--ease);
}

.mobile-action:hover {
  color: var(--accent-text);
  border-color: var(--accent);
  background: var(--accent-soft);
}

.narrow-only {
  display: none;
}

.drawer-enter-active,
.drawer-leave-active {
  transition: all var(--dur-base) var(--ease-out);
}

.drawer-enter-from,
.drawer-leave-to {
  opacity: 0;
  transform: translateY(-8px);
}

/* ============ 响应式 ============ */
@media (max-width: 1100px) {
  /* 1024px 实测导航右侧溢出 2px（8 个链接 + 5 个图标按钮刚好卡在边缘，
     滚动条再吃掉 10px）。只压一点内边距，不提前切到汉堡菜单 ——
     1024 是横屏平板，横排导航仍然更好用。 */
  .nav-link {
    padding-left: 9px;
    padding-right: 9px;
    letter-spacing: 0.12em;
  }
  .nav-actions {
    gap: 2px;
  }
}

@media (max-width: 900px) {
  .nav-links {
    display: none;
  }
  .hamburger {
    display: flex;
  }
  .mobile-menu {
    display: flex;
  }
  .nav-actions {
    margin-left: auto;
  }
  .footer-grid {
    grid-template-columns: 1fr 1fr;
  }
}

@media (max-width: 560px) {
  .brand-text {
    display: none;
  }
  .footer-grid {
    grid-template-columns: 1fr;
    gap: 24px;
  }
  .footer-bottom {
    flex-direction: column;
    align-items: flex-start;
  }
}

/* 320px 实测：品牌 44 + 汉堡 44 + 右侧 4 个 44px 图标按钮，
   再加 20px 组间距，总宽超过导航容器 258px 的内容宽度 ——
   documentElement.scrollWidth 比 clientWidth 多 21px，首页/文章页/友链页一致。
   键盘快捷键按钮在最窄的手机上没有可用的物理键盘，是最不该占位的入口，
   这里把它收起；同时压缩三个按钮组之间的间距，并让 .nav-actions 允许收缩
   （min-width:0），以后再加按钮也不会重新撑破容器。
   44px 触控目标保持不变，360px 以上（含 390/768）完全不受影响。 */
@media (max-width: 360px) {
  .nav-inner {
    gap: 8px;
  }
  .nav-actions {
    min-width: 0;
    flex-shrink: 1;
  }
  .shortcut-btn {
    display: none;
  }
  .narrow-only {
    display: inline-flex;
  }
  /* 抽屉里多了「快捷键」后，三个辅助按钮在 320px 下会被挤到换行，
     文字折成两行。压缩横向内边距与间距，让三项保持一行。 */
  .mobile-actions {
    gap: 6px;
  }
  .mobile-action {
    padding-left: 8px;
    padding-right: 8px;
    white-space: nowrap;
  }
}
</style>
