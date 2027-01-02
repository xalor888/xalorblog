<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import { useSiteStore } from '@/stores/site';
import { statsApi } from '@/api';
import SiteMasthead from '@/components/shell/SiteMasthead.vue';
import CommandDock from '@/components/shell/CommandDock.vue';
import AmbientInkDust from '@/components/shell/AmbientInkDust.vue';
import AnnouncementBar from '@/components/shell/AnnouncementBar.vue';
import SiteFooter from '@/components/shell/SiteFooter.vue';
import SearchModal from '@/components/ui/SearchModal.vue';
import ShortcutHelp from '@/components/ui/ShortcutHelp.vue';
import AskAiDialog from '@/components/article/AskAiDialog.vue';

const site = useSiteStore();
const route = useRoute();
const searchOpen = ref(false);
const helpOpen = ref(false);
const aiOpen = ref(false);
const activeArticleSlug = computed(() =>
  route.path.startsWith('/article/') ? String(route.params.slug || '') : '',
);

const homeUrl = computed(() => String(site.settings.home_site_url || 'https://xalor.cn').replace(/\/+$/, ''));
const blogUrl = computed(() => String(site.settings.blog_site_url || ''));

const navLinks = computed(() => [
  { label: '首页', to: '/' },
  { label: '文章', to: '/articles' },
  { label: '归档', to: '/archive' },
  { label: '标签', to: '/tags' },
  { label: '友链', to: '/links' },
  { label: '留言', to: '/messages' },
  { label: '关于', to: '/about' },
  { label: '个人主页', href: homeUrl.value },
]);

const dockActions = computed(() => [
  { label: '文章', to: '/articles' },
  { label: '归档', to: '/archive' },
  { label: '收藏', to: '/bookmarks' },
  { label: '留言', to: '/messages' },
  { label: '主页', href: homeUrl.value },
]);

function onKeydown(e: KeyboardEvent) {
  const tag = (e.target as HTMLElement | null)?.tagName;
  const editing = tag === 'INPUT' || tag === 'TEXTAREA' || (e.target as HTMLElement | null)?.isContentEditable;
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    searchOpen.value = true;
    return;
  }
  if (editing) return;
  if (e.key === '/') {
    e.preventDefault();
    searchOpen.value = true;
  } else if (e.key === '?') {
    e.preventDefault();
    helpOpen.value = true;
  }
}

onMounted(() => {
  void site.fetchAll();
  void statsApi.record().catch(() => {});
  window.addEventListener('keydown', onKeydown);
});
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown);
});
</script>

<template>
  <div class="min-h-svh flex flex-col relative">
    <AmbientInkDust />

    <SiteMasthead
      :brand="String(site.settings.site_name || 'Xalor的小站')"
      brand-to="/"
      :links="navLinks"
      show-search
      @open-search="searchOpen = true"
    />

    <div class="pt-[var(--masthead-h)] relative z-10 flex-1 flex flex-col">
      <AnnouncementBar :text="String(site.settings.announcement || '')" />
      <main id="main-content" class="flex-1">
        <router-view />
      </main>
      <SiteFooter
        :footer-text="String(site.settings.footer || '')"
        :icp="String(site.settings.icp || '')"
        :home-url="homeUrl"
        :blog-url="blogUrl"
        :card-href="`${homeUrl}/#/card`"
      />
    </div>

    <CommandDock
      :actions="dockActions"
      show-search
      show-ai
      @open-search="searchOpen = true"
      @open-ai="aiOpen = true"
    />

    <SearchModal v-model:open="searchOpen" />
    <ShortcutHelp v-model:open="helpOpen" />
    <AskAiDialog v-model:open="aiOpen" :slug="activeArticleSlug" />
  </div>
</template>
