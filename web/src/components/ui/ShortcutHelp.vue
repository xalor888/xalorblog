<script setup lang="ts">
import XDialog from './XDialog.vue';

defineProps<{ open: boolean }>();
const emit = defineEmits<{ (e: 'update:open', value: boolean): void }>();

const items = [
  { key: '/ 或 Cmd+K', label: '唤起全站文章搜索' },
  { key: '?', label: '查看键盘快捷键说明' },
  { key: 'Esc', label: '关闭当前弹窗或抽屉' },
  { key: 'Ctrl + Enter', label: '在评论 / 留言中直接提交' },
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
