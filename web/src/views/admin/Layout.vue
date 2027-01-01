<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import {
  LayoutDashboard,
  FileText,
  Feather,
  Sparkles,
  Home,
  FolderTree,
  Tags,
  MessageSquare,
  Mail,
  Link2,
  Image as ImageIcon,
  Shield,
  ScrollText,
  Activity,
  Settings,
  LogOut,
  Menu,
  Sun,
  Moon,
  Monitor,
  ExternalLink,
} from 'lucide-vue-next';
import { useAuthStore } from '@/stores/auth';
import { useThemeStore } from '@/stores/theme';
import { adminHref } from '@/utils/adminPath';
import XDrawer from '@/components/ui/XDrawer.vue';

const router = useRouter();
const auth = useAuthStore();
const theme = useThemeStore();
const drawerOpen = ref(false);

const groups = computed(() => [
  {
    label: '内容',
    items: [
      { label: '概览', to: adminHref('dashboard'), icon: LayoutDashboard },
      { label: '文章管理', to: adminHref('articles'), icon: FileText },
      { label: '手记管理', to: adminHref('notes'), icon: Feather },
      { label: '项目展示', to: adminHref('projects'), icon: Sparkles },
      { label: '主页与名片', to: adminHref('home-settings'), icon: Home },
      { label: '分类', to: adminHref('categories'), icon: FolderTree },
      { label: '标签', to: adminHref('tags'), icon: Tags },
    ],
  },
  {
    label: '互动与媒体',
    items: [
      { label: '评论审核', to: adminHref('comments'), icon: MessageSquare },
      { label: '留言审核', to: adminHref('messages'), icon: Mail },
      { label: '友链管理', to: adminHref('links'), icon: Link2 },
      { label: '媒体库', to: adminHref('images'), icon: ImageIcon },
    ],
  },
  {
    label: '系统',
    items: [
      { label: '安全中心', to: adminHref('security'), icon: Shield },
      { label: '审计日志', to: adminHref('audit'), icon: ScrollText },
      { label: 'AI 用量', to: adminHref('ai-usage'), icon: Activity },
      { label: '站点设置', to: adminHref('settings'), icon: Settings },
    ],
  },
]);

async function onLogout() {
  await auth.logout();
  router.replace(adminHref('login'));
}
</script>

<template>
  <div class="min-h-svh flex bg-[var(--paper)] text-[var(--ink)]">
    <!-- 桌面端侧栏 -->
    <aside class="hidden lg:flex flex-col w-60 shrink-0 border-r border-[var(--rule)] bg-[var(--paper-raised)] sticky top-0 h-svh overflow-y-auto">
      <div class="px-5 h-16 flex items-center gap-2.5 border-b border-[var(--rule)] shrink-0">
        <img src="/logo-256.webp" alt="Xalor" class="w-7 h-7 rounded-full object-cover" />
        <span class="inline-flex items-baseline gap-1 leading-none">
          <span class="font-logo text-[1.72rem] pr-[0.04em]">Xalor</span>
          <span class="font-editorial text-[0.95rem] text-[var(--ink-soft)]">后台</span>
        </span>
      </div>

      <nav class="flex-1 p-3 space-y-5" aria-label="后台导航">
        <div v-for="g in groups" :key="g.label">
          <div class="px-3 mb-1.5 text-[11px] font-medium text-[var(--ink-muted)]">{{ g.label }}</div>
          <div class="space-y-0.5">
            <router-link
              v-for="item in g.items"
              :key="item.to"
              :to="item.to"
              class="flex items-center gap-2.5 px-3 py-2 rounded-[var(--r-sm)] text-sm text-[var(--ink-soft)] hover:text-[var(--ink)] hover:bg-[var(--paper-wash)] no-underline transition-colors"
              active-class="!bg-[var(--ink)] !text-[var(--paper)]"
            >
              <component :is="item.icon" class="w-4 h-4 shrink-0" />
              <span>{{ item.label }}</span>
            </router-link>
          </div>
        </div>
      </nav>

      <div class="p-3 border-t border-[var(--rule)] flex items-center justify-between gap-2">
        <a href="#/" class="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs text-[var(--ink-muted)] hover:text-[var(--ink)] no-underline">
          <ExternalLink class="w-3.5 h-3.5" /> 前台
        </a>
        <button
          type="button"
          class="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs text-[var(--danger)] hover:bg-[var(--danger-soft)] bg-transparent border-0 cursor-pointer"
          @click="onLogout"
        >
          <LogOut class="w-3.5 h-3.5" /> 退出
        </button>
      </div>
    </aside>

    <!-- 主内容区 -->
    <div class="flex-1 min-w-0 flex flex-col">
      <header class="h-16 px-4 sm:px-8 border-b border-[var(--rule)] bg-[var(--paper-raised)]/85 backdrop-blur-md sticky top-0 z-40 flex items-center justify-between gap-4">
        <div class="flex items-center gap-3">
          <button
            type="button"
            class="lg:hidden inline-flex h-9 w-9 items-center justify-center rounded-full hover:bg-[var(--paper-wash)] bg-transparent border-0 cursor-pointer"
            aria-label="打开菜单"
            @click="drawerOpen = true"
          >
            <Menu class="w-5 h-5" />
          </button>
          <span class="font-display text-base sm:text-lg truncate">{{ $route.meta.title || '管理后台' }}</span>
        </div>

        <div class="flex items-center gap-2">
          <button
            type="button"
            class="inline-flex h-9 w-9 items-center justify-center rounded-full hover:bg-[var(--paper-wash)] bg-transparent border-0 cursor-pointer"
            aria-label="切换主题"
            @click="theme.cycleMode()"
          >
            <Sun v-if="theme.mode === 'light'" class="w-4 h-4" />
            <Moon v-else-if="theme.mode === 'dark'" class="w-4 h-4" />
            <Monitor v-else class="w-4 h-4" />
          </button>
          <span class="hidden sm:inline text-xs text-[var(--ink-muted)] font-data">
            {{ auth.user?.username || 'admin' }}
          </span>
        </div>
      </header>

      <main class="flex-1 p-4 sm:p-8 max-w-6xl w-full mx-auto">
        <router-view />
      </main>
    </div>

    <XDrawer v-model:open="drawerOpen" title="Xalor 后台" side="left">
      <nav class="space-y-4">
        <div v-for="g in groups" :key="g.label">
          <div class="px-2 mb-1 text-[11px] text-[var(--ink-muted)]">{{ g.label }}</div>
          <div class="space-y-0.5">
            <router-link
              v-for="item in g.items"
              :key="item.to"
              :to="item.to"
              class="flex items-center gap-2.5 px-3 py-2 rounded text-sm text-[var(--ink-soft)] hover:bg-[var(--paper-wash)] no-underline"
              active-class="!bg-[var(--ink)] !text-[var(--paper)]"
              @click="drawerOpen = false"
            >
              <component :is="item.icon" class="w-4 h-4" />
              <span>{{ item.label }}</span>
            </router-link>
          </div>
        </div>
        <button type="button" class="btn-ghost w-full !text-[var(--danger)] mt-4" @click="onLogout">
          <LogOut class="w-4 h-4" /> 退出登录
        </button>
      </nav>
    </XDrawer>
  </div>
</template>
