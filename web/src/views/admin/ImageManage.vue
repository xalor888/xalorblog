<template>
  <div class="image-manage">
    <div class="page-head">
      <div>
        <h2>图片管理</h2>
        <p class="sub">共 {{ files.length }} 个上传文件<span v-if="searchKey"> · 筛选后 {{ filteredFiles.length }} 个</span> · 被引用的图片禁止直接删除</p>
      </div>
      <div class="head-actions">
        <el-input
          v-model="searchKey"
          placeholder="搜索文件名..."
          size="small"
          clearable
          class="search-input"
        />
        <el-button type="primary" :loading="uploading" @click="$refs.uploadInput?.click()">
          <XIcon name="Upload" :size="14" /> 上传图片
        </el-button>
        <input ref="uploadInput" type="file" accept="image/*" class="hidden-file" @change="uploadOne" />
        <el-button type="danger" plain :loading="cleaning" @click="cleanupOrphans">
          <XIcon name="RefreshCw" :size="14" /> 清理未引用文件
        </el-button>
      </div>
    </div>

    <StateBanner v-if="loadFailed" message="图片列表加载失败，可能是网络波动或服务暂时不可用" :loading="loading" @retry="load" />
    <TableSkeleton v-if="loading && !files.length" :rows="6" />

    <el-empty v-else-if="!loadFailed && !files.length" description="暂未上传图片" />
    <el-empty v-else-if="!loadFailed && !filteredFiles.length" description="没有匹配的图片" />

    <div v-else-if="!loadFailed" class="image-grid">
      <div v-for="f in visibleFiles" :key="f.name" class="image-cell">
        <div class="thumb">
          <!-- img 不能直接键盘化（它没有可激活语义），用 button 包裹：
               按钮给出「可点」语义与焦点，img 的 alt 继续给读屏念文件名。 -->
          <button type="button" class="thumb-btn" :aria-label="'预览：' + f.name" @click="preview(f.name)">
            <img :src="`/uploads/${f.name}`" :alt="f.name" width="96" height="96" loading="lazy" decoding="async" />
          </button>
          <span v-if="f.used" class="used-badge">引用中</span>
          <span v-else class="free-badge">未引用</span>
        </div>
        <div class="cell-info">
          <p class="fname" :title="f.name">{{ f.name }}</p>
          <p class="fmeta">{{ formatSize(f.size) }} · {{ formatTime(f.mtime) }}</p>
        </div>
        <div class="cell-actions">
          <el-button size="small" plain title="复制图片 Markdown" aria-label="复制图片 Markdown" @click="copyUrl(f.name)">
            <XIcon name="Copy" :size="13" />
          </el-button>
          <el-button
            class="del-btn"
            size="small"
            type="danger"
            plain
            :disabled="f.used"
            :title="f.used ? '图片正在被引用，无法删除' : '删除图片'"
            :aria-label="f.used ? '图片正在被引用，无法删除' : '删除图片'"
            @click="remove(f.name)"
          >
            <XIcon name="Trash2" :size="13" />
          </el-button>
        </div>
      </div>
    </div>

    <!-- 本地分页：500 条上限下避免一次性渲染全部 DOM -->
    <div v-if="filteredFiles.length > PAGE_SIZE" class="img-pagination">
      <el-pagination
        v-model:current-page="imgPage"
        :page-size="PAGE_SIZE"
        :total="filteredFiles.length"
        layout="prev, pager, next"
        background
        small
      />
    </div>

    <!-- 预览灯箱 -->
    <el-dialog
      ref="previewRef"
      v-model="previewOpen"
      :title="previewName"
      width="min(92vw, 720px)"
      append-to-body
      @opened="onPreviewOpened"
      @closed="onPreviewClosed"
    >
      <img :src="`/uploads/${previewName}`" class="preview-img" :alt="previewName" width="720" height="480" loading="lazy" decoding="async" />
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted } from 'vue';
import { useFocusTrap } from '@/composables/useFocusTrap';
import { ElMessage, ElMessageBox } from 'element-plus';
import XIcon from '@/components/ui/XIcon.vue';
import StateBanner from '@/components/admin/StateBanner.vue';
import TableSkeleton from '@/components/admin/TableSkeleton.vue';
import { imagesApi, uploadApi } from '@/api';
import { formatDateTime } from '@/utils/format';
import { copyText } from '@/utils/clipboard';

