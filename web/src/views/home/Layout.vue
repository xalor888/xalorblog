<template>
  <div class="home-layout">
    <!-- 个人主页此前没有 skip-link（博客页有）。加上，方便键盘用户
         跳过一长串导航直接读正文。实现同 site/Layout：JS 聚焦而非锚点，
         避免 hash 路由把 `#home-main` 当成路由地址。 -->
    <a class="skip-link" href="#home-main" @click.prevent="skipToMain">跳到主要内容</a>
    <header ref="navRef" class="home-nav sg-liquid" :class="{ scrolled }">
      <div class="home-container nav-inner">
        <router-link to="/" class="brand">
          <img class="brand-avatar" :src="avatar" alt="" width="28" height="28" loading="eager" fetchpriority="high" decoding="async" />
          <span class="brand-name">{{ siteName }}</span>
        </router-link>

        <nav class="nav-links" aria-label="主导航">
          <router-link
            v-for="item in localItems"
            :key="item.to"
            :to="item.to"
            class="nav-link"
            :class="{ active: isActive(item) }"
            :aria-current="isActive(item) ? 'page' : undefined"
          >{{ item.label }}</router-link>
          <a
            v-for="item in crossItems"
            :key="item.href"
            :href="item.href"
            class="nav-link cross"
            rel="noopener"
          >{{ item.label }}<XIcon name="ArrowUpRight" :size="12" /></a>
        </nav>

        <div class="nav-actions">
          <button
            class="icon-btn"
            :title="theme.mode === 'auto' ? '跟随系统 · 点击切换亮色' : theme.isDark ? '点击切换自动' : '点击切换暗色'"
            @click="theme.toggleTheme"
          >
            <XIcon :name="theme.mode === 'auto' ? 'MonitorSmartphone' : theme.isDark ? 'Sun' : 'Moon'" :size="17" />
          </button>
          <a class="icon-btn" :href="rssUrl" target="_blank" rel="noopener noreferrer" title="RSS 订阅">
            <XIcon name="Rss" :size="17" />
          </a>
          <button
            ref="hamburgerRef"
            class="hamburger"
            :class="{ open: mobileOpen }"
            :aria-expanded="mobileOpen"
            aria-controls="home-mobile-nav"
            :aria-label="mobileOpen ? '关闭菜单' : '打开菜单'"
            @click="toggleMobile"
          >
            <span></span><span></span><span></span>
          </button>
        </div>
      </div>
    </header>

    <!-- 抽屉与遮罩必须是 header 的**兄弟节点**：header 有 z-index 会形成
         层叠上下文，负 z-index 的遮罩放在里面会盖到 header 自己的背景上。 -->
    <transition name="drawer">
      <div v-if="mobileOpen" class="drawer-scrim" @click="closeMobile(false)" aria-hidden="true"></div>
    </transition>
    <transition name="drawer">
      <nav v-if="mobileOpen" id="home-mobile-nav" class="mobile-menu" aria-label="移动端导航">
        <router-link
          v-for="item in localItems"
          :key="item.to"
          :to="item.to"
          class="mobile-link"
          :class="{ active: isActive(item) }"
          :aria-current="isActive(item) ? 'page' : undefined"
          @click="closeMobile(false)"
        >{{ item.label }}</router-link>
        <a
          v-for="item in crossItems"
          :key="item.href"
          :href="item.href"
          class="mobile-link"
          @click="closeMobile(false)"
        >{{ item.label }}<XIcon name="ArrowUpRight" :size="13" /></a>
      </nav>
    </transition>

    <main id="home-main" class="home-main" tabindex="-1">
      <router-view v-slot="{ Component }">
        <transition name="page" mode="out-in" :duration="{ enter: 240, leave: 200 }">
          <component :is="Component" :key="route.path" />
        </transition>
      </router-view>
    </main>

    <footer class="home-footer">
      <div class="home-container footer-inner">
        <div class="footer-brand">
          <img class="footer-avatar" :src="avatar" alt="" width="40" height="40" loading="lazy" decoding="async" />
          <div>
            <p class="footer-name">{{ siteName }}</p>
            <p class="footer-desc">{{ siteDesc }}</p>
          </div>
        </div>

        <div class="footer-links">
          <a v-if="socialGithub" :href="socialGithub" target="_blank" rel="noopener noreferrer" class="footer-link">
            <XIcon name="Github" :size="15" /> GitHub
          </a>
          <a v-if="socialEmail" :href="`mailto:${socialEmail}`" class="footer-link">
            <XIcon name="Mail" :size="15" /> 邮箱
          </a>
          <a :href="blogUrl('articles')" class="footer-link">
            <XIcon name="FileText" :size="15" /> 博客文章
          </a>
          <a :href="blogUrl('links')" class="footer-link">
            <XIcon name="Link2" :size="15" /> 友情链接
          </a>
          <a :href="blogUrl('about')" class="footer-link">
            <XIcon name="User" :size="15" /> 关于我
          </a>
        </div>

        <!-- 摘要没加载成功时不要显示 0/0：看起来像真实数据，会误导访客 -->
        <div v-if="!home.failed" class="footer-stats">
          <span><b>{{ stats.article_count || 0 }}</b> 文章</span>
          <span><b>{{ stats.note_count || 0 }}</b> 手记</span>
          <!-- 同上：这不是「1048 天前发生了什么」，而是自建站日至今的运行天数 -->
          <span v-if="runningDays" :title="sinceHint">运行 <b>{{ runningDays }}</b> 天</span>
        </div>

        <div class="footer-bottom">
          <span>{{ footerText }}</span>
          <a v-if="icp" href="https://beian.miit.gov.cn/" target="_blank" rel="noopener noreferrer nofollow">{{ icp }}</a>
          <span class="powered">Designed with care · Vue 3</span>
        </div>
      </div>
    </footer>

    <Teleport to="#float-dock">
      <div class="side-tools-group">
        <button class="dock-btn tool-btn theme-tool" :title="theme.isDark ? '切换亮色' : '切换暗色'" @click="theme.toggleTheme">
          <XIcon :name="theme.isDark ? 'Sun' : 'Moon'" :size="18" />
        </button>
        <transition name="pop">
          <button v-if="showTop" class="dock-btn tool-btn back-top" title="回到顶部" aria-label="回到顶部" @click="scrollTop">
            <XIcon name="ArrowUp" :size="18" />
          </button>
        </transition>
      </div>
    </Teleport>
  </div>
