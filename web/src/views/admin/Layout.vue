<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { TooltipProvider } from 'reka-ui';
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
  Search,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  ChevronRight,
} from 'lucide-vue-next';
import { useAuthStore } from '@/stores/auth';
import { useThemeStore } from '@/stores/theme';
import { adminHref } from '@/utils/adminPath';
import XDrawer from '@/components/ui/XDrawer.vue';
import UiTooltip from '@/components/admin/ui/UiTooltip.vue';
import UiDropdownMenu, { type DropdownEntry } from '@/components/admin/ui/UiDropdownMenu.vue';
import UiButton from '@/components/admin/ui/UiButton.vue';
import AdminCommandPalette, { type CommandItem } from '@/components/admin/ui/AdminCommandPalette.vue';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const theme = useThemeStore();

const drawerOpen = ref(false);
const collapsed = ref(false);
const cmdOpen = ref(false);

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
      { label: 'AI 工作台', to: adminHref('ai-studio'), icon: Sparkles },
      { label: 'AI 用量', to: adminHref('ai-usage'), icon: Activity },
      { label: '站点设置', to: adminHref('settings'), icon: Settings },
    ],
  },
]);

const commandItems = computed<CommandItem[]>(() => {
  const navItems: CommandItem[] = groups.value.flatMap((g) =>
    g.items.map((it) => ({
      id: `nav-${it.to}`,
      group: g.label,
      label: it.label,
      icon: it.icon,
      action: () => router.push(it.to),
    })),
  );
  return [
    { id: 'act-new-article', group: '快捷操作', label: '新建文章', keywords: 'new article post', icon: Plus, action: () => router.push(adminHref('articles/new')) },
    { id: 'act-new-note', group: '快捷操作', label: '新建手记', keywords: 'new note', icon: Feather, action: () => router.push(adminHref('notes/new')) },
    { id: 'act-theme', group: '快捷操作', label: '切换明暗主题', keywords: 'theme dark light', icon: theme.isDark ? Sun : Moon, action: () => theme.cycleMode() },
    { id: 'act-site', group: '快捷操作', label: '打开前台首页', keywords: 'home site', icon: ExternalLink, action: () => window.open('#/', '_blank') },
    ...navItems,
  ];
});

const userMenuItems = computed<DropdownEntry[]>(() => [
  { label: '查看前台', icon: ExternalLink, onSelect: () => window.open('#/', '_blank') },
  { label: '站点设置', icon: Settings, onSelect: () => router.push(adminHref('settings')) },
  { separator: true },
  { label: '退出登录', icon: LogOut, danger: true, onSelect: onLogout },
]);

function isActive(to: string): boolean {
  return route.path === to || route.path.startsWith(`${to}/`);
}

function onKeydown(e: KeyboardEvent) {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    cmdOpen.value = !cmdOpen.value;
  }
}

async function onLogout() {
  await auth.logout();
  router.replace(adminHref('login'));
}

onMounted(() => window.addEventListener('keydown', onKeydown));
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown));
</script>

