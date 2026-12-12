<template>
  <div class="note-manage">
    <div class="card toolbar">
      <div class="toolbar-row">
        <el-input
          v-model="query.keyword"
          placeholder="搜索手记内容…"
          size="default"
          clearable
          style="max-width: 260px"
          @keyup.enter="reload"
          @clear="reload"
        />
        <el-select v-model="query.status" style="width: 130px" @change="onFilterChange">
          <el-option label="全部状态" value="all" />
          <el-option label="已发布" value="published" />
          <el-option label="草稿" value="draft" />
        </el-select>
        <el-select v-model="query.sort" style="width: 150px" @change="onFilterChange">
          <el-option label="最新在前" value="latest" />
          <el-option label="最早在前" value="oldest" />
        </el-select>
        <div class="toolbar-spacer"></div>
        <router-link :to="adminHref('notes/new')">
          <el-button type="primary"><XIcon name="SquarePen" :size="14" /> 写手记</el-button>
        </router-link>
      </div>

      <div v-if="selection.length" class="batch-row">
        <span class="batch-count">已选 {{ selection.length }} 条</span>
        <el-button size="small" @click="batch('publish')">发布</el-button>
        <el-button size="small" @click="batch('draft')">转草稿</el-button>
        <el-button size="small" @click="batch('pin')">置顶</el-button>
        <el-button size="small" @click="batch('unpin')">取消置顶</el-button>
        <el-button size="small" type="danger" plain @click="batchDelete">删除</el-button>
        <el-button size="small" link @click="clearSelection">取消选择</el-button>
      </div>

      <div v-if="undo.pending.value" class="undo-bar" role="status">
        <span>{{ undo.pending.value.label }}</span>
        <el-button size="small" type="primary" link :loading="undoing" @click="doUndo">撤销</el-button>
        <button class="undo-dismiss" type="button" aria-label="关闭撤销提示" @click="undo.dismiss()">
          <XIcon name="X" :size="13" />
        </button>
      </div>
    </div>

    <div class="card table-card">
      <StateBanner v-if="loadFailed" message="加载手记列表失败，可能是网络波动或服务暂时不可用" :loading="loading" @retry="load()" />
      <TableSkeleton v-if="loading && !list.length" :rows="6" />
      <MobileCardList
        v-else-if="!loadFailed && isMobile"
        :items="mobileItems"
        :actions="mobileActions"
        selectable
        :selected-ids="selectedIds"
        aria-label="手记列表"
        id-prefix="note"
        @toggle="toggleOne"
        @action="onMobileAction"
      >
        <template #empty>还没有手记，点「写手记」发布第一条</template>
      </MobileCardList>
      <el-table ref="tableRef" v-else-if="!loadFailed"
        :data="list"
        v-loading="loading && !!list.length"
        stripe
        @selection-change="(rows) => (selection = rows)"
      >
        <el-table-column type="selection" width="44" />
        <el-table-column label="内容" min-width="260">
          <template #default="{ row }">
            <div class="content-cell">
              <span v-if="row.is_pinned" class="pin-tag" title="置顶"><XIcon name="Pin" :size="12" /></span>
              <span class="excerpt">{{ row.excerpt || '（无内容）' }}</span>
              <span v-if="row.image_count" class="img-tag"><XIcon name="Image" :size="11" />{{ row.image_count }}</span>
            </div>
            <div v-if="row.mood || row.location" class="sub-line">
              <span v-if="row.mood">{{ row.mood }}</span>
              <span v-if="row.location">{{ row.location }}</span>
            </div>
          </template>
        </el-table-column>
        <el-table-column label="状态" width="96" align="center">
          <template #default="{ row }">
            <el-tag size="small" :type="row.status === 'published' ? 'success' : 'info'" effect="plain">
              {{ row.status === 'published' ? '已发布' : '草稿' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="点赞" prop="likes" width="80" align="center" v-if="!isMobile" />
        <el-table-column label="时间" width="160" v-if="!isMobile">
          <template #default="{ row }">{{ formatDateTime(row.published_at || row.created_at) }}</template>
        </el-table-column>
        <el-table-column label="操作" :width="isMobile ? 110 : 170" fixed="right">
          <template #default="{ row }">
            <el-button size="small" link type="primary" :disabled="busyId === row.id" @click="togglePin(row)">
              {{ row.is_pinned ? '取消置顶' : '置顶' }}
            </el-button>
            <el-button size="small" link type="primary" @click="edit(row)">编辑</el-button>
            <el-button size="small" link type="danger" @click="remove(row)">删除</el-button>
          </template>
        </el-table-column>
        <template #empty>
          <span>还没有手记，点「写手记」发布第一条</span>
        </template>
      </el-table>

      <div class="pager">
        <el-pagination
          layout="prev, pager, next, total"
          :total="pagination.total"
          :page-size="pagination.pageSize"
          :current-page="pagination.page"
          @current-change="changePage"
        />
      </div>
    </div>
  </div>
</template>

<script setup>
import { onMounted, reactive, ref, computed } from 'vue';
import { useRouter } from 'vue-router';
import { ElMessage, ElMessageBox } from 'element-plus';
import XIcon from '@/components/ui/XIcon.vue';
import StateBanner from '@/components/admin/StateBanner.vue';
import TableSkeleton from '@/components/admin/TableSkeleton.vue';
import MobileCardList from '@/components/admin/MobileCardList.vue';
import { noteApi } from '@/api';
import { adminHref } from '@/utils/adminPath';
import { formatDateTime } from '@/utils/format';
import { useIsMobile } from '@/composables/useMedia';
import { useUndo } from '@/composables/useUndo';
import { readListPrefs, writeListPrefs } from '@/utils/listPrefs';

const router = useRouter();
const isMobile = useIsMobile();

const list = ref([]);
const loading = ref(false);
const loadFailed = ref(false);
const selection = ref([]);
const tableRef = ref(null);
function clearSelection() {
  selection.value = [];
  tableRef.value?.clearSelection?.();
}
const busyId = ref(null);
const PREF_KEY = 'xalor_admin_note_filters';
const ACTION_LABEL = { publish: '发布', draft: '转草稿', pin: '置顶', unpin: '取消置顶' };
const PREF_SCHEMA = { status: ['all', 'published', 'draft'], sort: ['latest', 'oldest'] };
const savedPrefs = readListPrefs(PREF_KEY, PREF_SCHEMA, { status: 'all', sort: 'latest' });
const query = reactive({ keyword: '', status: savedPrefs.status, sort: savedPrefs.sort });
const pagination = reactive({ page: 1, pageSize: 10, total: 0 });

function onFilterChange() {
  writeListPrefs(PREF_KEY, { status: query.status, sort: query.sort }, PREF_SCHEMA);
  reload();
}

const undo = useUndo();
const undoing = ref(false);

async function doUndo() {
  if (undoing.value) return;
  undoing.value = true;
  try {
    await undo.run();
    ElMessage.success('已撤销');
    load();
  } catch (e) {
    ElMessage.error('撤销失败，请手动核对');
  } finally {
    undoing.value = false;
  }
}

async function load() {
  loading.value = true;
  loadFailed.value = false;
  try {
    const data = await noteApi.adminList({
      page: pagination.page,
      pageSize: pagination.pageSize,
      keyword: query.keyword.trim() || undefined,
      status: query.status,
      sort: query.sort,
    });
    list.value = data?.list || [];
    Object.assign(pagination, { total: data?.pagination?.total || 0 });
  } catch (e) {
    loadFailed.value = true;
  } finally {
    loading.value = false;
  }
}

function reload() {
  pagination.page = 1;
  load();
}

function changePage(p) {
  pagination.page = p;
  load();
}

function edit(row) {
  router.push(adminHref(`notes/${row.id}/edit`));
}

async function togglePin(row) {
  busyId.value = row.id;
  try {
    await noteApi.batchUpdate([row.id], row.is_pinned ? 'unpin' : 'pin');
    row.is_pinned = !row.is_pinned;
    ElMessage.success(row.is_pinned ? '已置顶' : '已取消置顶');
  } catch (e) {
    /* 拦截器已提示 */
  } finally {
    busyId.value = null;
  }
}

async function remove(row) {
  try {
    // 把「删的是哪一条」写进问句。
    // 原先只有一句「删除后不可恢复，确定删除这条手记？」——
    // 手记列表里每行长得都差不多，用户在点完删除之后、确认之前**看不到自己在删哪一条**，
    // 点错行和点对行弹出的提示一字不差。
    // 列表接口为了性能不返整列 mediumtext（row.content 为 undefined），只返 row.excerpt。
    // 原来读 row.content 导致这里永远退回 #id，完全看不到自己在删哪一条。
    const rawPreview = String(row.excerpt || row.content || '').replace(/\s+/g, ' ').trim();
    const excerpt = rawPreview.slice(0, 40);
    const which = excerpt ? `「${excerpt}${rawPreview.length > 40 ? '…' : ''}」` : `#${row.id}`;
    // 中文里「手记」与引号之间不留空格（原先写成 `手记 ${which} 吗` 会出现多余间距）
    await ElMessageBox.confirm(`确定删除手记${which}吗？此操作不可恢复。`, '删除确认', { type: 'warning' });
  } catch (e) {
    return;
  }
  try {
    await noteApi.remove(row.id);
    ElMessage.success('已删除');
    if (list.value.length === 1 && pagination.page > 1) pagination.page -= 1;
    load();
  } catch (e) {
    /* 拦截器已提示 */
  }
}

async function batch(action) {
  const ids = selection.value.map((r) => r.id);
  // 与 ArticleManage 保持一致：未选中就点批量操作要说一句，
  // 原来这里是静默 return —— 点了完全没反应。
  if (!ids.length) return ElMessage.warning('请先选择手记');
  const before = selection.value.map((r) => ({
    id: r.id,
    is_pinned: !!r.is_pinned,
    status: r.status === 'published' ? 'published' : 'draft',
  }));
  try {
    await noteApi.batchUpdate(ids, action);
    ElMessage.success('操作完成');
    clearSelection(); // 同步清空 el-table 勾选态
    // 只有状态/置顶类动作可逆；批量删除是物理删除，不进撤销条。
    const inverse = { publish: 'draft', draft: 'publish' }[action];
    if (inverse || action === 'pin' || action === 'unpin') {
      undo.offer({
        label: `已${ACTION_LABEL[action] || '操作'} ${before.length} 条手记`,
        undo: async () => {
          if (inverse) {
            // 只回滚「本来不是目标状态」的那些：原本已发布的不能被一次撤销打回草稿。
            const idsToInvert = before.filter((b) => b.status === inverse).map((b) => b.id);
            if (idsToInvert.length) await noteApi.batchUpdate(idsToInvert, inverse);
          } else {
            const pinIds = before.filter((b) => b.is_pinned).map((b) => b.id);
            const unpinIds = before.filter((b) => !b.is_pinned).map((b) => b.id);
            if (pinIds.length) await noteApi.batchUpdate(pinIds, 'pin');
            if (unpinIds.length) await noteApi.batchUpdate(unpinIds, 'unpin');
          }
        },
      });
    }
    load();
  } catch (e) {
    /* 拦截器已提示 */
  }
}

async function batchDelete() {
  const ids = selection.value.map((r) => r.id);
  if (!ids.length) return ElMessage.warning('请先选择手记');
  try {
    await ElMessageBox.confirm(`确定删除选中的 ${ids.length} 条手记？此操作不可恢复。`, '批量删除', { type: 'warning' });
  } catch (e) {
    return;
  }
  try {
    await noteApi.batchDelete(ids);
    ElMessage.success('已删除');
    if (list.value.length === ids.length && pagination.page > 1) pagination.page -= 1;
    clearSelection();
    load();
  } catch (e) {
    /* 拦截器已提示 */
  }
}

const mobileItems = computed(() => list.value.map((r) => ({
  id: r.id,
  title: (r.excerpt || '（无内容）').slice(0, 90),
  badge: r.is_pinned ? '置顶' : (r.status === 'published' ? '已发布' : '草稿'),
  badgeTone: r.status === 'published' ? 'ok' : 'warn',
  meta: [r.mood, r.location, formatDateTime(r.published_at || r.created_at)].filter(Boolean).join(' · '),
  sub: r.image_count ? `${r.image_count} 张图片` : '',
})));

const selectedIds = computed(() => selection.value.map((r) => r.id));

const mobileActions = [
  { key: 'pin', label: '置顶', tone: 'primary', when: (item) => item.badge !== '置顶' },
  { key: 'unpin', label: '取消置顶', tone: 'default', when: (item) => item.badge === '置顶' },
  { key: 'edit', label: '编辑', tone: 'primary' },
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
  if (key === 'edit') edit(row);
  else if (key === 'delete') remove(row);
  else togglePin(row);
}

onMounted(load);
</script>

<style scoped>
.note-manage { display: flex; flex-direction: column; gap: 14px; }
.toolbar { padding: 14px 16px; }
.toolbar-row { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
.toolbar-spacer { flex: 1; }
.batch-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-top: 12px;
  padding-top: 12px;
  border-top: 1px solid var(--border);
}
.batch-count { font-size: 13px; color: var(--text-2); margin-right: 4px; }
.table-card { padding: 6px 6px 12px; }
.content-cell { display: flex; align-items: center; gap: 6px; }
.excerpt {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 100%;
}
.pin-tag { color: var(--accent-text); display: inline-flex; flex-shrink: 0; }
.img-tag {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 0 6px;
  border-radius: 999px;
  background: var(--bg-soft);
  color: var(--text-3);
  font-size: 11px;
  flex-shrink: 0;
}
.sub-line {
  display: flex;
  gap: 10px;
  margin-top: 2px;
  font-size: 12px;
  color: var(--text-3);
  /* 心情/地点是自由文本（上限 40/80 字）：不带空格的长串会顶出单元格，
     与上面的摘要行一样做单行截断，而不是让它溢出/换行把行高撑乱 */
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.pager { display: flex; justify-content: flex-end; padding: 12px 10px 2px; }
</style>
