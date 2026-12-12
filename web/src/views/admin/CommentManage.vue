<template>
  <div class="comment-manage">
    <!-- 筛选 -->
    <div class="toolbar card">
      <div class="toolbar-left">
        <el-radio-group v-model="status" @change="onFilterChange">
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
        <el-checkbox v-model="aiOnly" @change="onFilterChange">仅看 AI 标记</el-checkbox>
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
      <!-- 窄屏：表格转卡片（D5）。评论正文是长文本，横向表格在 390px 下几乎不可读。 -->
      <MobileCardList
        v-else-if="!loadFailed && isMobile"
        :items="mobileItems"
        :actions="mobileActions"
        selectable
        :selected-ids="selectedIds"
        aria-label="评论列表"
        id-prefix="cmt"
        @toggle="toggleOne"
        @action="onMobileAction"
      >
        <template #empty>暂无评论</template>
      </MobileCardList>
      <el-table v-else-if="!loadFailed" ref="tableRef" :data="list" v-loading="loading && !!list.length" stripe @selection-change="onSelectionChange">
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

      <!-- 批量操作后的撤销条：只保留「刚才那一次」，15 秒后自动消失。
           删除不可撤销（服务端已物理删除），所以删除按钮不走这里。 -->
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
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue';
import { useRoute } from 'vue-router';
import { ElMessage, ElMessageBox } from 'element-plus';
import { Search } from '@element-plus/icons-vue';
import XIcon from '@/components/ui/XIcon.vue';
import StateBanner from '@/components/admin/StateBanner.vue';
import TableSkeleton from '@/components/admin/TableSkeleton.vue';
import MobileCardList from '@/components/admin/MobileCardList.vue';
import { commentApi, articleApi } from '@/api';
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

/**
 * 批量撤销：记录「操作前的每条状态」，撤销时逐条写回原值。
 *
 * 为什么不能只发一次「反向批量」：一批里可能混着 pending / approved / rejected，
 * 统一设成某一个值会把原本已通过的也改掉。所以按原状态分组，
 * 每组发一次 batchStatus —— 请求数 = 本批里出现过的状态种类（≤3）。
 */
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

const list = ref([]);
const loading = ref(false);
const loadFailed = ref(false);
const page = ref(1);
const pageSize = 10;
const total = ref(0);
/**
 * 初始筛选可来自 URL（`?status=pending`）。
 *
 * 为什么必须有：命令面板与仪表盘的「审待审评论」都是一次点击直达，
 * 如果落地页仍停在「全部」，用户还得再点一次「待审核」—— 点击路径变成 2 次，
 * 而且他刚点的那条链接看起来「没生效」。深链只认合法枚举值，
 * 非法值退回 all（不把 URL 当可信输入拼进请求）。
 */
const VALID_STATUS = ['all', 'pending', 'approved', 'rejected'];
/**
 * 初始筛选优先级：URL 深链 > 本地记忆 > all。
 * 深链必须赢：命令面板/仪表盘刚点的那条链接如果被「上次的筛选」盖掉，
 * 用户会看到自己点的动作没生效。
 */
const PREF_KEY = 'xalor_admin_comment_filters';
const PREF_SCHEMA = { status: VALID_STATUS, aiOnly: 'boolean' };
const savedPrefs = readListPrefs(PREF_KEY, PREF_SCHEMA, { status: 'all', aiOnly: false });
const queryStatus = String(route.query.status || '');
const initialStatus = VALID_STATUS.includes(queryStatus) ? queryStatus : savedPrefs.status;
const status = ref(initialStatus);
const keyword = ref('');
const aiOnly = ref(savedPrefs.aiOnly);
const articleId = ref(null);
const articleOptions = ref([]);

function onFilterChange() {
  writeListPrefs(PREF_KEY, { status: status.value, aiOnly: aiOnly.value }, PREF_SCHEMA);
  load(1);
}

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

/** 一键全部通过：全部待审评论直接通过（上限 1000 条），确认后执行。
 *  与留言页一致：带 AI 标记的评论不随「全部通过」放行 —— 被引擎怀疑过的内容
 *  需要逐条人工判断。原实现把 AI 标记项也一起通过，而确认文案只写「全部通过」，
 *  审核员以为自己只放行了干净评论。 */
