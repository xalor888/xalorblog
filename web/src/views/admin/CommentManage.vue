<template>
  <div class="comment-manage">
    <!-- 筛选 -->
    <div class="toolbar card">
      <div class="toolbar-left">
        <el-radio-group v-model="status" @change="load(1)">
          <el-radio-button value="all">全部</el-radio-button>
          <el-radio-button value="pending">待审核</el-radio-button>
          <el-radio-button value="approved">已通过</el-radio-button>
          <el-radio-button value="rejected">已拒绝</el-radio-button>
        </el-radio-group>
        <el-input
          v-model="keyword"
          placeholder="搜索昵称/内容/文章…"
          clearable
          :prefix-icon="Search"
          class="search-input"
          @keyup.enter="load(1)"
          @clear="load(1)"
        />
        <el-checkbox v-model="aiOnly" @change="load(1)">仅看 AI 标记</el-checkbox>
        <el-select
          v-model="articleId"
          placeholder="按文章筛选"
          clearable
          filterable
          class="article-select"
          @change="load(1)"
        >
          <el-option v-for="a in articleOptions" :key="a.id" :label="a.title" :value="a.id" />
        </el-select>
        <el-button size="small" plain class="export-btn" :loading="exporting" @click="exportCsv">
          <XIcon name="Download" :size="13" /> 导出 CSV
        </el-button>
        <el-button size="small" type="success" plain class="export-btn" :loading="approving" @click="approveAll">
          <XIcon name="Check" :size="13" /> 全部通过
        </el-button>
      </div>
    </div>

    <!-- 列表 -->
    <div class="table-card card">
      <StateBanner v-if="loadFailed" message="加载评论列表失败，可能是网络波动或服务暂时不可用" :loading="loading" @retry="load(page)" />
      <TableSkeleton v-if="loading && !list.length" :rows="6" />
      <el-table ref="tableRef" v-else-if="!loadFailed" :data="list" v-loading="loading && !!list.length" stripe @selection-change="onSelectionChange">
        <el-table-column type="selection" width="44" />
        <el-table-column label="评论者" width="150">
          <template #default="{ row }">
            <div class="user-cell">
              <span class="user-avatar">{{ (row.nickname || '?').charAt(0).toUpperCase() }}</span>
              <span class="user-name">{{ row.nickname }}</span>
            </div>
          </template>
        </el-table-column>
        <el-table-column label="评论内容" min-width="300">
          <template #default="{ row }">
            <div class="content-cell">
              <p class="content-text">
                <span v-if="row.parent_nickname" class="reply-at">回复 @{{ row.parent_nickname }}：</span>
                {{ row.content }}
              </p>
              <router-link :to="`/article/${row.article_slug}`" target="_blank" class="content-article">
                文章：{{ row.article_title }}
              </router-link>
            </div>
          </template>
        </el-table-column>
        <el-table-column label="状态" width="110" align="center">
          <template #default="{ row }">
            <el-tag :type="statusType(row.status)" size="small">{{ statusText(row.status) }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="点赞" v-if="!isMobile" width="80" align="center">
          <template #default="{ row }">
            <span class="like-cell"><XIcon name="Heart" :size="13" :fill="(row.likes || 0) > 0" /> {{ row.likes || 0 }}</span>
          </template>
        </el-table-column>
        <el-table-column label="AI 标记" v-if="!isMobile" width="160">
          <template #default="{ row }">
            <el-tooltip v-if="row.ai_reason" :content="`AI 审核原因：${row.ai_reason}`" placement="top">
              <el-tag type="warning" size="small" effect="light" class="ai-tag">
                <XIcon name="Sparkles" :size="12" /> {{ row.ai_reason.slice(0, 12) }}{{ row.ai_reason.length > 12 ? '…' : '' }}
              </el-tag>
            </el-tooltip>
            <span v-else class="ai-none">—</span>
          </template>
        </el-table-column>
        <el-table-column label="IP" v-if="!isMobile" width="130">
          <template #default="{ row }">
            <span class="ip-mono">{{ row.ip || '—' }}</span>
          </template>
        </el-table-column>
        <el-table-column label="时间" v-if="!isMobile" width="160">
          <template #default="{ row }">{{ formatDateTime(row.created_at) }}</template>
        </el-table-column>
        <el-table-column label="操作" :width="isMobile ? 130 : 290" :fixed="!isMobile ? 'right' : false">
          <template #default="{ row }">
            <template v-if="row.status !== 'approved'">
              <el-button size="small" link type="success" @click="setStatus(row, 'approved')">通过</el-button>
            </template>
            <template v-if="row.status !== 'rejected'">
              <el-button size="small" link type="warning" @click="setStatus(row, 'rejected')">拒绝</el-button>
            </template>
            <el-button v-if="row.status === 'rejected'" size="small" link :loading="reAiId === row.id" @click="reAi(row)">
              AI 复核
            </el-button>
            <el-button size="small" link type="danger" @click="remove(row)">删除</el-button>
          </template>
        </el-table-column>
        <template #empty>
          <span>还没有评论</span>
        </template>
      </el-table>

      <!-- 批量操作 -->
      <div v-if="selection.length" class="batch-bar">
        <span class="batch-count">已选 {{ selection.length }} 条</span>
        <el-button size="small" type="success" :loading="batchLoading" @click="batchSetStatus('approved')">批量通过</el-button>
        <el-button size="small" type="warning" :loading="batchLoading" @click="batchSetStatus('rejected')">批量拒绝</el-button>
        <el-button size="small" plain :loading="batchLoading" @click="batchReAi">批量 AI 复核</el-button>
        <el-button size="small" type="danger" plain :loading="batchLoading" @click="batchRemove">批量删除</el-button>
        <el-button size="small" link @click="clearSelection">取消选择</el-button>
      </div>

      <div class="pagination-wrap">
        <el-pagination
          v-model:current-page="page"
          :page-size="pageSize"
          :total="total"
          layout="total, prev, pager, next"
          background
          @current-change="(p) => load(p)"
        />
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { Search } from '@element-plus/icons-vue';
import XIcon from '@/components/ui/XIcon.vue';
import StateBanner from '@/components/admin/StateBanner.vue';
import TableSkeleton from '@/components/admin/TableSkeleton.vue';
import { commentApi, articleApi } from '@/api';
import { useAdminStore } from '@/stores/admin';
import { getCachedAdminPath } from '@/utils/adminPath';
import { ensurePass } from '@/utils/pass';
import { signedFetch } from '@/utils/signedFetch';
import { formatDateTime } from '@/utils/format';
import { useIsMobile } from '@/composables/useMedia';
import { downloadBlob } from '@/utils/download';

const adminStore = useAdminStore();
const isMobile = useIsMobile();

const list = ref([]);
const loading = ref(false);
const loadFailed = ref(false);
const page = ref(1);
const pageSize = 10;
const total = ref(0);
const status = ref('all');
const keyword = ref('');
const aiOnly = ref(false);
const articleId = ref(null);
const articleOptions = ref([]);

function statusText(s) {
  return { pending: '待审核', approved: '已通过', rejected: '已拒绝' }[s] || s;
}

function statusType(s) {
  return { pending: 'warning', approved: 'success', rejected: 'danger' }[s] || 'info';
}

async function load(p = page.value) {
  loading.value = true;
  loadFailed.value = false;
  try {
    const res = await commentApi.adminList({
      page: p,
      pageSize,
      status: status.value,
      keyword: keyword.value || undefined,
      ai_only: aiOnly.value ? '1' : undefined,
      article_id: articleId.value || undefined,
    });
    list.value = res.list;
    total.value = res.pagination.total;
    page.value = p;
  } catch (e) {
    loadFailed.value = true;
  } finally {
    loading.value = false;
  }
}

/** 文章筛选下拉数据源：后台文章列表（仅 id/标题，前端筛选用） */
async function loadArticleOptions() {
  try {
    const res = await articleApi.adminList({ page: 1, pageSize: 100, status: 'all' });
    articleOptions.value = res.list.map((a) => ({ id: a.id, title: a.title }));
  } catch (e) {
    /* 忽略：下拉无数据时不影响列表 */
  }
}

async function setStatus(row, s) {
  try {
    await commentApi.updateStatus(row.id, s);
    ElMessage.success('状态已更新');
    adminStore.fetchPending(); // 侧栏待审徽章即时刷新
    load();
  } catch (e) {
    /* 拦截器已提示 */
  }
}

/** AI 复核：重跑审核引擎（误拒恢复；pending/approved 判定自动更新状态） */
const reAiId = ref(null);
async function reAi(row) {
  reAiId.value = row.id;
  try {
    const res = await commentApi.reAi(row.id);
    ElMessage.success(res?.message || 'AI 复核完成');
    adminStore.fetchPending();
    load();
  } catch (e) {
    /* 拦截器已提示 */
  } finally {
    reAiId.value = null;
  }
}

/** 一键全部通过：全部待审评论直接通过（上限 1000 条），确认后执行 */
const approving = ref(false);
async function approveAll() {
  if (approving.value) return;
  try {
    await ElMessageBox.confirm('将全部待审核评论一次性通过（上限 1000 条），确定继续吗？', '全部通过', {
      type: 'warning',
      confirmButtonText: '全部通过',
      cancelButtonText: '取消',
    });
  } catch (e) {
    return; /* 取消 */
  }
  approving.value = true;
  try {
    const res = await commentApi.approveAll();
    if (!res.affected) ElMessage.info('当前没有待审核评论');
    else ElMessage.success(res?.message || '已全部通过');
    adminStore.fetchPending();
    load(1);
  } catch (e) {
    /* 拦截器已提示 */
  } finally {
    approving.value = false;
  }
}

/** 导出评论 CSV：原生 fetch 下载（绕过 JSON 拦截器，直接落盘文件；尊重当前筛选） */
const exporting = ref(false);
async function exportCsv() {
  if (exporting.value) return;
  exporting.value = true;
  try {
    await ensurePass();
    const key = getCachedAdminPath();
    const params = new URLSearchParams();
    if (status.value !== 'all') params.set('status', status.value);
    if (keyword.value.trim()) params.set('keyword', keyword.value.trim());
    if (aiOnly.value) params.set('ai_only', '1');
    if (articleId.value) params.set('article_id', articleId.value);
    const qs = params.toString();
    const resp = await signedFetch(`/api/${key}/comments/admin/export${qs ? `?${qs}` : ''}`);
    if (!resp.ok) {
      ElMessage.error('导出失败，请重试');
      return;
    }
    const blob = await resp.blob();
    // ⚠ 不要在这里 URL.createObjectURL：downloadBlob 内部自己创建并在 10s 后 revoke。
    // 这里再建一个等于凭空多出一个**永不释放**的 blob URL（引流了整份 CSV 的内存），
    // 而且变量 url 从未被使用 —— 先前从手写下载代码迁移到 downloadBlob 时的残留。
    const cd = resp.headers.get('Content-Disposition') || '';
    const m = cd.match(/filename="([^"]+)"/);
    downloadBlob(blob, m ? m[1] : 'comments.csv');
  } catch (e) {
    ElMessage.error('导出失败，请重试');
  } finally {
    exporting.value = false;
  }
}

