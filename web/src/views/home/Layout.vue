<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted } from 'vue';
import { useHomeStore } from '@/stores/home';
import SiteMasthead from '@/components/shell/SiteMasthead.vue';
import CommandDock from '@/components/shell/CommandDock.vue';
import CustomCursor from '@/components/shell/CustomCursor.vue';
import AmbientInkDust from '@/components/shell/AmbientInkDust.vue';
import SiteFooter from '@/components/shell/SiteFooter.vue';
import { mountLenis, destroyLenis } from '@/motion/lenis';

const homeStore = useHomeStore();

const blogUrl = computed(() => String(homeStore.summary?.profile?.blog_site_url || 'https://blog.xalor.cn'));
const homeUrl = computed(() => String(homeStore.summary?.profile?.home_site_url || ''));
const brandName = computed(() => String(homeStore.summary?.profile?.author_name || homeStore.summary?.profile?.site_name || 'Xalor'));

const navLinks = computed(() => [
  { label: '主页', to: '/' },
  { label: '手记', to: '/notes' },
  { label: '名片', to: '/card' },
  { label: '博客', href: blogUrl.value },
]);

const dockActions = computed(() => [
  { label: '主页', to: '/' },
  { label: '手记', to: '/notes' },
  { label: '名片', to: '/card' },
  { label: '博客', href: blogUrl.value },
]);

onMounted(() => {
  void homeStore.fetchSummary();
  void mountLenis();
});

onBeforeUnmount(() => {
  destroyLenis();
});
</script>

<template>
  <div class="min-h-svh flex flex-col relative">
    <AmbientInkDust />
    <CustomCursor />

    <SiteMasthead
      :brand="brandName"
      brand-to="/"
      :links="navLinks"
      show-clock
    />

    <div class="pt-[var(--masthead-h)] relative z-10 flex-1 flex flex-col">
      <main id="main-content" class="flex-1">
        <router-view />
      </main>
      <SiteFooter
        :footer-text="homeStore.summary?.profile?.footer"
        :icp="homeStore.summary?.profile?.icp"
        :blog-url="blogUrl"
        :home-url="homeUrl"
      />
    </div>

    <CommandDock :actions="dockActions" />
  </div>
</template>
