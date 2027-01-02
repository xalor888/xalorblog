<script setup lang="ts">
import { TabsRoot, TabsList, TabsTrigger } from 'reka-ui';
import { cn } from '@/lib/utils';

export interface TabOption {
  value: string;
  label: string;
  count?: number;
}

const props = withDefaults(
  defineProps<{
    modelValue: string;
    items: TabOption[];
    variant?: 'pill' | 'underline';
    class?: string;
  }>(),
  { variant: 'pill' },
);
const emit = defineEmits<{ (e: 'update:modelValue', value: string): void }>();
</script>

<template>
  <TabsRoot :model-value="modelValue" @update:model-value="(v) => emit('update:modelValue', String(v))">
    <TabsList
      :class="cn(
        props.variant === 'pill'
          ? 'inline-flex items-center gap-1 rounded-[var(--r-sm)] bg-[var(--paper-wash)] p-1'
          : 'inline-flex items-center gap-5 border-b border-[var(--rule)] w-full overflow-x-auto',
        props.class,
      )"
    >
      <TabsTrigger
        v-for="item in items"
        :key="item.value"
        :value="item.value"
        :class="cn(
          'group inline-flex items-center justify-center gap-1.5 whitespace-nowrap text-xs sm:text-[13px] font-medium transition-all cursor-pointer bg-transparent border-0 focus-visible:outline-2 focus-visible:outline-[var(--seal)] focus-visible:outline-offset-2',
          props.variant === 'pill'
            ? 'h-7 px-3 rounded-[6px] text-[var(--ink-soft)] hover:text-[var(--ink)] data-[state=active]:bg-[var(--paper-raised)] data-[state=active]:text-[var(--ink)] data-[state=active]:shadow-[0_1px_2px_rgba(0,0,0,0.08)]'
            : 'pb-2.5 px-0.5 relative text-[var(--ink-muted)] hover:text-[var(--ink)] data-[state=active]:text-[var(--ink)] after:content-[\'\'] after:absolute after:inset-x-0 after:bottom-0 after:h-[2px] after:bg-transparent data-[state=active]:after:bg-[var(--seal)]',
        )"
      >
        <span>{{ item.label }}</span>
        <span
          v-if="item.count !== undefined"
          class="font-data text-[10px] px-1.5 py-0.5 rounded-full bg-[var(--paper-wash)] text-[var(--ink-muted)] group-data-[state=active]:text-[var(--ink)]"
        >
          {{ item.count }}
        </span>
      </TabsTrigger>
    </TabsList>
  </TabsRoot>
</template>
