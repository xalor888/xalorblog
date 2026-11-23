<template>
  <!-- 统一的「取数失败」横幅：列表页失败时必须与「确实没有数据」区分开。
       角色放在横幅本身，读屏会在失败发生时立即播报；
       按钮是原生 button（不是链接），重试不需要可聚焦的 href 语义。 -->
  <div class="admin-state-banner" role="alert">
    <XIcon name="ShieldAlert" :size="18" />
    <p>{{ message || '数据加载失败，可能是网络波动或服务暂时不可用' }}</p>
    <button class="admin-state-retry" type="button" :disabled="loading" @click="$emit('retry')">
      {{ loading ? '重试中…' : '重试' }}
    </button>
  </div>
</template>

<script setup>
import XIcon from '@/components/ui/XIcon.vue';

defineProps({
  message: { type: String, default: '' },
  loading: { type: Boolean, default: false },
});
defineEmits(['retry']);
</script>

<style scoped>
.admin-state-banner {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 14px;
  margin-bottom: 14px;
  border: 1px solid var(--danger);
  border-radius: var(--radius);
  background: var(--card);
  color: var(--text);
}
.admin-state-banner p {
  flex: 1;
  margin: 0;
  font-size: 13px;
  line-height: 1.5;
}
.admin-state-retry {
  flex: none;
  min-height: 36px;
  padding: 0 14px;
  border: 1px solid var(--danger);
  border-radius: var(--radius-sm);
  background: var(--card);
  color: var(--danger);
  font-size: 13px;
  cursor: pointer;
}
.admin-state-retry:hover:not(:disabled) {
  background: var(--danger);
  color: var(--white);
}
.admin-state-retry:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}
@media (max-width: 560px) {
  .admin-state-banner {
    align-items: flex-start;
    flex-wrap: wrap;
  }
  .admin-state-retry {
    min-height: 44px;
  }
}
</style>