const files = ref([]);
const searchKey = ref('');
const loading = ref(false);
const loadFailed = ref(false);
const cleaning = ref(false);
const uploading = ref(false);
const previewOpen = ref(false);
const previewName = ref('');

// 本地搜索过滤
const filteredFiles = computed(() => {
  const kw = searchKey.value.trim().toLowerCase();
  if (!kw) return files.value;
  return files.value.filter((f) => f.name.toLowerCase().includes(kw));
});

// 本地分页（每页 60，超出才显示分页器）
const PAGE_SIZE = 60;
const imgPage = ref(1);
// 搜索词变化时回到第 1 页，避免停在第 2 页搜出 5 条结果却显示空白
watch(searchKey, () => {
  imgPage.value = 1;
});
const visibleFiles = computed(() => filteredFiles.value.slice((imgPage.value - 1) * PAGE_SIZE, imgPage.value * PAGE_SIZE));

/** 页面上传：上传成功后刷新列表（服务端随机重命名 + magic bytes/EXIF 校验） */
async function uploadOne(e) {
  const file = e.target.files?.[0];
  e.target.value = ''; // 同文件可重复选择
  if (!file) return;
  uploading.value = true;
  try {
    const res = await uploadApi.upload(file);
    ElMessage.success('上传成功');
    load();
  } catch (err) {
    ElMessage.error(err?.response?.data?.message || '上传失败');
  } finally {
    uploading.value = false;
  }
}

/** 引用信息由后端 collectReferencedUploads 返回（used 标记），本页直接消费 */
/* 焦点陷阱：el-dialog 的 aria-modal="true" 需要真的困住焦点才算数。
   用 @opened/@closed 手动 engage —— watch(v-model) 的 nextTick 赶不上过渡动画。 */
const previewRef = ref(null);
const trap = useFocusTrap(
  computed(() => (previewRef.value && previewRef.value.$el) || null),
  computed(() => false),
  {}
);
function onPreviewOpened() { if (trap.value) trap.value.engage(); }
function onPreviewClosed() { if (trap.value) trap.value.disengage(); }

function load() {
  loading.value = true;
  loadFailed.value = false;
  imgPage.value = 1; // 列表变化后回到第一页
  imagesApi
    .list()
    .then((res) => {
      // 拦截器已解包：res 即数组（res.data 恒为 undefined，会得到空列表）
      // used 保留后端引用标记（强制 false 会让"引用中"徽章与删除禁用全部失效）
      files.value = (Array.isArray(res) ? res : []).map((f) => ({ ...f, used: !!f.used }));
    })
    .catch(() => {
      loadFailed.value = true;
    })
    .finally(() => (loading.value = false));
}

function preview(name) {
  previewName.value = name;
  previewOpen.value = true;
}

/** 复制图片 Markdown（![]() 可直接粘贴进编辑器） */
async function copyUrl(name) {
  const markdown = `![图片](/uploads/${name})`;
  const copied = await copyText(markdown);
  if (copied) ElMessage.success('图片 Markdown 已复制');
  else ElMessage.error('复制失败');
}

function remove(name) {
  ElMessageBox.confirm(`确定删除 ${name} 吗？此操作不可恢复。`, '删除图片', {
    type: 'warning',
    confirmButtonText: '删除',
    cancelButtonText: '取消',
  })
    .then(() => imagesApi.remove(name))
    .then(() => {
      ElMessage.success('已删除');
      load();
    })
    .catch((e) => {
      if (e !== 'cancel' && e !== 'close') ElMessage.error(e?.message || '删除失败');
    });
}

