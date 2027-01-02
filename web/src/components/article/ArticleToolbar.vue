<script setup lang="ts">
import { Bookmark, Heart, Share2, Type } from 'lucide-vue-next';
import { readingFontSize, readingWidth } from '@/utils/readingPrefs';

defineProps<{
  likes: number;
  bookmarked: boolean;
  liking?: boolean;
}>();
const emit = defineEmits<{
  (e: 'like'): void;
  (e: 'bookmark'): void;
  (e: 'share'): void;
}>();

function cycleSize() {
  const next = readingFontSize.value === 'sm' ? 'md' : readingFontSize.value === 'md' ? 'lg' : 'sm';
  readingFontSize.value = next;
}
function cycleWidth() {
  const next = readingWidth.value === 'narrow' ? 'normal' : readingWidth.value === 'normal' ? 'wide' : 'narrow';
  readingWidth.value = next;
}
</script>

<template>
  <div class="flex flex-wrap items-center gap-2 py-6 border-y border-[var(--rule)]">
    <button type="button" class="btn-ghost" :disabled="liking" @click="emit('like')">
      <Heart class="w-4 h-4" />
      <span>赞 {{ likes }}</span>
    </button>
    <button type="button" class="btn-ghost" :class="{ '!border-[var(--seal)] !text-[var(--seal)]': bookmarked }" @click="emit('bookmark')">
      <Bookmark class="w-4 h-4" :fill="bookmarked ? 'currentColor' : 'none'" />
      <span>{{ bookmarked ? '已收藏' : '收藏' }}</span>
    </button>
    <button type="button" class="btn-ghost" @click="emit('share')">
      <Share2 class="w-4 h-4" />
      <span>复制链接</span>
    </button>
    <div class="ml-auto flex items-center gap-2">
      <button type="button" class="btn-ghost !py-1.5 !px-3 !text-xs" @click="cycleSize">
        <Type class="w-3.5 h-3.5" />
        <span>字号 {{ readingFontSize === 'sm' ? '小' : readingFontSize === 'lg' ? '大' : '中' }}</span>
      </button>
      <button type="button" class="btn-ghost !py-1.5 !px-3 !text-xs hidden sm:inline-flex" @click="cycleWidth">
        <span>宽度 {{ readingWidth === 'narrow' ? '窄' : readingWidth === 'wide' ? '宽' : '适中' }}</span>
      </button>
    </div>
  </div>
</template>
