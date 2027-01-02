<script setup lang="ts">
import XDialog from './XDialog.vue';

defineProps<{ open: boolean }>();
const emit = defineEmits<{ (e: 'update:open', value: boolean): void }>();

const items = [
  { key: '/ 或 Cmd+K', label: '搜索文章' },
  { key: '?', label: '快捷键列表' },
  { key: 'Esc', label: '关闭弹窗' },
  { key: 'Ctrl + Enter', label: '提交评论或留言' },
];
</script>

<template>
  <XDialog :open="open" title="快捷键" max-width="440px" @update:open="emit('update:open', $event)">
    <dl class="divide-y divide-[var(--rule)]">
      <div v-for="item in items" :key="item.key" class="flex items-center justify-between py-3 gap-4">
        <dt class="text-sm text-[var(--ink-soft)]">{{ item.label }}</dt>
        <dd class="font-data text-xs px-2 py-1 rounded bg-[var(--paper-wash)] text-[var(--ink)]">
          {{ item.key }}
        </dd>
      </div>
    </dl>
  </XDialog>
</template>
