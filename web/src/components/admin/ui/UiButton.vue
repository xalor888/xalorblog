<script setup lang="ts">
import { computed } from 'vue';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-[var(--r-sm)] text-sm font-medium transition-all duration-150 cursor-pointer disabled:pointer-events-none disabled:opacity-45 select-none focus-visible:outline-2 focus-visible:outline-[var(--seal)] focus-visible:outline-offset-2 active:scale-[0.98]',
  {
    variants: {
      variant: {
        default: 'bg-[var(--ink)] text-[var(--paper)] hover:opacity-88 border border-transparent',
        seal: 'bg-[var(--seal)] text-[var(--seal-ink)] hover:bg-[var(--seal-hover)] border border-transparent',
        secondary: 'bg-[var(--paper-wash)] text-[var(--ink)] hover:opacity-85 border border-transparent',
        outline: 'bg-[var(--paper-raised)] text-[var(--ink-soft)] border border-[var(--rule-strong)] hover:text-[var(--ink)] hover:border-[var(--ink)]/40 hover:bg-[var(--paper-wash)]/60',
        ghost: 'bg-transparent text-[var(--ink-soft)] border border-transparent hover:bg-[var(--paper-wash)] hover:text-[var(--ink)]',
        destructive: 'bg-[var(--danger-soft)] text-[var(--danger)] border border-[var(--danger)]/20 hover:bg-[var(--danger)] hover:text-white',
      },
      size: {
        sm: 'h-8 px-3 text-xs rounded-[var(--r-sm)]',
        default: 'h-9 px-4 text-sm',
        lg: 'h-10 px-5 text-sm',
        icon: 'h-8 w-8 p-0',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

type ButtonVariants = VariantProps<typeof buttonVariants>;

const props = withDefaults(
  defineProps<{
    variant?: ButtonVariants['variant'];
    size?: ButtonVariants['size'];
    type?: 'button' | 'submit' | 'reset';
    disabled?: boolean;
    class?: string;
  }>(),
  { variant: 'default', size: 'default', type: 'button', disabled: false },
);

const classes = computed(() => cn(buttonVariants({ variant: props.variant, size: props.size }), props.class));
</script>

<template>
  <button :type="type" :disabled="disabled" :class="classes">
    <slot />
  </button>
</template>
