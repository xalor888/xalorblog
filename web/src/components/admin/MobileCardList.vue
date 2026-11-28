<template>
  <!--
    窄屏（≤820px）列表：表格 → 卡片。

    为什么不直接给 el-table 加响应式列：在 390px 宽度下，即便只剩「标题 + 操作」两列，
    表头 + 固定列 + 横向滚动条仍然会把内容挤到看不见，而横向滚动在触屏上极难发现
    （没有滚动条，也没有边缘提示）。卡片是窄屏唯一读得顺的形态。

    设计取舍：
    - 卡片主体只放「这一行是什么」：标题、状态、时间；
    - 操作收进一行，用文字按钮而不是图标 —— 图标在 390px 下无法保证 44px 触控目标；
    - 选择用原生 checkbox（受控），不引 el-checkbox：后者的 label 结构在卡片里会串行。
  -->
  <ul v-if="items.length" class="mcl" :aria-label="ariaLabel">
    <li v-for="item in items" :key="item.id" class="mcl-item" :class="{ selected: isSelected(item) }">
      <div v-if="selectable" class="mcl-check">
        <input
          :id="`mcl-${idPrefix}-${item.id}`"
          type="checkbox"
          :checked="isSelected(item)"
          :aria-label="`选择：${item.title || item.id}`"
          @change="toggle(item)"
        />
        <label :for="`mcl-${idPrefix}-${item.id}`" class="mcl-check-label">选择</label>
      </div>
      <div class="mcl-head">
        <span class="mcl-title">{{ item.title }}</span>
        <span v-if="item.badge" class="mcl-badge" :class="`lv-${item.badgeTone || 'info'}`">{{ item.badge }}</span>
      </div>
      <p v-if="item.meta" class="mcl-meta">{{ item.meta }}</p>
      <p v-if="item.sub" class="mcl-sub">{{ item.sub }}</p>
      <div class="mcl-actions">
        <button
          v-for="a in actionsFor(item)"
          :key="a.key"
          type="button"
          class="mcl-act"
          :class="`tone-${a.tone || 'default'}`"
          @click="$emit('action', { key: a.key, item })"
        >
          {{ a.label }}
        </button>
      </div>
    </li>
  </ul>
  <div v-else class="mcl-empty">
    <slot name="empty">没有内容</slot>
  </div>
</template>

<script setup>
/**
 * 通用窄屏卡片列表。
 *
 * 只负责「排版 + 选择 + 把动作原样抛出去」，不碰业务：
 * 各列表页的动作语义（发布/通过/删除）差别太大，塞进来会变成一个巨大的 if 分支。
 * 父组件通过 `@action({key, item})` 自己处理。
 */
const props = defineProps({
  items: { type: Array, default: () => [] },
  actions: { type: Array, default: () => [] },
  selectable: { type: Boolean, default: false },
  selectedIds: { type: Array, default: () => [] },
  ariaLabel: { type: String, default: '列表' },
  idPrefix: { type: String, default: 'row' },
});

const emit = defineEmits(['action', 'toggle']);

/**
 * 每行的动作：允许 `when(item)` 按行过滤（例如「发布」只对草稿出现）。
 * 之前是整表一份 actions，结果草稿才该有的「发布」也出现在已发布文章上 ——
 * 点下去是幂等的，但用户会怀疑「是不是重复发布了」。
 */
function actionsFor(item) {
  return props.actions.filter((a) => (typeof a.when === 'function' ? a.when(item) : true));
}

function isSelected(item) {
  return props.selectedIds.includes(item.id);
}

function toggle(item) {
  emit('toggle', item.id);
}
</script>

<style scoped>
.mcl {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.mcl-item {
  padding: 12px 14px;
  border: 1px solid var(--sg-edge);
  border-radius: 12px;
  background: color-mix(in srgb, var(--text) 3%, transparent);
}

.mcl-item.selected {
  border-color: color-mix(in srgb, var(--accent) 55%, transparent);
  background: color-mix(in srgb, var(--accent) 8%, transparent);
}

.mcl-check {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 6px;
}

/* 触控目标 ≥44px：checkbox 本体放大，标签只给读屏 */
.mcl-check input {
  width: 22px;
  height: 22px;
  accent-color: var(--accent);
}

.mcl-check-label {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}

.mcl-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}

.mcl-title {
  font-weight: 600;
  line-height: 1.45;
  word-break: break-word;
}

.mcl-badge {
  flex: none;
  padding: 1px 8px;
  border-radius: 999px;
  font-size: 0.72rem;
  border: 1px solid var(--sg-edge);
  color: var(--text-2);
}

.mcl-badge.lv-warn {
  color: var(--warning-text);
  border-color: color-mix(in srgb, var(--warning-text) 40%, transparent);
}

.mcl-badge.lv-ok {
  color: var(--success-text);
  border-color: color-mix(in srgb, var(--success-text) 40%, transparent);
}

.mcl-meta,
.mcl-sub {
  margin: 6px 0 0;
  font-size: 0.8rem;
  color: var(--text-3);
  line-height: 1.5;
  word-break: break-word;
}

.mcl-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 10px;
}

.mcl-act {
  min-height: 44px;
  padding: 0 12px;
  border: 1px solid var(--sg-edge);
  border-radius: 9px;
  background: transparent;
  color: var(--text-2);
  font: inherit;
  font-size: 0.85rem;
  cursor: pointer;
}

.mcl-act.tone-primary {
  color: var(--accent-text);
  border-color: color-mix(in srgb, var(--accent) 45%, transparent);
}

.mcl-act.tone-success {
  color: var(--success-text);
}

.mcl-act.tone-danger {
  color: var(--danger-text);
}

.mcl-empty {
  padding: 28px 12px;
  text-align: center;
  color: var(--text-3);
  font-size: 0.9rem;
}
</style>
