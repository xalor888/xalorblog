<script setup lang="ts">
import type { Component } from 'vue';
import {
  DropdownMenuRoot,
  DropdownMenuTrigger,
  DropdownMenuPortal,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from 'reka-ui';

export interface DropdownEntry {
  label?: string;
  icon?: Component;
  danger?: boolean;
  disabled?: boolean;
  separator?: boolean;
  onSelect?: () => void;
}

defineProps<{
  items: DropdownEntry[];
  align?: 'start' | 'center' | 'end';
}>();
</script>

<template>
  <DropdownMenuRoot>
    <DropdownMenuTrigger as-child>
      <slot />
    </DropdownMenuTrigger>
    <DropdownMenuPortal>
      <DropdownMenuContent
        :align="align || 'end'"
        :side-offset="6"
        class="z-[180] min-w-[164px] rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper-raised)] p-1 text-[var(--ink)] shadow-[var(--shadow-float)]"
      >
        <template v-for="(entry, i) in items" :key="i">
          <DropdownMenuSeparator v-if="entry.separator" class="my-1 h-px bg-[var(--rule)]" />
          <DropdownMenuItem
            v-else
            :disabled="entry.disabled"
            class="flex items-center gap-2 rounded-[var(--r-sm)] px-2.5 py-2 text-xs sm:text-[13px] outline-none cursor-pointer select-none data-[highlighted]:bg-[var(--paper-wash)] data-[disabled]:opacity-40 data-[disabled]:pointer-events-none"
            :class="entry.danger ? 'text-[var(--danger)] data-[highlighted]:bg-[var(--danger-soft)]' : 'text-[var(--ink-soft)] data-[highlighted]:text-[var(--ink)]'"
            @select="entry.onSelect?.()"
          >
            <component :is="entry.icon" v-if="entry.icon" class="w-3.5 h-3.5 shrink-0" />
            <span>{{ entry.label }}</span>
          </DropdownMenuItem>
        </template>
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </DropdownMenuRoot>
</template>
