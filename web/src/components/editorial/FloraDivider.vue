<script setup lang="ts">
/** 原创剪纸几何纹样分隔符：千纸鹤 / 银杏 / 竹节 / 新月山脊（零复刻参考站植物素材） */
withDefaults(
  defineProps<{ motif?: 'crane' | 'ginkgo' | 'bamboo' | 'ridge' }>(),
  { motif: 'ginkgo' },
);
</script>

<template>
  <div class="flex items-center justify-center gap-6 py-10 opacity-65 select-none" aria-hidden="true">
    <span class="flex-1 h-px bg-[var(--rule)] max-w-[180px]" />
    <svg v-if="motif === 'ginkgo'" viewBox="0 0 40 40" class="w-7 h-7" fill="none" stroke="var(--ink-soft)" stroke-width="1.2">
      <path d="M20 34 V22" stroke-linecap="round" />
      <path d="M20 22 C10 20, 6 12, 10 8 C14 11, 17 12, 20 8 C23 12, 26 11, 30 8 C34 12, 30 20, 20 22 Z" fill="var(--paper-wash)" />
    </svg>
    <svg v-else-if="motif === 'crane'" viewBox="0 0 44 36" class="w-8 h-7" fill="none" stroke="var(--ink-soft)" stroke-width="1.2" stroke-linejoin="round">
      <path d="M4 18 L18 14 L26 22 L12 26 Z" fill="var(--paper-wash)" />
      <path d="M18 14 L24 4 L29 19" />
      <path d="M26 22 L38 14 L34 23" />
    </svg>
    <svg v-else-if="motif === 'bamboo'" viewBox="0 0 40 40" class="w-7 h-7" fill="none" stroke="var(--ink-soft)" stroke-width="1.2" stroke-linecap="round">
      <path d="M20 6 V34" />
      <path d="M16 14 H24 M16 26 H24" />
      <path d="M20 14 C26 12, 31 8, 33 6 C29 13, 25 16, 20 16" fill="var(--paper-wash)" />
      <path d="M20 26 C14 24, 9 20, 7 18 C11 25, 15 28, 20 28" fill="var(--paper-wash)" />
    </svg>
    <svg v-else viewBox="0 0 48 32" class="w-9 h-6" fill="none" stroke="var(--ink-soft)" stroke-width="1.2" stroke-linecap="round">
      <path d="M4 26 Q16 10, 26 22 T44 16" />
      <circle cx="34" cy="9" r="3" fill="var(--seal)" stroke="none" opacity="0.7" />
    </svg>
    <span class="flex-1 h-px bg-[var(--rule)] max-w-[180px]" />
  </div>
</template>
