<template>
  <!-- 表格骨架：首屏取数期间先给出与真实行同高的占位，避免「空白 → 表格」
       把下面的内容整体推下去（CLS）。视觉块 aria-hidden，播报单独用 role=status。 -->
  <div class="admin-table-skeleton">
    <span class="sr-only" role="status" aria-live="polite">数据加载中，请稍候</span>
    <div v-for="i in rows" :key="i" class="ats-row" aria-hidden="true">
      <span class="ats-cell ats-check"></span>
      <span class="ats-cell ats-main"></span>
      <span class="ats-cell ats-mid"></span>
      <span class="ats-cell ats-short"></span>
    </div>
  </div>
</template>

<script setup>
defineProps({
  rows: { type: Number, default: 6 },
});
</script>

<style scoped>
.admin-table-skeleton {
  padding: 12px 14px;
}
.ats-row {
  display: flex;
  align-items: center;
  gap: 16px;
  height: 52px;
  border-bottom: 1px solid var(--border);
}
.ats-cell {
  height: 14px;
  border-radius: 6px;
  background: linear-gradient(90deg, var(--bg-soft) 25%, var(--card) 50%, var(--bg-soft) 75%);
  background-size: 200% 100%;
  animation: ats-shimmer 1.4s linear infinite;
}
.ats-check { width: 16px; height: 16px; flex: none; }
.ats-main { flex: 1 1 auto; max-width: 46%; }
.ats-mid { width: 18%; }
.ats-short { width: 10%; margin-left: auto; }
@media (max-width: 600px) {
  .ats-mid, .ats-short { display: none; }
  .ats-main { max-width: 80%; }
}
@media (prefers-reduced-motion: reduce) {
  .ats-cell { animation: none; }
}
@keyframes ats-shimmer {
  from { background-position: 200% 0; }
  to { background-position: -200% 0; }
}
</style>
