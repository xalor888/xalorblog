<template>
  <div class="admin-layout">
    <!-- 跳过导航：后台侧栏有 15 个入口，键盘用户 Tab 到正文要按几十次。
         与前台同一套实现：hash 路由下不能走裸锚点（会被当成路由），改为 JS 聚焦。 -->
    <a class="skip-link" href="#admin-main" @click.prevent="skipToMain">跳到主要内容</a>
    <!-- 窄屏抽屉遮罩 -->
    <transition name="fade">
      <div v-if="mobileOpen" class="side-scrim" @click="mobileOpen = false"></div>
    </transition>

    <!-- 侧边栏 -->
    <aside class="admin-side" :class="{ collapsed: collapsed && !isMobile, 'mobile-open': mobileOpen }">
      <router-link :to="adminHref('dashboard')" class="side-brand">
        <img src="/logo-256.webp" alt="logo" class="brand-mark-img" width="32" height="32" loading="eager" fetchpriority="high" decoding="async" />
        <span v-show="!collapsed || isMobile" class="brand-text">管理后台</span>
      </router-link>

      <nav class="side-nav" aria-label="后台导航">
        <template v-for="(item, idx) in menus" :key="item.path">
          <!-- 分组标题：只在进入新分组的第一项前渲染一次 -->
          <p
            v-if="item.group && (idx === 0 || menus[idx - 1].group !== item.group)"
            class="side-group"
            :class="{ hide: collapsed && !isMobile }"
          >{{ item.group }}</p>
          <router-link
            :to="adminHref(item.path)"
            class="side-link"
            active-class="active"
            :aria-current="activeMenuPath === item.path ? 'page' : undefined"
            :title="collapsed && !isMobile ? item.title : undefined"
          >
            <XIcon :name="item.icon" :size="17" />
            <span v-show="!collapsed || isMobile">{{ item.title }}</span>
            <span
              v-if="badgeFor(item)"
              class="side-badge"
              :class="{ hide: collapsed && !isMobile, error: admin.failed && badgeFor(item) === '!' }"
              :title="admin.failed && badgeFor(item) === '!' ? '待审数量获取失败，请刷新或检查服务' : ''"
            >{{ badgeFor(item) }}</span>
          </router-link>
        </template>
      </nav>

      <div class="side-bottom">
        <router-link to="/" class="side-link">
          <XIcon name="House" :size="17" />
          <span v-show="!collapsed || isMobile">返回前台</span>
        </router-link>
        <button type="button" class="side-link" @click="logout">
          <XIcon name="LogOut" :size="17" />
          <span v-show="!collapsed || isMobile">退出登录</span>
        </button>
      </div>
    </aside>

    <!-- 主区域 -->
    <div class="admin-main">
      <header class="admin-header">
        <button class="collapse-btn" :title="sideToggleTitle" :aria-label="sideToggleTitle" @click="toggleSide">
          <XIcon :name="isMobile ? 'Menu' : collapsed ? 'PanelLeftOpen' : 'PanelLeftClose'" :size="18" />
        </button>
        <!-- 用 h1 而不是 span：实测 18 个后台页里**只有登录页有 h1**，
             其余 17 页的标题都只是这个 span。读屏用户按标题导航时
             在整个后台找不到任何标题，等于无法判断自己在哪一页。
             路由 meta.title 本来就齐全（仪表盘/文章管理/写文章…），
             只是渲染成了非标题元素。改成 h1 一处修复覆盖全部 17 页。 -->
        <h1 class="header-title">{{ currentTitle }}</h1>
        <div class="header-right">
          <!-- 命令面板入口：⌘K 是后台最值得学的唯一快捷键（页面多、层级深）。
               按钮上直接写键位，用户不必先看帮助才知道有这个键。 -->
          <button
            class="theme-btn cmd-trigger"
            title="命令面板（Ctrl/Cmd K）"
            aria-label="打开命令面板"
            @click="cmdOpen = true"
          >
            <XIcon name="Search" :size="17" />
            <kbd class="cmd-trigger-kbd">{{ isMac ? '⌘K' : 'Ctrl K' }}</kbd>
          </button>
          <button
            class="theme-btn ai-trigger"
            :class="{ active: aiOpen }"
            title="AI 助手"
            aria-label="AI 助手"
            @click="aiOpen = !aiOpen"
          >
            <XIcon name="Sparkles" :size="17" />
          </button>
          <span class="admin-user">
            <span class="user-avatar">{{ (auth.user?.nickname || auth.user?.username || 'A').charAt(0).toUpperCase() }}</span>
            <span class="user-name">{{ auth.user?.nickname || auth.user?.username || 'admin' }}</span>
          </span>
          <button
            class="theme-btn"
            :title="theme.mode === 'auto' ? '跟随系统 · 点击切换亮色' : theme.isDark ? '点击切换自动' : '点击切换暗色'"
            @click="theme.toggleTheme"
          >
            <XIcon :name="theme.mode === 'auto' ? 'MonitorSmartphone' : theme.isDark ? 'Sun' : 'Moon'" :size="17" />
          </button>
          <!-- 强调色选择（与前台同一色板，localStorage 共享记忆） -->
          <div class="accent-wrap" @mouseenter="accentOpen = true" @mouseleave="accentOpen = false">
            <button class="theme-btn" title="主题强调色" @click="accentOpen = !accentOpen">
              <span class="accent-dot" :style="{ background: theme.accent }"></span>
            </button>
            <div v-if="accentOpen" class="accent-pop">
              <button
                v-for="c in THEME_COLORS"
                :key="c.value"
                class="accent-opt"
                :class="{ active: theme.accent === c.value }"
                :title="c.name"
                :style="{ background: c.value }"
                @click="theme.setAccent(c.value)"
              >
                <XIcon v-if="theme.accent === c.value" name="Check" :size="12" :stroke-width="3" />
              </button>
            </div>
          </div>
        </div>
      </header>

      <main id="admin-main" class="admin-content" tabindex="-1">
        <router-view v-slot="{ Component }">
          <transition name="page-fade" mode="out-in">
            <component :is="Component" :key="route.path" />
          </transition>
        </router-view>
      </main>
      <!-- 快捷键帮助只在按 ? / Shift+/ 时需要；首屏挂载它会连带 scrollLock + 焦点陷阱。
           改成异步组件后，键盘事件由 Layout 自己转交（见 onGlobalKeydown）。 -->
      <ShortcutHelp v-if="helpMounted" ref="helpRef" />
      <AiPanel :open="aiOpen" @close="aiOpen = false" />
      <CommandPalette
        v-if="cmdMounted"
        v-model:open="cmdOpen"
        :menus="menus"
        @new-article="router.push(adminHref('articles/new'))"
        @new-note="router.push(adminHref('notes/new'))"
      />
    </div>
  </div>
