<script setup lang="ts">
import { SwitchRoot, SwitchThumb } from 'reka-ui';

withDefaults(
  defineProps<{
    modelValue: boolean;
    disabled?: boolean;
    ariaLabel?: string;
    id?: string;
  }>(),
  { disabled: false },
);
const emit = defineEmits<{ (e: 'update:modelValue', value: boolean): void }>();
</script>

<template>
  <SwitchRoot
    :id="id"
    :model-value="modelValue"
    :disabled="disabled"
    :aria-label="ariaLabel"
    class="peer inline-flex h-[22px] w-[40px] shrink-0 cursor-pointer items-center rounded-full border border-transparent transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-[var(--seal)] focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:bg-[var(--seal)] data-[state=unchecked]:bg-[var(--rule-strong)]"
    @update:model-value="(v) => emit('update:modelValue', Boolean(v))"
  >
    <SwitchThumb
      class="pointer-events-none block h-[18px] w-[18px] rounded-full bg-white shadow-sm transition-transform duration-200 data-[state=checked]:translate-x-[20px] data-[state=unchecked]:translate-x-[2px]"
    />
  </SwitchRoot>
</template>
