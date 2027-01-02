<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { Pin, Heart, MapPin } from 'lucide-vue-next';
import { formatShortDate } from '@/utils/format';

const props = defineProps<{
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
  eager?: boolean;
}>();

const failedThumb = ref(false);
const failedCover = ref(false);
watch(() => [props.note.cover_thumb, props.note.cover], () => {
  failedThumb.value = false;
  failedCover.value = false;
});

const displayImg = computed(() => {
  if (!failedThumb.value && props.note.cover_thumb) return props.note.cover_thumb;
  if (!failedCover.value && props.note.cover) return props.note.cover;
  return '';
});

function onImgError() {
  if (!failedThumb.value && props.note.cover_thumb) {
    failedThumb.value = true;
    if (props.note.cover === props.note.cover_thumb) failedCover.value = true;
  } else {
    failedCover.value = true;
  }
}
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
        v-if="displayImg"
        :src="displayImg"
        :alt="note.excerpt ? note.excerpt.slice(0, 24) : '手记配图'"
        class="w-20 h-20 sm:w-24 sm:h-24 rounded-[var(--r-sm)] object-cover shrink-0 bg-[var(--paper-wash)]"
        :loading="eager ? 'eager' : 'lazy'"
        @error="onImgError"
      />
    </div>
  </router-link>
</template>