</template>

<script setup>
// ElMessageBox 的样式（含 el-button / el-input / el-overlay / el-dialog 依赖链）。
// 放在这里而不是 main.js：放进入口会让这 35,933 字节进首屏，而首屏并不需要它们。
import 'element-plus/es/components/message-box/style/css';
import { ref, computed, defineAsyncComponent, watch, watchEffect, onMounted, onUnmounted, nextTick } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import XIcon from '@/components/ui/XIcon.vue';
import { useAuthStore } from '@/stores/auth';
import { useThemeStore, THEME_COLORS } from '@/stores/theme';
import { useAdminStore } from '@/stores/admin';
import { adminHref } from '@/utils/adminPath';
import { useIsMobile } from '@/composables/useMedia';
const ShortcutHelp = defineAsyncComponent(() => import('@/components/ui/ShortcutHelp.vue'));
// 帮助弹窗的挂载开关：按下 ? 才创建（与 CommandPalette 同一策略）。
const helpMounted = ref(false);
let helpOpenRequested = false;
const helpRef = ref(null);
// 组件刚挂载时 nextTick 后 ref 才有值：把「这次按键要打开」的意图补交给它。
watch(helpMounted, async (v) => {
  if (!v || !helpOpenRequested) return;
  helpOpenRequested = false;
  await nextTick();
  helpRef.value?.openHelp?.();
});
// AiPanel 是后台最重的非首屏组件（正个 AI 面板 + Markdown 渲染栈）。首屏只需要一个
// 触发按钮，面板在第一次打开时才需要代码 —— 用异步组件把它挡在后台首屏闭包之外。
// 静态 import 时 admin Layout 会连带 marked/hljs/dompurify（约 57KB gz），
// 后台首屏预算 140KB 根本放不下；check-perf-budget.mjs 会验证这一点。
const AiPanel = defineAsyncComponent(() => import('./AiPanel.vue'));
// 命令面板同理：它含搜索/列表/焦点陷阱，只有按下 ⌘K 才值得下载。
// 首屏只留一个按钮，`cmdMounted` 在第一次打开（或预热）后置位。
const CommandPalette = defineAsyncComponent(() => import('@/components/admin/CommandPalette.vue'));

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const theme = useThemeStore();
const admin = useAdminStore();

