<script setup lang="ts">
import { DialogRoot, DialogPortal, DialogOverlay, DialogContent, DialogClose, DialogTitle } from 'reka-ui';
import { X } from 'lucide-vue-next';

defineProps<{
  open: boolean;
  src: string;
  alt?: string;
}>();
const emit = defineEmits<{ (e: 'update:open', value: boolean): void }>();
</script>

<template>
  <DialogRoot :open="open" @update:open="emit('update:open', $event)">
    <DialogPortal>
      <DialogOverlay class="fixed inset-0 z-[170] bg-black/82 backdrop-blur-[4px]" />
      <DialogContent
        aria-modal="true"
        class="fixed inset-0 z-[180] flex items-center justify-center p-4 sm:p-8 focus:outline-none"
        @click.self="emit('update:open', false)"
      >
        <DialogTitle class="sr-only">{{ alt || '图片预览' }}</DialogTitle>
        <DialogClose
          class="fixed top-5 right-5 inline-flex h-10 w-10 items-center justify-center rounded-full bg-white/12 text-white hover:bg-white/22 transition-colors cursor-pointer"
          aria-label="关闭大图预览"
        >
          <X class="w-5 h-5" />
        </DialogClose>
        <img
          v-if="src"
          :src="src"
          :alt="alt || '预览图片'"
          class="max-h-[88svh] max-w-[92vw] rounded-[var(--r-md)] object-contain shadow-2xl"
        />
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
