<script setup lang="ts">
import { Toaster } from 'vue-sonner';
import { useThemeStore } from '@/stores/theme';
import { routeLoading } from '@/router/factory';

defineProps<{ entry?: 'home' | 'blog' }>();
const theme = useThemeStore();
</script>

<template>
  <a href="#main-content" class="skip-link">跳到正文</a>

  <div
    v-if="routeLoading"
    class="fixed top-0 left-0 right-0 z-[180] h-[2px] bg-[var(--seal)] transition-opacity"
    role="progressbar"
    aria-label="页面加载中"
  />

  <router-view />

  <Toaster
    :theme="theme.isDark ? 'dark' : 'light'"
    position="top-center"
    :offset="76"
    rich-colors
    close-button
  />
</template>