</template>

<script setup>
import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import XIcon from '@/components/ui/XIcon.vue';
import { useLens } from '@/composables/useLens';
import { useThemeStore } from '@/stores/theme';
import { useHomeStore } from '@/stores/home';
import { rssHref } from '@/utils/siteLinks';
import { blogUrl } from '@/utils/siteLinks';

const route = useRoute();
const theme = useThemeStore();

/** 跳到主内容：只移焦点，不改 URL（hash 路由下锚点会被当成导航） */
function skipToMain(e) {
  e?.preventDefault?.();
  const main = document.getElementById('home-main');
  if (!main) return;
  main.focus({ preventScroll: true });
  main.scrollIntoView({ block: 'start', behavior: 'auto' });
}
const home = useHomeStore();
/** RSS 跟随 VITE_API_PREFIX（唯一来源见 utils/siteLinks.js） */
const rssUrl = rssHref();

/* 顶栏折射：这条是全宽顶栏，滚动时笔记标题、图片都从它底下过 ——
   和博客那条不同，这里面积更大、背后往往有真内容，所以值得挂。
   窄屏/触屏、降低透明度、增强对比下 `useLens` 会自动摘掉。 */
const navRef = ref(null);
useLens(navRef);

const mobileOpen = ref(false);
const scrolled = ref(false);
const showTop = ref(false);

/**
 * 移动菜单的开合语义与博客站 Layout 对齐。
 *
 * 为什么必须对齐：个人主页原先只有一个 `mobileOpen = !mobileOpen` ——
 * 遮罩、ESC、焦点进出全都没有。视觉上菜单能开，但键盘用户按 Tab 会跑到
 * 背后的正文里，读屏也不知道按钮再按一次会发生什么。两个站是同一个产品，
 * 同一套交互不能一边完整一边残缺。
 */
const hamburgerRef = ref(null);