// 窄屏（≤820px）：侧栏改为 off-canvas 抽屉，汉堡按钮开启
const isMobile = useIsMobile();
const mobileOpen = ref(false);

// AI 写作助手面板（右侧抽屉）
const aiOpen = ref(false);

// 命令面板（D1）：⌘K / Ctrl+K 打开；窄屏无物理键盘，靠头部按钮
const cmdOpen = ref(false);
const cmdMounted = ref(false);
const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || '');

watch(cmdOpen, (v) => {
  if (v) cmdMounted.value = true;
});

function onGlobalKeydown(e) {
  const tag = e.target?.tagName;
  const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable;
  // ? / Shift+/：打开快捷键帮助。帮助组件本身也监听这个键，但它现在按需挂载 ——
  // 首次按下时组件还不存在，所以由这里负责「先挂载，再让它自己处理这次按键」。
  if (!typing && (e.key === '?' || (e.key === '/' && e.shiftKey))) {
    if (!helpMounted.value) {
      e.preventDefault();
      helpOpenRequested = true;
      helpMounted.value = true;
      return;
    }
  }
  if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    cmdMounted.value = true;
    cmdOpen.value = !cmdOpen.value;
    return;
  }
  // 「/」快速打开：仅在非输入状态；编辑器里按 / 是正常打字
  if (!typing && e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey) {
    e.preventDefault();
    cmdMounted.value = true;
    cmdOpen.value = true;
    return;
  }
  // 「N」快捷键写文章：与仪表盘 tooltip 及命令面板标注的 `N` 对齐，仅在非输入态且无修饰键时生效
  if (!typing && !cmdOpen.value && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'n') {
    const target = adminHref('articles/new');
    if (route.path !== target) {
      e.preventDefault();
      router.push(target);
    }
  }
}
onMounted(() => window.addEventListener('keydown', onGlobalKeydown));
onUnmounted(() => window.removeEventListener('keydown', onGlobalKeydown));

// 侧栏折叠偏好本地记忆（每次进后台保持上次状态）
const collapsed = ref((() => {
  try { return localStorage.getItem('xalor_admin_side') === '1'; } catch (e) { return false; }
})());
watch(collapsed, (v) => {
  try {
    localStorage.setItem('xalor_admin_side', v ? '1' : '0');
  } catch (e) { /* 隐私模式忽略 */ }
});
const accentOpen = ref(false);

// 统一后台：同一个后台同时管理博客与个人主页（分组只是视觉分层，权限与路由完全一致）
const menus = [
  { path: 'dashboard', title: '仪表盘', icon: 'LayoutDashboard' },
  { path: 'notes', title: '手记管理', icon: 'Feather', group: '个人主页' },
  { path: 'notes/new', title: '写手记', icon: 'SquarePen', group: '个人主页' },
  { path: 'home-settings', title: '主页设置', icon: 'Sparkles', group: '个人主页' },
  { path: 'articles', title: '文章管理', icon: 'FileText', group: '博客' },
  { path: 'articles/new', title: '写文章', icon: 'SquarePen', group: '博客' },
  { path: 'categories', title: '分类管理', icon: 'FolderOpen', group: '博客' },
  { path: 'tags', title: '标签管理', icon: 'Tags', group: '博客' },
  { path: 'comments', title: '评论管理', icon: 'MessagesSquare', group: '博客' },
  { path: 'links', title: '友链管理', icon: 'Link2', group: '博客' },
  { path: 'messages', title: '留言管理', icon: 'MailOpen', group: '博客' },
  { path: 'images', title: '图片管理', icon: 'Image', group: '博客' },
  { path: 'security', title: '安全中心', icon: 'ShieldCheck', group: '系统' },
  { path: 'audit', title: '审计日志', icon: 'History', group: '系统' },
  { path: 'ai-usage', title: 'AI 用量', icon: 'BarChart3', group: '系统' },
  { path: 'settings', title: '站点设置', icon: 'Settings2', group: '系统' },
];

