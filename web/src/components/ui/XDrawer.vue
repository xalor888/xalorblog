<script setup lang="ts">
import {
  DialogRoot,
  DialogPortal,
  DialogOverlay,
  DialogContent,
  DialogTitle,
  DialogClose,
} from 'reka-ui';
import { X } from 'lucide-vue-next';

withDefaults(
  defineProps<{
    open: boolean;
    title?: string;
    side?: 'left' | 'right';
  }>(),
  { side: 'right' },
);
const emit = defineEmits<{ (e: 'update:open', value: boolean): void }>();
</script>

<template>
  <DialogRoot :open="open" @update:open="emit('update:open', $event)">
    <DialogPortal>
      <DialogOverlay class="fixed inset-0 z-[140] bg-black/45 backdrop-blur-[2px]" />
      <DialogContent
        aria-modal="true"
        class="fixed top-0 bottom-0 z-[150] w-[min(320px,84vw)] bg-[var(--paper-raised)] text-[var(--ink)] flex flex-col shadow-[var(--shadow-float)] focus:outline-none overflow-y-auto"
        :class="side === 'left' ? 'left-0 border-r border-[var(--rule)]' : 'right-0 border-l border-[var(--rule)]'"
      >
        <div class="flex items-center justify-between px-5 py-4 border-b border-[var(--rule)]">
          <DialogTitle class="font-display text-lg font-normal">
            {{ title || '导航' }}
          </DialogTitle>
          <DialogClose
            class="inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--paper-wash)] hover:text-[var(--ink)] cursor-pointer"
            aria-label="关闭抽屉"
          >
            <X class="w-4 h-4" />
          </DialogClose>
        </div>
        <div class="flex-1 p-5">
          <slot />
        </div>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