function openMobile() {
  mobileOpen.value = true;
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

function onKeydown(e) {
  if (e.key === 'Escape' && mobileOpen.value) closeMobile();
}

// 本地路由项（主页域内部）；跨站项指向博客（数据仍在博客维护，见计划「友链/关于跳到博客现有页」）
const localItems = [
  { to: '/', label: '首页', exact: true },
  { to: '/notes', label: '手记' },
];
const crossItems = computed(() => [
  { href: blogUrl('articles'), label: '文章' },
  { href: blogUrl('links'), label: '友链' },
  { href: blogUrl('about'), label: '关于' },
]);

const avatar = computed(() => home.summary?.avatar || '/logo-256.webp');
const siteName = computed(() => home.summary?.site_name || 'Xalor');
const siteDesc = computed(() => home.summary?.site_desc || '手记、日常和朋友');
const socialGithub = computed(() => {
  const u = String(home.summary?.social?.github || '').trim();
  return /^https?:\/\/github\.com\/.+/i.test(u) ? u : '';
});
const socialEmail = computed(() => String(home.summary?.social?.email || '').trim());
const stats = computed(() => home.summary?.stats || {});
const runningDays = computed(() => home.summary?.running_days || 0);
const sinceHint = computed(() => {
  const d = home.summary?.since_date;
  return d ? `自 ${d} 起算的站点运行天数` : '站点运行天数';
});
const icp = computed(() => home.summary?.icp || '');
const footerText = computed(() => `© ${new Date().getFullYear()} ${siteName.value}`);

function isActive(item) {
  if (item.exact) return route.path === '/';
  return route.path.startsWith(item.to);
}

let ticking = false;
function onScroll() {
  if (ticking) return;
  ticking = true;
  requestAnimationFrame(() => {
    scrolled.value = window.scrollY > 16;
    showTop.value = window.scrollY > 480;
    ticking = false;
  });
}
function scrollTop() {
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

onMounted(() => {
  home.load();
  onScroll();
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('keydown', onKeydown);
});
onUnmounted(() => {
  window.removeEventListener('scroll', onScroll);
  window.removeEventListener('keydown', onKeydown);
});
</script>

<style scoped>
.home-layout {
  min-height: 100vh;
  min-height: 100dvh;
  display: flex;
  flex-direction: column;
  background:
    radial-gradient(900px 460px at 12% -6%, color-mix(in srgb, var(--accent) 12%, transparent), transparent 58%),
    radial-gradient(760px 520px at 92% 8%, color-mix(in srgb, var(--accent) 7%, transparent), transparent 62%),
    var(--bg);
  color: var(--text);
}

/* ============ 顶栏 ============ */
.home-nav {
  position: sticky;
  top: 0;
  z-index: var(--z-nav);
  /* 个人主页这套一直是旧材质（--blur / --glass / --card-trans），
     所以两个站点看起来像两代产品。这里换成博客那边同一套 --sg-*：
     渐变面 + 顶部镜面 + 色温 + 亮边 + 内嵌体积光 + 高饱和强模糊。 */
  background: var(--sg-sheen), var(--sg-tint), var(--sg-surface);
  border-bottom: 1px solid var(--sg-hairline);
  box-shadow: var(--sg-shadow), var(--sg-inner);
  backdrop-filter: var(--sg-blur);
  -webkit-backdrop-filter: var(--sg-blur);
  transition: box-shadow var(--dur) var(--ease), background var(--dur) var(--ease);
}
/* 滚动后不加不透明度，只把投影调深一档 —— 玻璃该透还是透 */
.home-nav.scrolled {
  box-shadow: 0 1px 2px rgba(26, 24, 20, 0.06), var(--sg-shadow), var(--sg-inner);
}
/* 折射（Chromium）：`useLens` 判定引擎后才写 data-lens —— Safari/Firefox 上
   `backdrop-filter: url(#f)` 会解析通过但不渲染，@supports 在这里是假阳性。 */
.home-nav[data-lens] {
  backdrop-filter: var(--lens-chain, var(--sg-blur));
  -webkit-backdrop-filter: var(--lens-chain, var(--sg-blur));
}
.nav-inner {
  height: 62px;
  display: flex;
  align-items: center;
  gap: 18px;
}
.brand {
  display: inline-flex;
  align-items: center;
  gap: 9px;
  /* 品牌链接也是导航入口（回首页）：原来只有 28px 高，拇指容易点到旁边的空白 */
  min-height: 44px;
  font-weight: 650;
  color: inherit;
  text-decoration: none;
  flex-shrink: 0;
}
.brand-avatar {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  object-fit: cover;
  border: 1px solid var(--border);
}
.brand-name {
  font-size: 15px;
  letter-spacing: -0.01em;
  /* 站名是后台可填的自由文本：过长时截断而不是把导航撑破 */
  max-width: 42vw;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.nav-links {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-left: auto;
}
.nav-link {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 7px 11px;
  border-radius: 999px;
  font-size: 14px;
  color: var(--text-2);
  text-decoration: none;
  transition: color var(--dur) var(--ease), background var(--dur) var(--ease);
}
.nav-link:hover {
  color: var(--text);
  background: var(--accent-soft);
}
.nav-link.active {
  color: var(--accent-deep);
  background: var(--accent-soft);
  font-weight: 600;
}
.nav-link.cross {
  color: var(--text-3);
}
.nav-actions {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-left: 6px;
}
.icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  border-radius: 50%;
  border: 1px solid transparent;
  background: transparent;
  color: var(--text-2);
  cursor: pointer;
  transition: background var(--dur) var(--ease), color var(--dur) var(--ease);
}
.icon-btn:hover {
  background: var(--accent-soft);
  color: var(--accent-deep);
}
.hamburger {
  display: none;
  flex-direction: column;
  gap: 4px;
  width: 34px;
  height: 34px;
  align-items: center;
  justify-content: center;
  background: transparent;
  border: none;
  cursor: pointer;
}
.hamburger span {
  width: 17px;
  height: 1.6px;
  border-radius: 2px;
  background: var(--text-2);
  transition: transform var(--dur) var(--ease), opacity var(--dur) var(--ease);
}
.hamburger.open span:nth-child(1) { transform: translateY(5.6px) rotate(45deg); }
.hamburger.open span:nth-child(2) { opacity: 0; }
.hamburger.open span:nth-child(3) { transform: translateY(-5.6px) rotate(-45deg); }

/* 抽屉与博客站同一套：固定层 + 遮罩 + 可滚动 + 滚到底不外溢。
   原先这里是导航条下方的「内联下拉」，只在主页出现，两站同一交互长得不一样。 */
.mobile-menu {
  display: none;
  flex-direction: column;
  gap: 2px;
  position: fixed;
  top: 62px;
  left: 0;
  right: 0;
  z-index: calc(var(--z-nav) - 5);
  max-height: calc(100dvh - 62px);
  overflow: auto;
  overscroll-behavior: contain;
  padding: 18px 20px calc(22px + var(--sab));
  background: var(--sg-sheen), var(--sg-surface);
  border-bottom: 1px solid var(--sg-hairline);
  box-shadow: var(--sg-shadow);
  backdrop-filter: var(--sg-blur);
  -webkit-backdrop-filter: var(--sg-blur);
}
.drawer-scrim {
  position: fixed;
  inset: 0;
  z-index: calc(var(--z-nav) - 6);
  background: var(--lg-scrim);
  backdrop-filter: var(--lg-scrim-blur);
  -webkit-backdrop-filter: var(--lg-scrim-blur);
}
.mobile-link {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 12px 8px;
  border-radius: var(--radius-sm);
  color: var(--text-2);
  text-decoration: none;
  font-size: 15px;
}
/* 高亮由 :class="{ active }" 显式控制：to="/" 与 to="/notes" 在 router-link-active
   里是包含匹配，/notes 下两个都会亮，必须自己判（与桌面导航同一套 isActive） */
.mobile-link.active {
  color: var(--accent-deep);
  background: var(--accent-soft);
}
.drawer-enter-active, .drawer-leave-active { transition: opacity var(--dur) var(--ease), transform var(--dur) var(--ease); }
.drawer-enter-from, .drawer-leave-to { opacity: 0; transform: translateY(-6px); }

/* ============ 主体 ============ */
.home-main {
  flex: 1;
  padding: 24px 0 52px;
  /* flex item 的默认 min-width:auto 会取内容 min-content 宽度：
     卡片/画带把 min-content 撑到 570+，main 于是比视口宽，整页横向滚动。
     显式 0 才是「允许被压缩」的意思。 */
  min-width: 0;
}
/* 路由切换：与博客一致的淡入上浮 */
.page-enter-active, .page-leave-active { transition: opacity var(--dur-base) var(--ease), transform var(--dur-base) var(--ease); }
.page-enter-from { opacity: 0; transform: translateY(8px); }
.page-leave-to { opacity: 0; transform: translateY(-4px); }

/* ============ 页脚 ============ */
.home-footer {
  position: relative;
  border-top: 1px solid var(--sg-hairline);
  background: var(--sg-sheen), var(--sg-tint), var(--sg-surface);
  box-shadow: var(--sg-shadow), var(--sg-inner);
  backdrop-filter: var(--sg-blur-soft);
  -webkit-backdrop-filter: var(--sg-blur-soft);
}
.footer-inner {
  padding: 30px 20px 26px;
  display: flex;
  flex-direction: column;
  gap: 18px;
}
.footer-brand {
  display: flex;
  align-items: center;
  gap: 12px;
}
.footer-avatar {
  width: 40px;
  height: 40px;
  border-radius: 50%;
  object-fit: cover;
  border: 1px solid var(--border);
}
.footer-name {
  font-size: 15px;
  font-weight: 650;
  margin: 0;
}
.footer-desc {
  margin: 3px 0 0;
  font-size: 13px;
  color: var(--text-3);
}
/* 站名/简介都是后台自由文本：必须能换行，否则一个 200 字不带空格的简介
   会把页脚撑到 1900px 宽，整页出现横向滚动条 */
.footer-name,
.footer-desc {
  overflow-wrap: anywhere;
}
.footer-brand { min-width: 0; }
.footer-links {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.footer-link {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: var(--card);
  color: var(--text-2);
  font-size: 13px;
  text-decoration: none;
  transition: color var(--dur) var(--ease), border-color var(--dur) var(--ease);
}
.footer-link:hover {
  color: var(--accent-deep);
  border-color: var(--accent);
}
.footer-stats {
  display: flex;
  flex-wrap: wrap;
  gap: 18px;
  font-size: 13px;
  color: var(--text-3);
}
.footer-stats b {
  color: var(--text);
  font-variant-numeric: tabular-nums;
}
.footer-bottom {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
  padding-top: 14px;
  border-top: 1px solid var(--border);
  font-size: 12.5px;
  color: var(--text-3);
}
.footer-bottom a {
  color: inherit;
  text-decoration: none;
}
.footer-bottom a:hover { color: var(--accent-deep); }
.footer-bottom .powered { margin-left: auto; }

/* ============ 悬浮工具 ============ */
.side-tools-group {
  display: flex;
  flex-direction: column;
  gap: 10px;
  align-items: center;
}
.back-top {
  opacity: 0.95;
}
.pop-enter-active, .pop-leave-active { transition: opacity var(--dur) var(--ease), transform var(--dur) var(--ease); }
.pop-enter-from, .pop-leave-to { opacity: 0; transform: scale(0.86); }

/* ============ 响应式 ============ */
@media (max-width: 900px) {
  .nav-links { display: none; }
  .hamburger { display: flex; }
  .mobile-menu { display: flex; }
  .nav-inner { justify-content: space-between; }
  .nav-actions { margin-left: auto; }
  .home-main { padding: 20px 0 42px; }
}

/* 手机上页脚不再重复名片：
   头像/站名/简介、五个跳转按钮、文章/手记/运行天数，这三块在首屏 hero 里
   刚刚出现过一遍。实测 390px 下它们把页脚撑到 430px 高（约 0.7 屏），
   读者滚到底看到的还是同一份信息 —— 只保留版权行，页脚回归「收尾」的职责。
   桌面端版式较宽、一屏能看到更多内容，重复感不明显，保持原样。 */
@media (max-width: 640px) {
  .footer-brand,
  .footer-links,
  .footer-stats { display: none; }
  .footer-inner { padding: 18px 20px 20px; gap: 0; }
  .footer-bottom { padding-top: 0; border-top: 0; }
}
@media (prefers-reduced-motion: reduce) {
  .page-enter-active, .page-leave-active,
  .drawer-enter-active, .drawer-leave-active,
  .pop-enter-active, .pop-leave-active { transition: none; }
}
</style>
