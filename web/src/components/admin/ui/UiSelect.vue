<script setup lang="ts">
import { computed } from 'vue';
import {
  SelectRoot,
  SelectTrigger,
  SelectValue,
  SelectPortal,
  SelectContent,
  SelectViewport,
  SelectItem,
  SelectItemText,
  SelectItemIndicator,
} from 'reka-ui';
import { Check, ChevronDown } from 'lucide-vue-next';
import { cn } from '@/lib/utils';

export interface SelectOption {
  value: string | number;
  label: string;
  disabled?: boolean;
}

const EMPTY_SENTINEL = '__XALOR_EMPTY__';

const props = withDefaults(
  defineProps<{
    modelValue: string | number | null | undefined;
    options: SelectOption[];
    placeholder?: string;
    disabled?: boolean;
    class?: string;
    ariaLabel?: string;
  }>(),
  { placeholder: '请选择…', disabled: false },
);

const emit = defineEmits<{ (e: 'update:modelValue', value: string): void }>();

const internalValue = computed(() => {
  const v = props.modelValue === null || props.modelValue === undefined ? '' : String(props.modelValue);
  return v === '' ? EMPTY_SENTINEL : v;
});

function onChange(val: unknown) {
  const s = val === null || val === undefined ? '' : String(val);
  emit('update:modelValue', s === EMPTY_SENTINEL ? '' : s);
}

const mapped = computed(() =>
  props.options.map((o) => ({
    ...o,
    internal: String(o.value) === '' ? EMPTY_SENTINEL : String(o.value),
  })),
);
</script>

<template>
  <SelectRoot :model-value="internalValue" :disabled="disabled" @update:model-value="onChange">
    <SelectTrigger
      :aria-label="ariaLabel"
      :class="cn(
        'inline-flex h-9 w-full items-center justify-between gap-2 rounded-[var(--r-sm)] border border-[var(--rule-strong)] bg-[var(--paper-raised)] px-3 text-sm text-[var(--ink)] transition-colors hover:border-[var(--ink)]/35 focus:outline-none focus:border-[var(--seal)] focus:ring-2 focus:ring-[var(--seal-soft)] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer',
        props.class,
      )"
    >
      <SelectValue :placeholder="placeholder" class="truncate text-left" />
      <ChevronDown class="w-4 h-4 shrink-0 text-[var(--ink-muted)]" />
    </SelectTrigger>

    <SelectPortal>
      <SelectContent
        position="popper"
        :side-offset="5"
        class="z-[180] min-w-[var(--reka-select-trigger-width)] max-h-[280px] overflow-hidden rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper-raised)] text-[var(--ink)] shadow-[var(--shadow-float)] p-1"
      >
        <SelectViewport class="overflow-y-auto max-h-[268px]">
          <SelectItem
            v-for="opt in mapped"
            :key="opt.internal"
            :value="opt.internal"
            :disabled="opt.disabled"
            class="relative flex items-center justify-between gap-3 rounded-[var(--r-sm)] px-2.5 py-2 text-sm cursor-pointer select-none outline-none data-[highlighted]:bg-[var(--paper-wash)] data-[state=checked]:font-medium data-[disabled]:opacity-45 data-[disabled]:pointer-events-none"
          >
            <SelectItemText class="truncate">{{ opt.label }}</SelectItemText>
            <SelectItemIndicator class="text-[var(--seal)] shrink-0">
              <Check class="w-3.5 h-3.5" />
            </SelectItemIndicator>
          </SelectItem>
        </SelectViewport>
      </SelectContent>
    </SelectPortal>
  </SelectRoot>
</template>
