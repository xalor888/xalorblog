<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { prefersReducedMotion } from '@/motion/lenis';

const props = withDefaults(
  defineProps<{
    lines: string[];
    tag?: 'h1' | 'h2' | 'h3' | 'span';
    delay?: number;
    active?: boolean;
  }>(),
  { tag: 'h2', delay: 0, active: true },
);

const rootRef = ref<HTMLElement | null>(null);
const inView = ref(false);
const shown = ref(false);
let io: IntersectionObserver | null = null;

function sync() {
  if (prefersReducedMotion()) {
    shown.value = true;
    return;
  }
  if (inView.value && props.active) {
    shown.value = true;
    io?.disconnect();
  }
}

watch(() => props.active, sync);

function checkAlreadyVisible() {
  const el = rootRef.value;
  if (!el || shown.value) return;
  const r = el.getBoundingClientRect();
  const vh = window.innerHeight || 900;
  if (r.top < vh * 1.05) {
    inView.value = true;
    sync();
  }
}

onMounted(() => {
  if (prefersReducedMotion()) {
    shown.value = true;
    return;
  }
  io = new IntersectionObserver(
    (entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        inView.value = true;
        sync();
      }
    },
    { threshold: 0.05, rootMargin: '80px 0px 80px 0px' },
  );
  if (rootRef.value) io.observe(rootRef.value);
  checkAlreadyVisible();
  window.addEventListener('scroll', checkAlreadyVisible, { passive: true });
});

onBeforeUnmount(() => {
  io?.disconnect();
  window.removeEventListener('scroll', checkAlreadyVisible);
});
</script>

<template>
  <component :is="tag" ref="rootRef" class="m-0">
    <span v-for="(line, i) in lines" :key="i" class="hl-mask">
      <span
        class="hl-line"
        :class="{ 'is-shown': shown }"
        :style="{ transitionDelay: `${delay + i * 95}ms` }"
      >
        {{ line }}
      </span>
    </span>
  </component>
</template>
