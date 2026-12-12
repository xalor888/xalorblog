<template>
  <div class="message-manage">
    <!-- 筛选 -->
    <div class="toolbar card">
      <el-radio-group v-model="status" @change="onFilterChange">
        <el-radio-button value="all">全部</el-radio-button>
        <el-radio-button value="pending">待审核</el-radio-button>
        <el-radio-button value="approved">已通过</el-radio-button>
        <el-radio-button value="rejected">已拒绝</el-radio-button>
      </el-radio-group>
      <el-checkbox v-model="aiOnly" class="ai-filter" @change="onFilterChange">仅看 AI 标记</el-checkbox>
      <el-input
        v-model="keyword"
        placeholder="搜索昵称/内容"
        size="small"
        clearable
        class="search-input"
        @keyup.enter="loadFirstPage"
        @clear="loadFirstPage"
      />
      <el-button size="small" plain :loading="exporting" @click="exportCsv">
        <XIcon name="Download" :size="13" /> 导出 CSV
      </el-button>
      <el-button size="small" type="success" plain :loading="approving" @click="approveAll">
        <XIcon name="Check" :size="13" /> 全部通过
      </el-button>
    </div>

    <!-- 列表 -->
    <div class="table-card card">
      <StateBanner v-if="loadFailed" message="加载留言列表失败，可能是网络波动或服务暂时不可用" :loading="loading" @retry="load(page)" />
      <TableSkeleton v-if="loading && !list.length" :rows="6" />
      <MobileCardList
        v-else-if="!loadFailed && isMobile"
        :items="mobileItems"
        :actions="mobileActions"
        selectable
        :selected-ids="selectedIds"
        aria-label="留言列表"
        id-prefix="msg"
        @toggle="toggleOne"
        @action="onMobileAction"
      >
        <template #empty>还没有留言</template>
      </MobileCardList>
      <el-table ref="tableRef" v-else-if="!loadFailed" :data="list" v-loading="loading && !!list.length" stripe @selection-change="onSelectionChange">
        <el-table-column type="selection" width="44" />
        <el-table-column label="昵称" width="130">
          <template #default="{ row }">
            <div class="user-cell">
              <span class="user-avatar">{{ (row.nickname || '?').charAt(0).toUpperCase() }}</span>
              <span>{{ row.nickname }}</span>
            </div>
          </template>
        </el-table-column>
        <el-table-column prop="content" label="留言内容" min-width="300" show-overflow-tooltip />
        <el-table-column label="状态" width="100" align="center">
          <template #default="{ row }">
            <el-tag :type="statusType(row.status)" size="small">{{ statusText(row.status) }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="AI 标记" width="150">
          <template #default="{ row }">
            <el-tooltip v-if="row.ai_reason" :content="`AI 审核原因：${row.ai_reason}`" placement="top">
              <el-tag type="warning" size="small" effect="light" class="ai-tag">
                <XIcon name="Sparkles" :size="12" /> {{ row.ai_reason.slice(0, 10) }}{{ row.ai_reason.length > 10 ? '…' : '' }}
              </el-tag>
            </el-tooltip>
            <span v-else class="ai-none">—</span>
          </template>
        </el-table-column>
        <el-table-column label="IP" width="130">
          <template #default="{ row }">
            <span class="ip-mono">{{ row.ip || '—' }}</span>
          </template>
        </el-table-column>
        <el-table-column label="时间" v-if="!isMobile" width="160">
          <template #default="{ row }">{{ formatDateTime(row.created_at) }}</template>
        </el-table-column>
        <el-table-column label="操作" :width="isMobile ? 140 : 320" :fixed="!isMobile ? 'right' : false">
          <template #default="{ row }">
            <el-button v-if="row.status !== 'approved'" size="small" link type="success" @click="setStatus(row, 'approved')">通过</el-button>
            <el-button v-if="row.status !== 'rejected'" size="small" link type="warning" @click="setStatus(row, 'rejected')">拒绝</el-button>
            <el-button v-if="row.status === 'rejected'" size="small" link :loading="reAiId === row.id" @click="reAi(row)">AI 复核</el-button>
            <el-button size="small" link type="primary" :title="row.reply ? '修改回复' : '回复留言'" @click="openReply(row)">
              {{ row.reply ? '编辑回复' : '回复' }}
            </el-button>
            <el-button size="small" link type="danger" @click="remove(row)">删除</el-button>
            <el-button v-if="!isMobile" size="small" link type="danger" @click="banIp(row)">封禁 IP</el-button>
          </template>
        </el-table-column>
        <template #empty>
          <span>还没有留言</span>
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

      <div v-if="undo.pending.value" class="undo-bar" role="status">
        <span>{{ undo.pending.value.label }}</span>
        <el-button size="small" type="primary" link :loading="undoing" @click="doUndo">撤销</el-button>
        <button class="undo-dismiss" type="button" aria-label="关闭撤销提示" @click="undo.dismiss()">
          <XIcon name="X" :size="13" />
        </button>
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

    <!-- 站长回复弹窗 -->
    <el-dialog
      ref="replyRef"
      v-model="replyDialog"
      title="回复留言"
      width="min(520px, 92vw)"
      :close-on-click-modal="false"
      @opened="onReplyOpened"
      @closed="onReplyClosed"
    >
      <el-input
        v-model="replyForm.content"
        type="textarea"
        :rows="5"
        maxlength="2000"
        show-word-limit
        placeholder="输入回复内容…"
      />
      <template #footer>
        <el-button v-if="replyForm.hasExisting" type="danger" plain :loading="replying" @click="clearReply">清空回复</el-button>
        <el-button @click="replyDialog = false">取消</el-button>
        <el-button type="primary" :loading="replying" @click="submitReply">发布回复</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue';
import { useRoute } from 'vue-router';
import { useFocusTrap } from '@/composables/useFocusTrap';
import { ElMessage, ElMessageBox } from 'element-plus';
import XIcon from '@/components/ui/XIcon.vue';
import StateBanner from '@/components/admin/StateBanner.vue';
import TableSkeleton from '@/components/admin/TableSkeleton.vue';
import MobileCardList from '@/components/admin/MobileCardList.vue';
import { messageApi, securityApi } from '@/api';
import { useAdminStore } from '@/stores/admin';
import { getCachedAdminPath } from '@/utils/adminPath';
import { apiHref } from '@/utils/siteLinks';
import { ensurePass } from '@/utils/pass';
import { signedFetch } from '@/utils/signedFetch';
import { formatDateTime } from '@/utils/format';
import { useIsMobile } from '@/composables/useMedia';
import { useUndo } from '@/composables/useUndo';
import { readListPrefs, writeListPrefs } from '@/utils/listPrefs';
import { downloadBlob } from '@/utils/download';
import { mapLimit } from '@/utils/concurrency';

const adminStore = useAdminStore();
const isMobile = useIsMobile();
const route = useRoute();

const list = ref([]);
const loading = ref(false);
const loadFailed = ref(false);
const VALID_STATUS = ['all', 'pending', 'approved', 'rejected'];
const PREF_KEY = 'xalor_admin_message_filters';
const PREF_SCHEMA = { status: VALID_STATUS, aiOnly: 'boolean' };
const savedPrefs = readListPrefs(PREF_KEY, PREF_SCHEMA, { status: 'all', aiOnly: false });
const queryStatus = String(route.query.status || '');
const initialStatus = VALID_STATUS.includes(queryStatus) ? queryStatus : savedPrefs.status;
const status = ref(initialStatus);
const aiOnly = ref(savedPrefs.aiOnly);
const keyword = ref('');

function onFilterChange() {
  writeListPrefs(PREF_KEY, { status: status.value, aiOnly: aiOnly.value }, PREF_SCHEMA);
  load(1);
}

/* 搜索框的 Enter / 清空也要显式落到第 1 页。
   Vue 会把事件对象作为第一个实参传给表达式；直接写 `load(1)` 时模板里虽然固定了 1，
   但同类搜索框一旦写成 `load`，事件对象就会落进 page。统一包一层无参函数，
   让 UI 事件与数据函数解耦，参数永远由这里决定。 */
function loadFirstPage() {
  load(1);
}

const undo = useUndo();
const undoing = ref(false);

async function doUndo() {
  if (undoing.value) return;
  undoing.value = true;
  try {
    await undo.run();
    ElMessage.success('已撤销');
    adminStore.fetchPending();
    load();
  } catch (e) {
    ElMessage.error('撤销失败，请手动核对');
  } finally {
    undoing.value = false;
  }
}
const page = ref(1);
const pageSize = 20;
const total = ref(0);

function statusText(s) {
  return { pending: '待审核', approved: '已通过', rejected: '已拒绝' }[s] || s;
}

function statusType(s) {
  return { pending: 'warning', approved: 'success', rejected: 'danger' }[s] || 'info';
}

/* 焦点陷阱：el-dialog 的 aria-modal="true" 需要真的困住焦点才算数。
   用 @opened/@closed 手动 engage —— watch(v-model) 的 nextTick 赶不上过渡动画。
   这个对话框的主体是 textarea，所以 initialFocus 直接指向它
   （默认的「第一个可聚焦元素」在 EP 的头部关闭按钮上，按一次 Tab 才能到输入框）。 */
const replyRef = ref(null);
const trap = useFocusTrap(
  computed(() => (replyRef.value && replyRef.value.$el) || null),
  computed(() => false),
  { initialFocus: '.el-textarea__inner' }
);
function onReplyOpened() { if (trap.value) trap.value.engage(); }
function onReplyClosed() { if (trap.value) trap.value.disengage(); }

async function load(p = page.value) {
  loading.value = true;
  loadFailed.value = false;
  try {
    const res = await messageApi.adminList({
      page: p,
      pageSize,
      status: status.value,
      ai_only: aiOnly.value ? '1' : undefined,
      keyword: keyword.value.trim() || undefined,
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

async function setStatus(row, s) {
  try {
    await messageApi.updateStatus(row.id, s);
    ElMessage.success('状态已更新');
    adminStore.fetchPending(); // 侧栏待审徽章即时刷新
    load();
  } catch (e) {
    /* 拦截器已提示 */
  }
}

/** AI 复核：重跑审核引擎（误拒恢复） */
const reAiId = ref(null);
async function reAi(row) {
  reAiId.value = row.id;
  try {
    const res = await messageApi.reAi(row.id);
    ElMessage.success(res?.message || 'AI 复核完成');
    adminStore.fetchPending();
    load();
  } catch (e) {
    /* 拦截器已提示 */
  } finally {
    reAiId.value = null;
  }
}

/** 一键全部通过：全部待审留言直接通过（上限 1000 条）；带 AI 标记的会被跳过 */
const approving = ref(false);
async function approveAll() {
  if (approving.value) return;
  try {
    await ElMessageBox.confirm(
      '将全部待审核留言一次性通过（上限 1000 条）。带 AI 标记的留言不会自动通过，需逐条判断。确定继续吗？',
      '全部通过',
      { type: 'warning', confirmButtonText: '全部通过', cancelButtonText: '取消' }
    );
  } catch (e) {
    return; /* 取消 */
  }
  approving.value = true;
  try {
    const res = await messageApi.approveAll();
    if (!res.affected && !res.skipped) ElMessage.info(res?.message || '当前没有待审核留言');
    else ElMessage.success(res?.message || '已全部通过');
    adminStore.fetchPending();
    load(1);
  } catch (e) {
    /* 拦截器已提示 */
  } finally {
    approving.value = false;
  }
}

/** 导出留言 CSV：原生 fetch 下载（绕过 JSON 拦截器；尊重当前筛选） */
const exporting = ref(false);
async function exportCsv() {
  if (exporting.value) return;
  exporting.value = true;
  try {
    await ensurePass();
    const key = getCachedAdminPath();
    const params = new URLSearchParams();
    if (status.value !== 'all') params.set('status', status.value);
    if (aiOnly.value) params.set('ai_only', '1');
    if (keyword.value.trim()) params.set('keyword', keyword.value.trim());
    const qs = params.toString();
    const resp = await signedFetch(apiHref(`${key}/messages/admin/export${qs ? `?${qs}` : ''}`));
    if (!resp.ok) {
      ElMessage.error('导出失败，请重试');
      return;
    }
    const blob = await resp.blob();
    // 见 CommentManage.exportCsv：downloadBlob 自己创建并 revoke，
    // 这里再建一个就是永不释放的泄漏（变量也从未使用）。
    const cd = resp.headers.get('Content-Disposition') || '';
    const m = cd.match(/filename="([^"]+)"/);
    downloadBlob(blob, m ? m[1] : 'messages.csv');
  } catch (e) {
    ElMessage.error('导出失败，请重试');
  } finally {
    exporting.value = false;
  }
}

async function remove(row) {
  try {
    await ElMessageBox.confirm('确定删除这条留言吗？', '删除确认', {
      type: 'warning',
      confirmButtonText: '删除',
      cancelButtonText: '取消',
    });
    await messageApi.remove(row.id);
    ElMessage.success('删除成功');
    if (list.value.length === 1 && page.value > 1) page.value -= 1;
    adminStore.fetchPending();
    load();
  } catch (e) {
    /* 取消 */
  }
}

// ---------- 站长回复 ----------
const replyDialog = ref(false);
const replyForm = ref({ id: null, content: '', hasExisting: false });

function openReply(row) {
  replyForm.value = { id: row.id, content: row.reply || '', hasExisting: !!row.reply };
  replyDialog.value = true;
}

const replying = ref(false);
async function submitReply() {
  if (!replyForm.value.content.trim()) {
    ElMessage.warning('请输入回复内容');
    return;
  }
  replying.value = true;
  try {
    await messageApi.reply(replyForm.value.id, replyForm.value.content.trim());
    ElMessage.success('回复已发布');
    replyDialog.value = false;
    load();
  } catch (e) {
    /* 拦截器已提示 */
  } finally {
    replying.value = false;
  }
}

async function clearReply() {
  try {
    await ElMessageBox.confirm('确定清空此留言的站长回复吗？', '清空确认', {
      type: 'warning',
      confirmButtonText: '确定清空',
      cancelButtonText: '取消',
    });
  } catch (e) {
    return;
  }
  replying.value = true;
  try {
    await messageApi.reply(replyForm.value.id, '');
    ElMessage.success('回复已清空');
    replyDialog.value = false;
    load();
  } catch (e) {
    /* 拦截器已提示 */
  } finally {
    replying.value = false;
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
const BATCH_AI_CONCURRENCY = 3;

function onSelectionChange(rows) {
  selection.value = rows;
}

const mobileItems = computed(() => list.value.map((r) => ({
  id: r.id,
  title: `${r.nickname || '匿名'}：${r.content || ''}`.slice(0, 90),
  badge: statusText(r.status),
  badgeTone: r.status === 'approved' ? 'ok' : (r.status === 'pending' ? 'warn' : 'info'),
  meta: [r.ai_reason ? `AI：${r.ai_reason}` : '', formatDateTime(r.created_at)].filter(Boolean).join(' · '),
  sub: r.reply ? `已回复：${r.reply}`.slice(0, 80) : '',
})));

const selectedIds = computed(() => selection.value.map((r) => r.id));

const mobileActions = [
  { key: 'approve', label: '通过', tone: 'success', when: (item) => item.badge !== '已通过' },
  { key: 'reject', label: '拒绝', tone: 'default', when: (item) => item.badge !== '已拒绝' },
  { key: 'reai', label: 'AI 复核', when: (item) => item.badge === '已拒绝' },
  { key: 'reply', label: '回复', tone: 'primary' },
  { key: 'delete', label: '删除', tone: 'danger' },
];

function toggleOne(id) {
  if (selection.value.some((r) => r.id === id)) {
    selection.value = selection.value.filter((r) => r.id !== id);
  } else {
    const row = list.value.find((r) => r.id === id);
    if (row) selection.value = [...selection.value, row];
  }
}

function onMobileAction({ key, item }) {
  const row = list.value.find((r) => r.id === item.id);
  if (!row) return;
  if (key === 'delete') remove(row);
  else if (key === 'reply') openReply(row);
  else if (key === 'reai') reAi(row);
  // 卡片动作 key 是 UI 语义（approve/reject），不是接口状态值（approved/rejected）。
  // 直接把 key 传下去会发出 {status:'approve'}，被服务端 REVIEW_STATUS 校验拒成「非法状态」。
  else if (key === 'approve') setStatus(row, 'approved');
  else if (key === 'reject') setStatus(row, 'rejected');
}

async function batchSetStatus(s) {
  if (!selection.value.length) return ElMessage.warning('请先选择留言');
  const before = selection.value.map((r) => ({ id: r.id, status: r.status }));
  batchLoading.value = true;
  try {
    await messageApi.batchStatus(selection.value.map((r) => r.id), s);
    ElMessage.success(`已${s === 'approved' ? '通过' : '拒绝'} ${selection.value.length} 条留言`);
    clearSelection();
    undo.offer({
      label: `已${s === 'approved' ? '通过' : '拒绝'} ${before.length} 条留言`,
      undo: async () => {
        const groups = new Map();
        for (const b of before) {
          if (!groups.has(b.status)) groups.set(b.status, []);
          groups.get(b.status).push(b.id);
        }
        for (const [st, ids] of groups) {
          await messageApi.batchStatus(ids, st);
        }
      },
    });
    adminStore.fetchPending();
    load();
  } catch (e) {
    /* 拦截器已提示 */
  } finally {
    batchLoading.value = false;
  }
}

/** 批量 AI 复核：对选中留言逐条重跑审核引擎。
 *  复核按 AI 结论直接更新状态——待审中的留言若被判通过会立即公开展示，需显式确认 */
async function batchReAi() {
  if (!selection.value.length) return ElMessage.warning('请先选择留言');
  const rows = [...selection.value];
  const pendingCount = rows.filter((r) => r.status === 'pending').length;
  const rejectedCount = rows.filter((r) => r.status === 'rejected').length;
  try {
    await ElMessageBox.confirm(
      `将对选中的 ${rows.length} 条留言执行 AI 复核（待审 ${pendingCount} 条、已拒 ${rejectedCount} 条），并按 AI 结论直接更新状态：判定通过的留言会立即公开展示。确定继续吗？`,
      '批量 AI 复核',
      { type: 'warning', confirmButtonText: '开始复核', cancelButtonText: '取消' }
    );
  } catch (e) {
    return; /* 取消 */
  }
  batchLoading.value = true;
  try {
    const results = await mapLimit(rows, BATCH_AI_CONCURRENCY, (row) => messageApi.reAi(row.id));
    const succeeded = results.filter((r) => r.ok);
    const failedRows = rows.filter((row, i) => !results[i].ok);
    const tally = { approved: 0, pending: 0, rejected: 0 };
    for (const r of succeeded) {
      const st = r.value?.status;
      if (st && tally[st] !== undefined) tally[st] += 1;
    }
    if (failedRows.length) {
      selection.value = failedRows;
      ElMessage.warning({
        message: `复核部分完成：成功 ${succeeded.length} 条（通过 ${tally.approved}、转人工 ${tally.pending}、拒绝 ${tally.rejected}），失败 ${failedRows.length} 条。失败项已保留选中，可再次复核重试。`,
        duration: 8000,
        showClose: true,
      });
    } else {
      ElMessage.success(`复核完成：通过 ${tally.approved} 条，转人工 ${tally.pending} 条，拒绝 ${tally.rejected} 条`);
      clearSelection();
    }
    adminStore.fetchPending();
    load();
  } catch (e) {
    ElMessage.error('批量复核失败，未确认任何结果，请重试');
  } finally {
    batchLoading.value = false;
  }
}

/** 封禁该留言来源 IP（默认 30 天，安全中心可解封） */
async function banIp(row) {
  if (!row.ip) {
    ElMessage.warning('该留言没有记录 IP，无法封禁');
    return;
  }
  try {
    await ElMessageBox.confirm(
      `确定封禁来源 IP ${row.ip} 吗？默认封禁 30 天，期间该 IP 无法访问站点（安全中心可提前解封）。`,
      '封禁 IP',
      { type: 'warning', confirmButtonText: '封禁', cancelButtonText: '取消' }
    );
  } catch (e) {
    return; /* 取消 */
  }
  try {
    const res = await securityApi.ban(row.ip);
    ElMessage.success(res?.message || '已封禁');
  } catch (e) {
    /* 拦截器已提示 */
  }
}

async function batchRemove() {
  // 没有这道检查时，未选中会弹出「确定删除选中的 0 条留言吗？」
  // —— 一个没有意义却要用户确认的对话框。
  if (!selection.value.length) return ElMessage.warning('请先选择留言');
  try {
    await ElMessageBox.confirm(`确定删除选中的 ${selection.value.length} 条留言吗？此操作不可恢复。`, '批量删除', {
      type: 'warning',
      confirmButtonText: '删除',
      cancelButtonText: '取消',
    });
  } catch (e) {
    return;
  }
  batchLoading.value = true;
  try {
    await messageApi.batchDelete(selection.value.map((r) => r.id));
    ElMessage.success(`已删除 ${selection.value.length} 条留言`);
    // 当前页被删空后回退一页
    if (list.value.length === selection.value.length && page.value > 1) page.value -= 1;
    clearSelection();
    adminStore.fetchPending();
    load();
  } catch (e) {
    /* 拦截器已提示 */
  } finally {
    batchLoading.value = false;
  }
}

onMounted(load);
</script>

<style scoped>
.message-manage {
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
.pagination-wrap {
  display: flex;
  justify-content: center;
  padding-top: 14px;
}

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

.ip-mono {
  font-family: var(--font-mono);
  font-size: 0.78rem;
  color: var(--text-2);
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

.reply-tip {
  font-size: 0.8rem;
  color: var(--text-3);
  margin: -4px 0 12px;
}
</style>
