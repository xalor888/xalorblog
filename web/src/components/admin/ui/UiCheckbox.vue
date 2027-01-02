<script setup lang="ts">
import { CheckboxRoot, CheckboxIndicator } from 'reka-ui';
import { Check, Minus } from 'lucide-vue-next';

withDefaults(
  defineProps<{
    modelValue: boolean | 'indeterminate';
    disabled?: boolean;
    ariaLabel?: string;
  }>(),
  { disabled: false },
);
const emit = defineEmits<{ (e: 'update:modelValue', value: boolean): void }>();
</script>

<template>
  <CheckboxRoot
    :model-value="modelValue"
    :disabled="disabled"
    :aria-label="ariaLabel"
    class="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border border-[var(--rule-strong)] bg-[var(--paper-raised)] text-[var(--paper)] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--seal)] focus-visible:outline-offset-1 data-[state=checked]:bg-[var(--ink)] data-[state=checked]:border-[var(--ink)] data-[state=indeterminate]:bg-[var(--ink)] data-[state=indeterminate]:border-[var(--ink)] disabled:opacity-45 disabled:cursor-not-allowed"
    @update:model-value="(v) => emit('update:modelValue', v === true)"
  >
    <CheckboxIndicator class="flex items-center justify-center">
      <Minus v-if="modelValue === 'indeterminate'" class="w-3 h-3 stroke-[2.5]" />
      <Check v-else class="w-3 h-3 stroke-[2.5]" />
    </CheckboxIndicator>
  </CheckboxRoot>
</template>