const currentTitle = computed(() => route.meta.title || '管理后台');

/**
 * 导航「当前页」：菜单里有 `articles` 与 `articles/new` 两条，
 * 前者是后者的前缀 —— 只按 startsWith 判断会让两项同时被念成「当前页」。
 * 取最长匹配，保证 aria-current 唯一。
 */
const activeMenuPath = computed(() => {
  const hit = menus
    .map((m) => ({ path: m.path, target: adminHref(m.path) }))
    .filter((m) => route.path === m.target || route.path.startsWith(`${m.target}/`))
    .sort((a, b) => b.target.length - a.target.length)[0];
  return hit ? hit.path : '';
});

/** 跳过导航：只移焦点、不碰 URL（hash 路由会把锚点当导航） */
function skipToMain(e) {
  e?.preventDefault?.();
  const main = document.getElementById('admin-main');
  if (!main) return;
  main.focus({ preventScroll: true });
  main.scrollIntoView({ block: 'start', behavior: 'auto' });
}

// 侧栏开合：窄屏切换抽屉，桌面切换折叠
const sideToggleTitle = computed(() =>
  isMobile.value ? (mobileOpen.value ? '收起菜单' : '展开菜单') : collapsed.value ? '展开侧栏' : '收起侧栏'
);
function toggleSide() {
  if (isMobile.value) mobileOpen.value = !mobileOpen.value;
  else collapsed.value = !collapsed.value;
}

// 路由跳转后收起抽屉（窄屏点完菜单立即回到内容）
watch(() => route.path, () => {
  mobileOpen.value = false;
});

// 浏览器标签页标题随后台路由联动
watchEffect(() => {
  document.title = `${currentTitle.value} · 管理后台`;
});

// 待审角标
// 拉取失败时返回 '!' 而不是空：空角标会被读成「没有待审」，
// 而实际上我们只是不知道有多少 —— 这两件事在运维意义上完全不同。
function badgeFor(item) {
  const p = admin.pending;
  const FAILED = '!';
  if (admin.failed) {
    // 只给「待审类」的三个入口打标，其余菜单没有角标语义
    return ['comments', 'links', 'messages'].includes(item.path) ? FAILED : '';
  }
  if (item.path === 'comments') return p.comments > 0 ? p.comments : '';
  if (item.path === 'links') return p.links > 0 ? p.links : '';
  if (item.path === 'messages') return p.messages > 0 ? p.messages : '';
  return '';
}

// 进入后台及路由切换时刷新待审数
admin.fetchPending();
watch(() => route.path, () => admin.fetchPending());

async function logout() {
  const { revoked } = await auth.logout();
  if (!revoked) {
    ElMessage.warning('已退出本机，但服务端会话撤销失败；请重新登录后在安全中心撤销旧会话');
  }
  router.push(adminHref('login'));
}
</script>

<style scoped>
.admin-layout {
  display: flex;
  min-height: 100vh;
  min-height: 100dvh;
  /* 双光斑背景：让玻璃卡片有「可透的内容」，玻璃感才出得来 */
  background:
    radial-gradient(900px 420px at 0% 0%, color-mix(in srgb, var(--accent) 13%, transparent), transparent 55%),
    radial-gradient(760px 520px at 100% 100%, color-mix(in srgb, var(--accent) 7%, transparent), transparent 60%),
    var(--bg);
}

/* ============ 侧边栏 ============ */
.admin-side {
  width: 232px;
  /* 液态玻璃侧栏：与卡片同套材质（更透一档，内容区在玻璃里化开） */
  background: var(--lg-sheen), var(--lg-surface);
  border-right: 1px solid var(--lg-edge);
  display: flex;
  flex-direction: column;
  position: fixed;
  top: 0;
  bottom: 0;
  left: 0;
  z-index: var(--z-nav);
  backdrop-filter: var(--lg-blur);
  -webkit-backdrop-filter: var(--lg-blur);
  transition: width var(--dur-base) var(--ease);
}

