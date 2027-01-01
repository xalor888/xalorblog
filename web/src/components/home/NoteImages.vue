<script setup lang="ts">
import { ref } from 'vue';
import ImageLightbox from '@/components/ui/ImageLightbox.vue';

defineProps<{ images: string[] }>();
const previewSrc = ref('');
const open = ref(false);

function show(src: string) {
  previewSrc.value = src;
  open.value = true;
}
</script>

<template>
  <div
    v-if="images.length"
    class="grid gap-2 mt-4"
    :class="images.length === 1 ? 'grid-cols-1 max-w-md' : images.length === 2 ? 'grid-cols-2' : 'grid-cols-3'"
  >
    <button
      v-for="(img, idx) in images"
      :key="idx"
      type="button"
      class="overflow-hidden rounded-[var(--r-sm)] bg-[var(--paper-wash)] aspect-square p-0 border-0 cursor-zoom-in"
      :aria-label="`放大查看第 ${idx + 1} 张图片`"
      @click.prevent="show(img)"
    >
      <img :src="img" :alt="`手记配图 ${idx + 1}`" class="w-full h-full object-cover hover:scale-105 transition-transform duration-300" loading="lazy" />
    </button>
    <ImageLightbox v-model:open="open" :src="previewSrc" />
  </div>
</template>
