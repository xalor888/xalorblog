<script setup lang="ts">
import { Pin, Heart, MapPin } from 'lucide-vue-next';
import { formatShortDate } from '@/utils/format';

defineProps<{
  note: {
    id: number;
    excerpt: string;
    cover_thumb?: string;
    cover?: string;
    image_count?: number;
    mood?: string;
    location?: string;
    likes?: number;
    is_pinned?: boolean;
    published_at?: string | null;
  };
}>();
</script>

<template>
  <router-link
    :to="`/notes/${note.id}`"
    class="block py-6 border-b border-[var(--rule)] no-underline group"
  >
    <div class="flex items-start justify-between gap-5">
      <div class="min-w-0 flex-1">
        <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-data text-[var(--ink-muted)] mb-2">
          <span>{{ formatShortDate(note.published_at) }}</span>
          <span v-if="note.is_pinned" class="inline-flex items-center gap-1 text-[var(--seal)]">
            <Pin class="w-3 h-3" /> 置顶
          </span>
          <span v-if="note.mood">{{ note.mood }}</span>
          <span v-if="note.location" class="inline-flex items-center gap-0.5">
            <MapPin class="w-3 h-3" /> {{ note.location }}
          </span>
        </div>
        <p class="font-editorial text-base leading-relaxed text-[var(--ink)] group-hover:text-[var(--seal)] transition-colors m-0 line-clamp-3">
          {{ note.excerpt }}
        </p>
        <div v-if="note.likes" class="mt-2.5 inline-flex items-center gap-1 text-xs font-data text-[var(--ink-muted)]">
          <Heart class="w-3 h-3" /> {{ note.likes }}
        </div>
      </div>

      <img
        v-if="note.cover_thumb || note.cover"
        :src="note.cover_thumb || note.cover"
        :alt="note.excerpt ? note.excerpt.slice(0, 24) : '手记配图'"
        class="w-20 h-20 sm:w-24 sm:h-24 rounded-[var(--r-sm)] object-cover shrink-0 bg-[var(--paper-wash)]"
        loading="lazy"
      />
    </div>
  </router-link>
</template>