function cleanupOrphans() {
  ElMessageBox.confirm('将删除未被任何文章/设置引用的图片（保留 24 小时内新上传的），继续？', '清理未引用文件', {
    type: 'warning',
    confirmButtonText: '清理',
    cancelButtonText: '取消',
  })
    .then(() => {
      cleaning.value = true;
      return imagesApi.cleanupOrphans();
    })
    .then((res) => {
      ElMessage.success(res?.message || '清理完成');
      load();
    })
    .catch((e) => {
      if (e !== 'cancel' && e !== 'close') ElMessage.error(e?.message || '清理失败');
    })
    .finally(() => (cleaning.value = false));
}

function formatSize(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

function formatTime(ms) {
  return formatDateTime(ms);
}

onMounted(load);
</script>

<style scoped>
.page-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  margin-bottom: 20px;
  gap: 12px;
  flex-wrap: wrap;
}

.head-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

/* 固定 180px 在窄屏会把「上传/清理」挤到第二行并参差不齐；
   让搜索框随容器伸缩，宽度只作为上限。 */
.head-actions .search-input {
  width: 180px;
  max-width: 100%;
}

.page-head h2 {
  font-size: 1.3rem;
  font-weight: 800;
  margin-bottom: 4px;
}

.sub {
  color: var(--text-2);
  font-size: 0.85rem;
}

.loading-block {
  min-height: 200px;
}

.image-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
  gap: 14px;
}

.image-cell {
  background: var(--card);
  border: 1px solid var(--border);
  border-radius: 12px;
  overflow: hidden;
  position: relative;
  display: flex;
  flex-direction: column;
  transition: border-color var(--dur) var(--ease), box-shadow var(--dur) var(--ease);
}

.image-cell:hover {
  border-color: var(--accent);
  box-shadow: var(--shadow-1);
}

/* 缩略图外层是 button（为了键盘可达），img 放在里面铺满 */
.thumb-btn {
  appearance: none;
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  padding: 0;
  margin: 0;
  border: 0;
  background: none;
  cursor: zoom-in;
}

.thumb {
  position: relative;
  aspect-ratio: 1 / 1;
  background: var(--bg-soft);
  cursor: zoom-in;
}

.thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.used-badge,
.free-badge {
  position: absolute;
  top: 8px;
  left: 8px;
  font-size: 0.68rem;
  font-weight: 700;
  padding: 2px 8px;
  border-radius: 999px;
  color: var(--white);
}

.used-badge {
  background: rgba(64, 158, 255, 0.85);
}

.free-badge {
  background: rgba(103, 194, 58, 0.85);
}

.cell-info {
  padding: 8px 10px 10px;
  flex: 1;
  min-width: 0;
}

.fname {
  font-size: 0.75rem;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  margin-bottom: 3px;
}

.fmeta {
  font-size: 0.7rem;
  color: var(--text-3);
  font-variant-numeric: tabular-nums;
}

/* 操作按钮组（复制链接 + 删除）
   曾经是 absolute + hover 才显示：手机上既没有 hover，按钮又会直接压在
   文件名/大小那一行上。改为参与布局的底部操作行，始终可见、可点。 */
.cell-actions {
  display: flex;
  justify-content: flex-end;
  gap: 6px;
  padding: 0 8px 8px;
}

.cell-actions :deep(.el-button) {
  margin-left: 0;
  min-width: 36px;
  min-height: 36px;
}

.preview-img {
  width: 100%;
  border-radius: 8px;
}

/* 窄屏：头部改为纵排、搜索框占满一行，操作按钮不再被挤成参差的两行 */
@media (max-width: 640px) {
  .page-head {
    flex-direction: column;
    align-items: stretch;
    gap: 10px;
  }

  .head-actions {
    gap: 8px;
  }

  .head-actions .search-input {
    width: 100%;
    flex: 1 1 100%;
  }

  .head-actions .el-button {
    flex: 1;
    margin-left: 0;
    min-height: 38px;
  }

  /* 两列：150px 的最小列宽在 360px 屏上只能放一列，缩略图被拉成巨图 */
  .image-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
  }

  .cell-actions {
    padding: 0 6px 6px;
  }

  .cell-actions :deep(.el-button) {
    flex: 1;
    min-width: 0;
    min-height: 38px;
  }
}

.hidden-file {
  display: none;
}

/* 本地分页 */
.img-pagination {
  display: flex;
  justify-content: center;
  margin-top: 22px;
}

</style>