<template>
  <TooltipProvider>
    <div class="min-h-svh flex bg-[var(--paper)] text-[var(--ink)]">
      <!-- 桌面端可折叠侧栏 -->
      <aside
        class="hidden lg:flex flex-col shrink-0 border-r border-[var(--rule)] bg-[var(--paper-raised)] sticky top-0 h-svh overflow-y-auto transition-[width] duration-200 ease-out"
        :class="collapsed ? 'w-[68px]' : 'w-[236px]'"
      >
        <div
          class="h-14 flex items-center border-b border-[var(--rule)] shrink-0"
          :class="collapsed ? 'justify-center px-2' : 'justify-between px-4'"
        >
          <router-link :to="adminHref('dashboard')" class="inline-flex items-center gap-2.5 no-underline min-w-0">
            <img src="/logo.png" alt="Xalor" class="w-7 h-7 rounded-full object-cover ring-1 ring-[var(--rule)] shrink-0" />
            <span v-if="!collapsed" class="inline-flex items-baseline gap-1 leading-none truncate">
              <span class="font-logo text-[1.6rem] pr-[0.04em]">Xalor</span>
              <span class="text-xs font-medium text-[var(--ink-muted)]">后台</span>
            </span>
          </router-link>
          <button
            v-if="!collapsed"
            type="button"
            class="inline-flex h-7 w-7 items-center justify-center rounded-[var(--r-sm)] text-[var(--ink-muted)] hover:bg-[var(--paper-wash)] hover:text-[var(--ink)] bg-transparent border-0 cursor-pointer"
            aria-label="收起侧栏"
            @click="collapsed = true"
          >
            <PanelLeftClose class="w-4 h-4" />
          </button>
        </div>

        <nav class="flex-1 p-2.5 space-y-5" aria-label="后台导航">
          <div v-for="g in groups" :key="g.label">
            <div v-if="!collapsed" class="px-2.5 mb-1.5 text-[11px] font-medium text-[var(--ink-muted)]">
              {{ g.label }}
            </div>
            <div class="space-y-0.5">
              <UiTooltip v-for="item in g.items" :key="item.to" :text="item.label" :disabled="!collapsed">
                <router-link
                  :to="item.to"
                  class="flex items-center gap-2.5 h-9 rounded-[var(--r-sm)] text-[13px] no-underline transition-colors"
                  :class="[
                    collapsed ? 'justify-center px-0' : 'px-2.5',
                    isActive(item.to)
                      ? 'bg-[var(--ink)] text-[var(--paper)] font-medium'
                      : 'text-[var(--ink-soft)] hover:text-[var(--ink)] hover:bg-[var(--paper-wash)]',
                  ]"
                >
                  <component :is="item.icon" class="w-4 h-4 shrink-0" />
                  <span v-if="!collapsed" class="truncate">{{ item.label }}</span>
                </router-link>
              </UiTooltip>
            </div>
          </div>
        </nav>

        <div class="p-2.5 border-t border-[var(--rule)] flex items-center" :class="collapsed ? 'justify-center' : 'justify-between gap-2'">
          <UiTooltip v-if="collapsed" text="展开侧栏">
            <button
              type="button"
              class="inline-flex h-8 w-8 items-center justify-center rounded-[var(--r-sm)] text-[var(--ink-muted)] hover:bg-[var(--paper-wash)] hover:text-[var(--ink)] bg-transparent border-0 cursor-pointer"
              aria-label="展开侧栏"
              @click="collapsed = false"
            >
              <PanelLeftOpen class="w-4 h-4" />
            </button>
          </UiTooltip>
          <template v-else>
            <a href="#/" class="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[var(--r-sm)] text-xs text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--paper-wash)] no-underline transition-colors">
              <ExternalLink class="w-3.5 h-3.5" /> 前台
            </a>
            <button
              type="button"
              class="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[var(--r-sm)] text-xs text-[var(--danger)] hover:bg-[var(--danger-soft)] bg-transparent border-0 cursor-pointer transition-colors"
              @click="onLogout"
            >
              <LogOut class="w-3.5 h-3.5" /> 退出
            </button>
          </template>
        </div>
      </aside>

      <!-- 主工作区 -->
      <div class="flex-1 min-w-0 flex flex-col">
        <header class="h-14 px-4 sm:px-7 border-b border-[var(--rule)] bg-[var(--paper-raised)]/85 backdrop-blur-md sticky top-0 z-40 flex items-center justify-between gap-3">
          <div class="flex items-center gap-2 min-w-0">
            <UiButton
              variant="ghost"
              size="icon"
              class="lg:hidden"
              aria-label="打开菜单"
              @click="drawerOpen = true"
            >
              <Menu class="w-5 h-5" />
            </UiButton>
            <span class="hidden sm:inline text-xs text-[var(--ink-muted)]">后台</span>
            <ChevronRight class="hidden sm:inline w-3.5 h-3.5 text-[var(--ink-muted)]/60" />
            <span class="text-sm font-medium text-[var(--ink)] truncate">{{ route.meta.title || '概览' }}</span>
          </div>

          <div class="flex items-center gap-2 shrink-0">
            <button
              type="button"
              class="inline-flex items-center gap-2 h-8 px-2.5 sm:px-3 rounded-[var(--r-sm)] border border-[var(--rule-strong)] bg-[var(--paper)] text-xs text-[var(--ink-muted)] hover:text-[var(--ink)] hover:border-[var(--ink)]/30 transition-colors cursor-pointer"
              aria-label="打开命令面板"
              @click="cmdOpen = true"
            >
              <Search class="w-3.5 h-3.5" />
              <span class="hidden sm:inline">快捷跳转…</span>
              <kbd class="hidden md:inline-flex items-center px-1 rounded bg-[var(--paper-wash)] font-data text-[10px]">⌘K</kbd>
            </button>

            <UiButton variant="ghost" size="icon" aria-label="切换主题" @click="theme.cycleMode()">
              <Sun v-if="theme.mode === 'light'" class="w-4 h-4" />
              <Moon v-else-if="theme.mode === 'dark'" class="w-4 h-4" />
              <Monitor v-else class="w-4 h-4" />
            </UiButton>

            <UiDropdownMenu :items="userMenuItems">
              <button
                type="button"
                class="inline-flex items-center gap-2 h-8 pl-1 pr-2 rounded-full border border-transparent hover:border-[var(--rule)] hover:bg-[var(--paper-wash)]/70 transition-colors bg-transparent cursor-pointer"
                aria-label="账号菜单"
              >
                <img src="/logo.png" alt="管理员" class="w-6 h-6 rounded-full object-cover ring-1 ring-[var(--rule)]" />
                <span class="hidden sm:inline text-xs font-medium text-[var(--ink)]">{{ auth.user?.username || 'admin' }}</span>
              </button>
            </UiDropdownMenu>
          </div>
        </header>

        <main class="flex-1 p-4 sm:p-7 max-w-[1320px] w-full mx-auto">
          <router-view v-slot="{ Component }">
            <Transition
              mode="out-in"
              enter-active-class="transition-all duration-180 ease-out"
              leave-active-class="transition-all duration-120 ease-in"
              enter-from-class="opacity-0 translate-y-1.5"
              leave-to-class="opacity-0 -translate-y-1"
            >
              <component :is="Component" />
            </Transition>
          </router-view>
        </main>
      </div>

      <AdminCommandPalette v-model:open="cmdOpen" :items="commandItems" />

      <XDrawer v-model:open="drawerOpen" title="Xalor 后台" side="left">
        <nav class="space-y-4">
          <div v-for="g in groups" :key="g.label">
            <div class="px-2 mb-1 text-[11px] text-[var(--ink-muted)]">{{ g.label }}</div>
            <div class="space-y-0.5">
              <router-link
                v-for="item in g.items"
                :key="item.to"
                :to="item.to"
                class="flex items-center gap-2.5 px-3 py-2 rounded-[var(--r-sm)] text-sm no-underline"
                :class="isActive(item.to) ? 'bg-[var(--ink)] text-[var(--paper)] font-medium' : 'text-[var(--ink-soft)] hover:bg-[var(--paper-wash)]'"
                @click="drawerOpen = false"
              >
                <component :is="item.icon" class="w-4 h-4" />
                <span>{{ item.label }}</span>
              </router-link>
            </div>
          </div>
          <UiButton variant="destructive" class="w-full mt-4" @click="onLogout">
            <LogOut class="w-4 h-4" /> 退出登录
          </UiButton>
        </nav>
      </XDrawer>
    </div>
  </TooltipProvider>
</template>