.admin-side.collapsed {
  width: 64px;
}

.side-brand {
  height: 64px;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 0 16px;
  border-bottom: 1px solid var(--border);
  flex-shrink: 0;
}

.brand-mark-img {
  width: 32px;
  height: 32px;
  border-radius: 9px;
  object-fit: cover;
  flex-shrink: 0;
}

.brand-text {
  font-weight: 700;
  font-size: 0.98rem;
  white-space: nowrap;
}

.side-nav {
  flex: 1;
  padding: 14px 10px;
  display: flex;
  flex-direction: column;
  gap: 3px;
  overflow-y: auto;
}

/* 分组标题：折叠时隐藏（只剩图标，标题会变成孤立文字） */
.side-group {
  margin: 14px 12px 6px;
  font-size: 11px;
  letter-spacing: 0.12em;
  color: var(--text-3);
  font-family: var(--font-mono);
  text-transform: uppercase;
}
.side-group:first-child { margin-top: 4px; }
.side-group.hide { display: none; }

.side-link {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 13px;
  border-radius: 10px;
  color: var(--text-2);
  font-size: 0.9rem;
  cursor: pointer;
  transition: all var(--dur) var(--ease);
  white-space: nowrap;
  border: none;
  background: transparent;
  text-align: left;
  width: 100%;
}

.side-link:hover {
  color: var(--text);
  background: color-mix(in srgb, var(--card) 55%, transparent);
}

.side-link.active {
  color: var(--accent-text);
  /* 选中态 = 一小片更实的玻璃：半透明品牌色 + 顶部高光边 */
  background: linear-gradient(150deg, color-mix(in srgb, var(--accent) 16%, transparent), color-mix(in srgb, var(--accent) 9%, transparent));
  box-shadow: inset 0 1px 0 color-mix(in srgb, var(--lg-edge) 70%, transparent);
  font-weight: 600;
}

/* 待审角标 */
.side-badge.error {
  /* 失败态用红底而不是品牌色：它表示「不知道」，不是「有 N 条等你处理」 */
  background: var(--el-color-danger, var(--danger-soft));
  color: var(--white);
  font-weight: 800;
}

