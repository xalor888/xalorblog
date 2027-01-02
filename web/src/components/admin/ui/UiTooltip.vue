<script setup lang="ts">
import {
  TooltipRoot,
  TooltipTrigger,
  TooltipPortal,
  TooltipContent,
} from 'reka-ui';

withDefaults(
  defineProps<{
    text: string;
    side?: 'top' | 'right' | 'bottom' | 'left';
    disabled?: boolean;
  }>(),
  { side: 'right', disabled: false },
);
</script>

<template>
  <TooltipRoot v-if="!disabled" :delay-duration="220">
    <TooltipTrigger as-child>
      <slot />
    </TooltipTrigger>
    <TooltipPortal>
      <TooltipContent
        :side="side"
        :side-offset="8"
        class="z-[190] rounded-[var(--r-sm)] bg-[var(--ink)] px-2.5 py-1.5 text-xs font-medium text-[var(--paper)] shadow-md select-none"
      >
        {{ text }}
      </TooltipContent>
    </TooltipPortal>
  </TooltipRoot>
  <slot v-else />
</template>