async function remove(row) {
  try {
    await ElMessageBox.confirm('确定删除这条评论吗？', '删除确认', {
      type: 'warning',
      confirmButtonText: '删除',
      cancelButtonText: '取消',
    });
    await commentApi.remove(row.id);
    ElMessage.success('删除成功');
    load();
  } catch (e) {
    /* 取消 */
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
  // 服务端有 `if (!ids.length) return fail('请选择评论')` 兜底，
  // 但不该让一次空选择走到网络上：既多发一个请求，
  // 回来的提示也变成接口口径（「请选择评论」）而不是这一页的语境。
  if (!selection.value.length) return ElMessage.warning('请先选择评论');
  batchLoading.value = true;
  try {
    await commentApi.batchStatus(selection.value.map((r) => r.id), s);
    ElMessage.success(`已${s === 'approved' ? '通过' : '拒绝'} ${selection.value.length} 条评论`);
    selection.value = [];
    load();
  } catch (e) {
    /* 拦截器已提示 */
  } finally {
    batchLoading.value = false;
  }
}

/** 批量 AI 复核：对选中评论逐条重跑审核引擎（误拒批量恢复） */
async function batchReAi() {
  batchLoading.value = true;
  try {
    await Promise.all(selection.value.map((row) => commentApi.reAi(row.id)));
    ElMessage.success(`已复核 ${selection.value.length} 条评论`);
    adminStore.fetchPending();
    selection.value = [];
    load();
  } catch (e) {
    /* 拦截器已提示 */
  } finally {
    batchLoading.value = false;
  }
}

async function batchRemove() {
  // 没有这道检查时，未选中会弹出「确定删除选中的 0 条评论吗？」
  // —— 一个没有意义却要用户确认的对话框。
  if (!selection.value.length) return ElMessage.warning('请先选择评论');
  try {
    await ElMessageBox.confirm(`确定删除选中的 ${selection.value.length} 条评论吗？此操作不可恢复。`, '批量删除', {
      type: 'warning',
      confirmButtonText: '删除',
      cancelButtonText: '取消',
    });
  } catch (e) {
    return;
  }
  batchLoading.value = true;
  try {
    await commentApi.batchDelete(selection.value.map((r) => r.id));
    ElMessage.success(`已删除 ${selection.value.length} 条评论`);
    // 当前页被删空后回退一页
    if (list.value.length === selection.value.length && page.value > 1) page.value -= 1;
    selection.value = [];
    load();
  } catch (e) {
    /* 拦截器已提示 */
  } finally {
    batchLoading.value = false;
  }
}

onMounted(() => {
  load(1);
  loadArticleOptions();
});
</script>

<style scoped>
.comment-manage {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.toolbar {
  padding: 14px 20px;
}

.toolbar-left {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
}

.search-input {
  width: 240px;
}

.article-select {
  width: 200px;
}

.table-card {
  padding: 8px 16px 16px;
}

.user-cell {
  display: flex;
  align-items: center;
  gap: 10px;
}

.user-avatar {
  width: 32px;
  height: 32px;
  border-radius: 50%;
  background: linear-gradient(135deg, var(--accent), var(--pink));
  color: var(--white);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 0.85rem;
  font-weight: 700;
  flex-shrink: 0;
}

.user-name {
  font-weight: 500;
}

.content-cell {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.ip-mono {
  font-family: var(--font-mono);
  font-size: 0.78rem;
  color: var(--text-2);
}

.content-text {
  color: var(--text);
}

.content-article {
  font-size: 0.8rem;
  color: var(--text-3);
  transition: color var(--dur-base);
  max-width: 320px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.content-article:hover {
  color: var(--accent-text);
}

.pagination-wrap {
  display: flex;
  justify-content: flex-end;
  padding: 16px 0 8px;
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

.like-cell {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--text-2);
  font-variant-numeric: tabular-nums;
}


.reply-at {
  color: var(--accent-text);
  font-weight: 600;
}

</style>
