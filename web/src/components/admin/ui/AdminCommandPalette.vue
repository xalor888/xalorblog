<script setup lang="ts">
import { computed, nextTick, ref, watch, type Component } from 'vue';
import { DialogRoot, DialogPortal, DialogOverlay, DialogContent, DialogTitle } from 'reka-ui';
import { Search, CornerDownLeft } from 'lucide-vue-next';

export interface CommandItem {
  id: string;
  group: string;
  label: string;
  keywords?: string;
  icon?: Component;
  action: () => void;
}

const props = defineProps<{
  open: boolean;
  items: CommandItem[];
}>();
const emit = defineEmits<{ (e: 'update:open', value: boolean): void }>();

const query = ref('');
const activeIdx = ref(0);
const inputRef = ref<HTMLInputElement | null>(null);

const filtered = computed(() => {
  const q = query.value.trim().toLowerCase();
  if (!q) return props.items;
  return props.items.filter((it) =>
    `${it.label} ${it.group} ${it.keywords || ''}`.toLowerCase().includes(q),
  );
});

watch(() => props.open, async (isOpen) => {
  if (isOpen) {
    query.value = '';
    activeIdx.value = 0;
    await nextTick();
    inputRef.value?.focus();
  }
});
watch(query, () => { activeIdx.value = 0; });

function run(it?: CommandItem) {
  if (!it) return;
  emit('update:open', false);
  it.action();
}

function onKey(e: KeyboardEvent) {
  if (e.key === 'ArrowDown') {
    e.preventDefault();
    activeIdx.value = (activeIdx.value + 1) % Math.max(1, filtered.value.length);
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    activeIdx.value = (activeIdx.value - 1 + Math.max(1, filtered.value.length)) % Math.max(1, filtered.value.length);
  } else if (e.key === 'Enter') {
    e.preventDefault();
    run(filtered.value[activeIdx.value]);
  }
}
</script>

<template>
  <DialogRoot :open="open" @update:open="emit('update:open', $event)">
    <DialogPortal>
      <DialogOverlay class="fixed inset-0 z-[170] bg-black/45 backdrop-blur-[3px]" />
      <DialogContent
        aria-modal="true"
        class="fixed left-1/2 top-[18vh] z-[180] w-[calc(100vw-32px)] max-w-[540px] -translate-x-1/2 overflow-hidden rounded-[var(--r-lg)] border border-[var(--rule)] bg-[var(--paper-raised)] text-[var(--ink)] shadow-[var(--shadow-float)] focus:outline-none"
      >
        <DialogTitle class="sr-only">快捷命令面板</DialogTitle>
        <div class="flex items-center gap-3 px-4 border-b border-[var(--rule)]">
          <Search class="w-4 h-4 text-[var(--ink-muted)] shrink-0" />
          <input
            ref="inputRef"
            v-model="query"
            type="text"
            class="w-full h-12 bg-transparent border-0 text-sm text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:outline-none"
            placeholder="跳转页面、新建文章或切换主题…"
            @keydown="onKey"
          />
          <kbd class="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded bg-[var(--paper-wash)] text-[10px] font-data text-[var(--ink-muted)]">ESC</kbd>
        </div>

        <div class="max-h-[340px] overflow-y-auto p-2 space-y-1">
          <button
            v-for="(item, idx) in filtered"
            :key="item.id"
            type="button"
            class="w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-[var(--r-sm)] text-left text-sm border-0 cursor-pointer transition-colors"
            :class="idx === activeIdx ? 'bg-[var(--paper-wash)] text-[var(--ink)] font-medium' : 'bg-transparent text-[var(--ink-soft)] hover:bg-[var(--paper-wash)]/60'"
            @mouseenter="activeIdx = idx"
            @click="run(item)"
          >
            <span class="flex items-center gap-2.5 min-w-0">
              <component :is="item.icon" v-if="item.icon" class="w-4 h-4 shrink-0 text-[var(--ink-muted)]" />
              <span class="truncate">{{ item.label }}</span>
            </span>
            <span class="flex items-center gap-2 shrink-0">
              <span class="text-[11px] text-[var(--ink-muted)]">{{ item.group }}</span>
              <CornerDownLeft v-if="idx === activeIdx" class="w-3.5 h-3.5 text-[var(--seal)]" />
            </span>
          </button>

          <p v-if="!filtered.length" class="py-10 text-center text-sm text-[var(--ink-muted)] m-0">
            没有匹配的命令
          </p>
        </div>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
