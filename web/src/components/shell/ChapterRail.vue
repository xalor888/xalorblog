<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { scrollToTarget } from '@/motion/lenis';

export interface ChapterItem {
  id: string;
  label: string;
}

const props = defineProps<{ chapters: ChapterItem[] }>();
const activeIdx = ref(0);
let observer: IntersectionObserver | null = null;

function jump(id: string) {
  const el = document.getElementById(id);
  if (el) scrollToTarget(el);
}

onMounted(() => {
  observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          const i = props.chapters.findIndex((c) => c.id === entry.target.id);
          if (i >= 0) activeIdx.value = i;
        }
      }
    },
    { rootMargin: '-40% 0px -45% 0px' },
  );
  for (const ch of props.chapters) {
    const el = document.getElementById(ch.id);
    if (el) observer.observe(el);
  }
});

onBeforeUnmount(() => {
  observer?.disconnect();
});
</script>

<template>
  <aside
    class="hidden 2xl:flex fixed right-5 top-1/2 -translate-y-1/2 z-[70] flex-col items-end gap-3"
    aria-label="章节导航"
  >
    <button
      v-for="(ch, idx) in chapters"
      :key="ch.id"
      type="button"
      class="group flex items-center gap-2.5 bg-transparent border-0 p-1 cursor-pointer"
      :aria-label="ch.label"
      :aria-current="activeIdx === idx ? 'true' : undefined"
      @click="jump(ch.id)"
    >
      <span
        class="text-[11px] font-data tracking-wide opacity-0 group-hover:opacity-90 transition-opacity"
        :style="{ color: 'var(--nav-ink-muted)' }"
      >
        {{ ch.label }}
      </span>
      <span
        class="block rounded-full transition-all duration-300"
        :style="{
          width: activeIdx === idx ? '8px' : '5px',
          height: activeIdx === idx ? '22px' : '5px',
          background: activeIdx === idx ? 'var(--seal)' : 'var(--nav-ink-muted)',
          opacity: activeIdx === idx ? 1 : 0.45,
        }"
      />
    </button>
  </aside>
</template>
