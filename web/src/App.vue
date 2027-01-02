<script setup lang="ts">
import { defineAsyncComponent } from 'vue';
import { Toaster } from 'vue-sonner';
import { useThemeStore } from '@/stores/theme';
import { routeLoading } from '@/router/factory';
import { confirmState } from '@/utils/confirm';

defineProps<{ entry?: 'home' | 'blog' }>();
const theme = useThemeStore();
const XConfirmHost = defineAsyncComponent(() => import('@/components/ui/XConfirmHost.vue'));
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

  <XConfirmHost v-if="confirmState.open" />

  <Toaster
    :theme="theme.isDark ? 'dark' : 'light'"
    position="bottom-right"
    :offset="20"
    close-button
    :toast-options="{
      style: {
        background: 'var(--paper-raised)',
        color: 'var(--ink)',
        border: '1px solid var(--rule-strong)',
        boxShadow: 'var(--shadow-float)',
        borderRadius: '14px',
        fontFamily: 'var(--font-sans)',
      },
    }"
  />
</template>
