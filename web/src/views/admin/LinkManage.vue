<template>
  <div class="link-manage">
    <!-- 筛选 -->
    <div class="toolbar card">
      <el-radio-group v-model="status" @change="load">
        <el-radio-button value="all">全部</el-radio-button>
        <el-radio-button value="pending">待审核</el-radio-button>
        <el-radio-button value="approved">已通过</el-radio-button>
        <el-radio-button value="rejected">已拒绝</el-radio-button>
      </el-radio-group>
      <el-input
        v-model="keyword"
        placeholder="搜索名称/网址/简介"
        size="small"
        clearable
        class="search-input"
        @keyup.enter="load"
        @clear="load"
      />
      <el-button size="small" type="success" plain :loading="approving" @click="approveAll">
        <XIcon name="Check" :size="13" /> 全部通过
      </el-button>
      <el-button size="small" plain :loading="exporting" @click="exportCsv">
        <XIcon name="Download" :size="13" /> 导出 CSV
      </el-button>
    </div>

    <!-- 列表 -->
    <div class="table-card card">
      <StateBanner v-if="loadFailed" message="加载友链列表失败，可能是网络波动或服务暂时不可用" :loading="loading" @retry="load()" />
      <TableSkeleton v-if="loading && !list.length" :rows="6" />
      <el-table ref="tableRef" v-else-if="!loadFailed" :data="list" v-loading="loading && !!list.length" stripe @selection-change="onSelectionChange">
        <el-table-column type="selection" width="44" />
        <el-table-column label="网站" min-width="200">
          <template #default="{ row }">
            <div class="site-cell">
              <div class="site-avatar">
                <img v-if="row.avatar" :src="row.avatar" alt="" width="40" height="40" loading="lazy" decoding="async" />
                <span v-else>{{ (row.name || '?').charAt(0).toUpperCase() }}</span>
              </div>
              <div class="site-info">
                <a :href="row.url" target="_blank" rel="noopener noreferrer" class="site-name">{{ row.name }}</a>
                <span class="site-url">{{ row.url }}</span>
              </div>
            </div>
          </template>
        </el-table-column>
        <el-table-column prop="description" label="介绍" v-if="!isMobile" min-width="180" show-overflow-tooltip />
        <el-table-column label="状态" width="100" align="center">
          <template #default="{ row }">
            <el-tag :type="statusType(row.status)" size="small">{{ statusText(row.status) }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="排序" v-if="!isMobile" width="80" align="center">
          <template #default="{ row }">
            <el-input-number v-model="row.sort" :min="0" :max="100" size="small" controls-position="right"
              @change="(v) => updateSort(row, v)" />
          </template>
        </el-table-column>
        <el-table-column label="操作" :width="isMobile ? 130 : 200" :fixed="!isMobile ? 'right' : false">
          <template #default="{ row }">
            <el-button v-if="row.status === 'pending'" size="small" link type="success" @click="setStatus(row, 'approved')">通过</el-button>
            <el-button v-if="row.status !== 'rejected'" size="small" link type="warning" @click="setStatus(row, 'rejected')">拒绝</el-button>
            <el-button v-if="row.status === 'rejected' || row.status === 'approved'" size="small" link type="primary" @click="setStatus(row, 'pending')">改待审</el-button>
            <el-button size="small" link type="danger" @click="remove(row)">删除</el-button>
          </template>
        </el-table-column>
        <template #empty>
          <span>还没有友链</span>
        </template>
      </el-table>

      <!-- 批量操作 -->
      <div v-if="selection.length" class="batch-bar">
        <span class="batch-count">已选 {{ selection.length }} 条</span>
        <el-button size="small" type="success" :loading="batchLoading" @click="batchSetStatus('approved')">批量通过</el-button>
        <el-button size="small" type="warning" :loading="batchLoading" @click="batchSetStatus('rejected')">批量拒绝</el-button>
        <el-button size="small" type="danger" plain :loading="batchLoading" @click="batchRemove">批量删除</el-button>
        <el-button size="small" link @click="clearSelection">取消选择</el-button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import XIcon from '@/components/ui/XIcon.vue';
import StateBanner from '@/components/admin/StateBanner.vue';
import TableSkeleton from '@/components/admin/TableSkeleton.vue';
import { linkApi } from '@/api';
import { useAdminStore } from '@/stores/admin';
import { useIsMobile } from '@/composables/useMedia';
import { downloadBlob } from '@/utils/download';

const adminStore = useAdminStore();
const isMobile = useIsMobile();

const list = ref([]);
const loading = ref(false);
const loadFailed = ref(false);
const status = ref('all');
const keyword = ref('');

function statusText(s) {
  return { pending: '待审核', approved: '已通过', rejected: '已拒绝' }[s] || s;
}

function statusType(s) {
  return { pending: 'warning', approved: 'success', rejected: 'danger' }[s] || 'info';
}

async function load() {
  loading.value = true;
  loadFailed.value = false;
  try {
    list.value = await linkApi.adminList({
      status: status.value,
      keyword: keyword.value.trim() || undefined,
    });
  } catch (e) {
    loadFailed.value = true;
  } finally {
    loading.value = false;
  }
}

async function setStatus(row, s) {
  try {
    await linkApi.updateStatus(row.id, { status: s });
    ElMessage.success('状态已更新');
    adminStore.fetchPending(); // 侧栏待审徽章即时刷新
    load();
  } catch (e) {
    /* 拦截器已提示 */
  }
}

async function updateSort(row, sort) {
  try {
    await linkApi.updateStatus(row.id, { status: row.status, sort });
    ElMessage.success('排序已更新');
  } catch (e) {
    load();
  }
}

async function remove(row) {
  try {
    await ElMessageBox.confirm(`确定删除友链「${row.name}」吗？`, '删除确认', {
      type: 'warning',
      confirmButtonText: '删除',
      cancelButtonText: '取消',
    });
    await linkApi.remove(row.id);
    ElMessage.success('删除成功');
    load();
  } catch (e) {
    /* 取消 */
  }
}

/** 一键全部通过：全部待审友链直接通过（上限 1000），确认后执行 */
const approving = ref(false);
const exporting = ref(false);
async function approveAll() {
  if (approving.value) return;
  try {
    await ElMessageBox.confirm('将全部待审核友链一次性通过（上限 1000 条），确定继续吗？', '全部通过', {
      type: 'warning',
      confirmButtonText: '全部通过',
      cancelButtonText: '取消',
    });
  } catch (e) {
    return; /* 取消 */
  }
  approving.value = true;
  try {
    const res = await linkApi.approveAll();
    if (!res.affected) ElMessage.info('当前没有待审核友链');
    else ElMessage.success(res?.message || '已全部通过');
    adminStore.fetchPending();
    load();
  } catch (e) {
    /* 拦截器已提示 */
  } finally {
    approving.value = false;
  }
}

function exportCsv() {
  if (!list.value.length) return ElMessage.info('当前列表没有可导出的友链');
  exporting.value = true;
  try {
    const esc = (s) => {
      const str = String(s ?? '');
      const safe = /^[=+\-@\t\r]/.test(str.trimStart()) ? `'${str}` : str;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const rows = [
      ['ID', '网站名称', '网站地址', '头像地址', '网站简介', '状态', '排序', '创建时间'].map(esc).join(','),
      ...list.value.map((l) =>
        [l.id, l.name, l.url, l.avatar || '', l.description || '', l.status, l.sort, l.created_at].map(esc).join(',')
      ),
    ];
    const blob = new Blob(['\ufeff' + rows.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    downloadBlob(blob, `links-${new Date().toISOString().slice(0, 10)}.csv`);
    ElMessage.success(`已导出 ${list.value.length} 条友链`);
  } catch (e) {
    ElMessage.error('导出失败');
  } finally {
    exporting.value = false;
  }
}

// ---------- 批量操作 ----------
const selection = ref([]);
/**
 * el-table 的实例引用。
 *
 * ⚠ 仅把 `selection` 置空**不会**取消表格里的勾选：
 * 那个数组只是 `@selection-change` 的一个副本，
 * 表格内部维护着自己的选中行集合。
 * 实测点「取消选择」后批量栏消失了，但每行复选框**仍然显示为勾选** ——
 * 工具栏和勾选态互相矛盾，用户会以为没取消掉。
 * 所以必须调 el-table 自己的 clearSelection()。
 */
const tableRef = ref(null);

function clearSelection() {
  selection.value = [];
  tableRef.value?.clearSelection?.();
}
const batchLoading = ref(false);

function onSelectionChange(rows) {
  selection.value = rows;
}

async function batchSetStatus(s) {
  if (!selection.value.length) return ElMessage.warning('请先选择友链');
  batchLoading.value = true;
  try {
    await linkApi.batchStatus(selection.value.map((r) => r.id), s);
    ElMessage.success(`已${s === 'approved' ? '通过' : '拒绝'} ${selection.value.length} 条友链`);
    selection.value = [];
    load();
  } catch (e) {
    /* 拦截器已提示 */
  } finally {
    batchLoading.value = false;
  }
}

async function batchRemove() {
  // 没有这道检查时，未选中会弹出「确定删除选中的 0 条友链吗？」
  // —— 一个没有意义却要用户确认的对话框。
  if (!selection.value.length) return ElMessage.warning('请先选择友链');
  try {
    await ElMessageBox.confirm(`确定删除选中的 ${selection.value.length} 条友链吗？此操作不可恢复。`, '批量删除', {
      type: 'warning',
      confirmButtonText: '删除',
      cancelButtonText: '取消',
    });
  } catch (e) {
    return;
  }
  batchLoading.value = true;
  try {
    await linkApi.batchDelete(selection.value.map((r) => r.id));
    ElMessage.success(`已删除 ${selection.value.length} 条友链`);
    selection.value = [];
    load();
  } catch (e) {
    /* 失败提示 */
  } finally {
    batchLoading.value = false;
  }
}

onMounted(load);
</script>

<style scoped>
.link-manage {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.toolbar {
  padding: 14px 20px;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
}

.search-input {
  width: min(200px, 100%);
}

/* 批量操作栏 */
.batch-bar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  padding: 10px 14px;
  margin-top: 8px;
  background: var(--accent-soft);
  border: 1px solid color-mix(in srgb, var(--accent) 25%, transparent);
  border-radius: var(--radius-sm);
}

.batch-count {
  font-size: 0.86rem;
  font-weight: 600;
  color: var(--accent-deep);
  margin-right: 6px;
}

.table-card {
  padding: 8px 16px 16px;
}

.site-cell {
  display: flex;
  align-items: center;
  gap: 12px;
}

.site-avatar {
  width: 40px;
  height: 40px;
  border-radius: 10px;
  overflow: hidden;
  background: linear-gradient(135deg, var(--accent), var(--pink));
  color: var(--white);
  font-weight: 700;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.site-avatar img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.site-info {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.site-name {
  font-weight: 600;
  transition: color var(--dur-base);
}

.site-name:hover {
  color: var(--accent-text);
}

.site-url {
  font-size: 0.78rem;
  color: var(--text-3);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 200px;
}
</style>