.side-badge {
  margin-left: auto;
  min-width: 20px;
  height: 20px;
  padding: 0 6px;
  border-radius: 999px;
  background: var(--accent-fill);
  color: var(--white);
  font-size: 0.72rem;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.side-badge.hide {
  display: none;
}

.side-bottom {
  padding: 14px 10px;
  border-top: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  gap: 3px;
}

/* ============ 主区域 ============ */
.admin-main {
  flex: 1;
  /* 与侧栏同宽（原来 224 比侧栏 232 窄 8px，侧栏会压住内容左缘） */
  margin-left: 232px;
  min-width: 0;
  display: flex;
  flex-direction: column;
  transition: margin-left var(--dur-base) var(--ease);
}

.admin-side.collapsed + .admin-main {
  margin-left: 64px;
}

.admin-header {
  height: 64px;
  background: var(--lg-sheen), var(--lg-surface);
  backdrop-filter: var(--lg-blur);
  -webkit-backdrop-filter: var(--lg-blur);
  border-bottom: 1px solid var(--lg-edge);
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 0 24px;
  position: sticky;
  top: 0;
  z-index: calc(var(--z-nav) - 10);
}

.collapse-btn {
  width: 34px;
  height: 34px;
  border-radius: 8px;
  color: var(--text-2);
  display: flex;
  align-items: center;
  justify-content: center;
  transition: all var(--dur) var(--ease);
}

.collapse-btn:hover {
  color: var(--text);
  background: var(--bg-soft);
}

.header-title {
  font-weight: 650;
  font-size: 0.98rem;
  /* 现在是 h1：清掉浏览器默认的 margin，否则顶栏会被撑高。
     视觉尺寸沿用原来的 0.98rem，不因为换成 h1 而变大 ——
     这里要的是语义，不是更大的字。 */
  margin: 0;
  line-height: 1.3;
}

.header-right {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 10px;
}

.admin-user {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  color: var(--text-2);
  font-size: 0.88rem;
  background: var(--bg-soft);
  padding: 5px 14px 5px 5px;
  border-radius: 999px;
}

.user-avatar {
  width: 26px;
  height: 26px;
  border-radius: 50%;
  background: var(--accent-fill);
  color: var(--white);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 0.76rem;
  font-weight: 700;
}

.theme-btn {
  width: 34px;
  height: 34px;
  border-radius: 8px;
  color: var(--text-2);
  display: flex;
  align-items: center;
  justify-content: center;
  transition: all var(--dur) var(--ease);
}

.theme-btn:hover {
  color: var(--text);
  background: var(--bg-soft);
}

/* AI 助手：打开时点亮，一眼看出面板是开着的 */
.ai-trigger.active {
  color: var(--accent-text);
  background: var(--accent-soft);
}

/* 强调色选择器 */
.accent-wrap {
  position: relative;
}

.accent-dot {
  width: 14px;
  height: 14px;
  border-radius: 50%;
  border: 2px solid var(--card);
  box-shadow: 0 0 0 1px var(--border);
}

.accent-pop {
  position: absolute;
  right: 0;
  top: calc(100% + 8px);
  z-index: var(--z-float);
  display: grid;
  grid-template-columns: repeat(4, 26px);
  gap: 8px;
  padding: 10px;
  /* 液态玻璃气泡 */
  background: var(--lg-sheen), var(--lg-surface-pop);
  border: 1px solid var(--lg-edge);
  border-radius: var(--lg-radius-sm);
  box-shadow: var(--lg-inner), var(--lg-shadow-pop);
  backdrop-filter: var(--lg-blur-pop);
  -webkit-backdrop-filter: var(--lg-blur-pop);
}

.accent-opt {
  width: 26px;
  height: 26px;
  border-radius: 50%;
  border: none;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--white);
  transition: transform var(--dur-fast) var(--ease);
}

.accent-opt:hover {
  transform: scale(1.15);
}

.accent-opt.active {
  outline: 2px solid var(--text);
  outline-offset: 2px;
}

.admin-content {
  flex: 1;
  padding: 28px;
  min-width: 0;
  min-height: 0;
  overflow: auto;
}

/* 超宽屏：内容限宽居中，避免表格行过长影响可读性 */
@media (min-width: 1600px) {
  .admin-content {
    max-width: 1480px;
    margin: 0 auto;
    width: 100%;
  }
}

/* 窄屏抽屉遮罩 */
.side-scrim {
  position: fixed;
  inset: 0;
  z-index: calc(var(--z-nav) - 1);
  background: var(--lg-scrim, rgba(0, 0, 0, 0.45));
}

.fade-enter-active,
.fade-leave-active {
  transition: opacity var(--dur-base) var(--ease);
}
.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}

@media (max-width: 820px) {
  /* 侧栏改为 off-canvas 抽屉：完整宽度 + 全部文字与待审徽标可见，
     旧的「图标条 + 文字隐藏」让待审数在手机上彻底看不见 */
  .admin-side {
    width: 232px;
    transform: translateX(-105%);
    transition: transform var(--dur-slow) var(--ease);
  }
  .admin-side.collapsed {
    width: 232px; /* 抽屉态不受桌面折叠记忆影响 */
  }
  .admin-side.mobile-open {
    transform: translateX(0);
    box-shadow: 0 12px 48px rgba(0, 0, 0, 0.3);
  }
  .admin-side .brand-text,
  .admin-side .side-link span {
    display: inline-flex !important; /* 覆盖 v-show 的行内 display:none */
  }
  .admin-main {
    margin-left: 0 !important; /* 抽屉不占位，内容全宽 */
  }
  .admin-header {
    padding: 0 14px;
    gap: 10px;
  }
  .admin-user {
    padding: 5px;
    border-radius: 50%;
  }
  .admin-user .user-name {
    display: none; /* 只留头像，昵称挤占顶栏空间 */
  }
  .admin-content {
    padding: 14px;
  }
}
</style>
