<script setup lang="ts">
import { computed } from 'vue';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const badgeVariants = cva(
  'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap transition-colors',
  {
    variants: {
      variant: {
        neutral: 'bg-[var(--paper-wash)] text-[var(--ink-soft)]',
        ok: 'bg-[var(--ok-soft)] text-[var(--ok)]',
        warn: 'bg-[var(--warn-soft)] text-[var(--warn)]',
        danger: 'bg-[var(--danger-soft)] text-[var(--danger)]',
        seal: 'bg-[var(--seal-soft)] text-[var(--seal)]',
        outline: 'border border-[var(--rule-strong)] text-[var(--ink-soft)] bg-transparent',
      },
    },
    defaultVariants: {
      variant: 'neutral',
    },
  },
);

type BadgeVariants = VariantProps<typeof badgeVariants>;
const props = withDefaults(defineProps<{ variant?: BadgeVariants['variant']; class?: string }>(), { variant: 'neutral' });
const classes = computed(() => cn(badgeVariants({ variant: props.variant }), props.class));
</script>

<template>
  <span :class="classes"><slot /></span>
</template>
