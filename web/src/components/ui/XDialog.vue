<script setup lang="ts">
import {
  DialogRoot,
  DialogPortal,
  DialogOverlay,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogClose,
} from 'reka-ui';
import { X } from 'lucide-vue-next';

withDefaults(
  defineProps<{
    open: boolean;
    title?: string;
    description?: string;
    maxWidth?: string;
  }>(),
  { maxWidth: '520px' },
);
const emit = defineEmits<{ (e: 'update:open', value: boolean): void }>();
</script>

<template>
  <DialogRoot :open="open" @update:open="emit('update:open', $event)">
    <DialogPortal>
      <DialogOverlay
        class="fixed inset-0 z-[140] bg-black/45 backdrop-blur-[3px] transition-opacity"
      />
      <DialogContent
        aria-modal="true"
        class="fixed left-1/2 top-1/2 z-[150] w-[calc(100vw-32px)] -translate-x-1/2 -translate-y-1/2 rounded-[var(--r-lg)] bg-[var(--paper-raised)] text-[var(--ink)] p-6 shadow-[var(--shadow-float)] border border-[var(--rule)] max-h-[88svh] overflow-y-auto focus:outline-none"
        :style="{ maxWidth }"
      >
        <div v-if="title" class="flex items-start justify-between gap-4 mb-4">
          <div>
            <DialogTitle class="font-display text-xl font-normal text-[var(--ink)]">
              {{ title }}
            </DialogTitle>
            <DialogDescription v-if="description" class="text-sm text-[var(--ink-muted)] mt-1">
              {{ description }}
            </DialogDescription>
          </div>
          <DialogClose
            class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--paper-wash)] hover:text-[var(--ink)] transition-colors cursor-pointer"
            aria-label="关闭对话框"
          >
            <X class="w-4 h-4" />
          </DialogClose>
        </div>
        <slot />
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