const approving = ref(false);
async function approveAll() {
  if (approving.value) return;
  try {
    await ElMessageBox.confirm(
      '将全部待审核评论一次性通过（上限 1000 条）。带 AI 标记的评论不会自动通过，需逐条判断。确定继续吗？',
      '全部通过',
      {
      type: 'warning',
      confirmButtonText: '全部通过',
      cancelButtonText: '取消',
      }
    );
  } catch (e) {
    return; /* 取消 */
  }
  approving.value = true;
  try {
    const res = await commentApi.approveAll();
    if (!res.affected && !res.skipped) ElMessage.info(res?.message || '当前没有待审核评论');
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
    const resp = await signedFetch(apiHref(`${key}/comments/admin/export${qs ? `?${qs}` : ''}`));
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
    if (list.value.length === 1 && page.value > 1) page.value -= 1;
    adminStore.fetchPending();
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
/** 批量 AI 复核的固定并发上限：3 条同时在途，兼顾速度与上游限流。 */
const BATCH_AI_CONCURRENCY = 3;

function onSelectionChange(rows) {
  selection.value = rows;
}

/* ---------- 窄屏卡片映射（D5） ---------- */
const STATUS_LABEL = { pending: '待审', approved: '已通过', rejected: '已拒绝' };
const mobileItems = computed(() => list.value.map((r) => ({
  id: r.id,
  title: `${r.nickname || '匿名'}：${r.content || ''}`.slice(0, 90),
  badge: STATUS_LABEL[r.status] || r.status,
  badgeTone: r.status === 'approved' ? 'ok' : (r.status === 'pending' ? 'warn' : 'info'),
  meta: [r.article_title ? `文章：${r.article_title}` : '', formatDateTime(r.created_at)].filter(Boolean).join(' · '),
})));

const selectedIds = computed(() => selection.value.map((r) => r.id));

const mobileActions = [
  { key: 'approve', label: '通过', tone: 'success', when: (item) => item.badge !== '已通过' },
  { key: 'reject', label: '拒绝', tone: 'default', when: (item) => item.badge !== '已拒绝' },
  { key: 'reai', label: 'AI 复核', when: (item) => item.badge === '已拒绝' },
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
  if (key === 'approve') setStatus(row, 'approved');
  else if (key === 'reject') setStatus(row, 'rejected');
  else if (key === 'reai') reAi(row);
  else if (key === 'delete') remove(row);
}

async function batchSetStatus(s) {
  // 服务端有 `if (!ids.length) return fail('请选择评论')` 兜底，
  // 但不该让一次空选择走到网络上：既多发一个请求，
  // 回来的提示也变成接口口径（「请选择评论」）而不是这一页的语境。
  if (!selection.value.length) return ElMessage.warning('请先选择评论');
  // 先快照原状态再发请求：请求成功后列表会重载，届时 row.status 已是新值，
  // 再想「撤销回什么」就没有依据了。
  const before = selection.value.map((r) => ({ id: r.id, status: r.status }));
  batchLoading.value = true;
  try {
    await commentApi.batchStatus(selection.value.map((r) => r.id), s);
    ElMessage.success(`已${s === 'approved' ? '通过' : '拒绝'} ${selection.value.length} 条评论`);
    clearSelection();
    undo.offer({
      label: `已${s === 'approved' ? '通过' : '拒绝'} ${before.length} 条评论`,
      undo: async () => {
        // 按原状态分组回写：混批里可能既有 pending 也有 approved，统一设一个值会改错
        const groups = new Map();
        for (const b of before) {
          if (!groups.has(b.status)) groups.set(b.status, []);
          groups.get(b.status).push(b.id);
        }
        for (const [st, ids] of groups) {
          await commentApi.batchStatus(ids, st);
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

/**
 * 批量 AI 复核：对选中评论逐条重跑审核引擎（误拒批量恢复）。
 *
 * 三个必须显式处理的点：
 *   1. 复核会按 AI 结论**直接更新状态**，待审评论被判通过就立刻公开，
 *      所以先确认，并把「待审 N 条」与「将公开」写进问句；
 *   2. AI 调用有成本、也会打到上游限流，固定并发窗口而不是一次性发起 N 个；
 *   3. 部分失败不能显示成「已复核 N 条」——只报成功数，失败项保留选中可重试。
 */
async function batchReAi() {
  if (!selection.value.length) return ElMessage.warning('请先选择评论');
  const rows = [...selection.value];
  const pendingCount = rows.filter((r) => r.status === 'pending').length;
  try {
    await ElMessageBox.confirm(
      `将对选中的 ${rows.length} 条评论执行 AI 复核（其中待审 ${pendingCount} 条）。` +
      '复核结果会直接更新状态：判定为通过的评论将立即公开展示。确定继续吗？',
      '批量 AI 复核',
      { type: 'warning', confirmButtonText: '开始复核', cancelButtonText: '取消' }
    );
  } catch (e) {
    return; /* 取消 */
  }
  batchLoading.value = true;
  try {
    const results = await mapLimit(rows, BATCH_AI_CONCURRENCY, (row) => commentApi.reAi(row.id));
    const succeeded = results.filter((r) => r.ok);
    const failedRows = rows.filter((row, i) => !results[i].ok);
    const tally = { approved: 0, pending: 0, rejected: 0 };
    for (const r of succeeded) {
      const status = r.value?.status;
      if (status && tally[status] !== undefined) tally[status] += 1;
    }
    if (failedRows.length) {
      // 失败项保留选中，用户可以直接再点一次「批量 AI 复核」重试；
      // 成功项移除，避免重试时重复调用（重复调用既浪费模型额度也可能被限流）。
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
    // mapLimit 本身不抛单条错误；走到这里是编排层异常。
    // 明确告知没有一条被确认成功，而不是让批量按钮静默恢复。
    ElMessage.error('批量复核失败，未确认任何结果，请重试');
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
    clearSelection();
    adminStore.fetchPending();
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

/* 撤销条样式在 styles/main.css（五个列表页共用一份） */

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
