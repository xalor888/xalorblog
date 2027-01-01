<script setup lang="ts">
import XDialog from '@/components/ui/XDialog.vue';
import { confirmState, settleConfirm } from '@/utils/confirm';
</script>

<template>
  <XDialog
    :open="confirmState.open"
    :title="confirmState.title"
    max-width="400px"
    @update:open="(v) => { if (!v) settleConfirm(false); }"
  >
    <p class="text-sm text-[var(--ink-soft)] leading-relaxed m-0">
      {{ confirmState.message }}
    </p>
    <div class="mt-6 flex items-center justify-end gap-2.5">
      <button type="button" class="btn-ghost" @click="settleConfirm(false)">
        {{ confirmState.cancelLabel }}
      </button>
      <button
        type="button"
        :class="confirmState.destructive ? 'btn-seal' : 'btn-ink'"
        @click="settleConfirm(true)"
      >
        {{ confirmState.confirmLabel }}
      </button>
    </div>
  </XDialog>
</template>
