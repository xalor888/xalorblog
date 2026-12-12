<template>
  <div class="article-edit" :class="{ 'focus-mode': focusMode }">
    <!-- 顶栏：吸顶玻璃条 -->
    <header class="ed-topbar">
      <div class="ed-topbar-left">
        <button class="ed-icon-btn" title="返回文章列表" @click="goBack">
          <XIcon name="ArrowLeft" :size="16" />
        </button>
        <span class="ed-mode-tag">{{ editingId ? '编辑文章' : '写文章' }}</span>
      </div>
      <div class="ed-topbar-right">
        <span v-if="autosavedAt" class="ed-autosave">
          <XIcon name="Check" :size="12" /> 已自动保存 {{ autosavedAt }}
        </span>
        <span v-else-if="localAutosaveFailed" class="ed-autosave ed-autosave-server warn" role="status">
          <XIcon name="CloudOff" :size="12" /> 本机草稿未保存
        </span>
        <!-- 服务端草稿状态与本地分开显示：两者都成功才说「已保存」，
             只写进本地时明确写「仅本机」——否则换设备打开才发现没同步。 -->
        <span v-if="serverDraftState" class="ed-autosave ed-autosave-server" :class="serverDraftState.tone">
          <XIcon :name="serverDraftState.icon" :size="12" /> {{ serverDraftState.text }}
        </span>
        <button
          class="ed-icon-btn ed-focus-btn"
          :title="focusMode ? '退出专注模式（Esc）' : '专注模式：隐藏侧栏与工具栏'"
          :aria-pressed="focusMode"
          aria-label="切换专注模式"
          @click="toggleFocusMode"
        >
          <XIcon :name="focusMode ? 'Minimize2' : 'Maximize2'" :size="16" />
        </button>
        <el-button :loading="savingDraft" @click="saveDraft">
          {{ articleStatus === 'published' ? '转为草稿' : '保存草稿' }}
        </el-button>
        <el-button type="primary" :loading="publishing" @click="publish">
          {{ articleStatus === 'published' ? '更新' : '发布' }}
        </el-button>
      </div>
    </header>

    <div class="ed-body">
      <!-- 左栏：标题 + 正文。这里是**后台 Layout 的 main 里面**，
           再写一个 <main> 会产生嵌套地标（无效，且读屏「跳到主内容」会落在编辑器而不是整页）。 -->
      <section class="ed-main" aria-label="编辑区">
        <input
          v-model="form.title"
          class="ed-title"
          type="text"
          maxlength="200"
          placeholder="输入文章标题…"
        />
        <div class="ed-slug">
          <span class="ed-slug-prefix">/#/article/</span>
          <input
            v-model="form.slug"
            class="ed-slug-input"
            type="text"
            maxlength="220"
            placeholder="留空自动生成（清空后保存 = 按标题重新生成）"
          />
        </div>

        <section
          class="ed-editor"
          :class="{ 'drag-over': dragOver }"
          @dragenter.prevent="onDragEnter"
          @dragover.prevent="onDragOver"
          @dragleave.prevent="onDragLeave"
          @drop.prevent="onDrop"
        >
          <div class="ed-toolbar">
            <button class="ed-tab" :class="{ active: mode === 'write' }" @click="mode = 'write'">编辑</button>
            <button class="ed-tab" :class="{ active: mode === 'preview' }" @click="mode = 'preview'">预览</button>
            <span class="ed-toolbar-gap"></span>
            <div class="md-toolbar">
              <button
                v-for="t in mdTools"
                :key="t.label"
                class="md-tool"
                :title="t.label"
                @click="insertMd(t)"
              >
                <XIcon :name="t.icon" :size="15" />
              </button>
              <span class="md-sep"></span>
              <button class="md-tool" title="上传图片并插入" :disabled="uploading" @click="$refs.imgInput?.click()">
                <XIcon name="Upload" :size="15" />
              </button>
              <input ref="imgInput" type="file" accept="image/*" class="hidden-file" @change="uploadAndInsert" />
            </div>
            <span class="ed-stats num">{{ wordCount }} 字 · 约 {{ readingMinutes }} 分钟</span>
          </div>

          <div v-show="mode === 'write'" class="ed-editor-body">
            <el-input
              v-model="form.content"
              type="textarea"
              :rows="22"
              resize="none"
              class="md-editor"
              placeholder="支持 Markdown，Ctrl+V 粘贴截图，或把图片拖进来"
              @paste="onEditorPaste"
            />
            <!-- 拖拽遮罩：只在拖入时出现，避免常驻提示占地方 -->
            <div v-if="dragOver" class="ed-drop-hint" aria-hidden="true">
              <XIcon name="Upload" :size="22" />
              <span>松开即可上传并插入</span>
            </div>
          </div>

          <div v-show="mode === 'preview'" class="ed-preview">
            <div v-if="form.content" class="markdown-body" v-html="previewHtml"></div>
            <div v-else class="preview-empty">暂无内容</div>
          </div>
        </section>
      </section>

      <!-- 右栏：设置面板 -->
      <aside class="ed-side">
        <section class="ed-panel">
          <h4 class="ed-panel-title">发布</h4>
          <div class="ed-field">
            <label class="ed-label">发布时间</label>
            <!-- 不再按「已发布」条件渲染：后端一直支持给草稿排期（admin.js 的 published_at 分支），
                 而原来草稿看不到这个输入，想定时发布只能先点发布再改时间 —— 一次误发布就提前公开了。 -->
            <el-date-picker
              v-model="form.published_at"
              type="datetime"
              value-format="YYYY-MM-DD HH:mm:ss"
              placeholder="留空/清空 = 未排期（发布时取当前时间）"
              style="width: 100%"
            />
          </div>
        </section>

        <section class="ed-panel">
          <h4 class="ed-panel-title">归类</h4>
          <div class="ed-field">
            <label class="ed-label">分类</label>
            <el-select v-model="form.category_id" placeholder="选择分类" clearable style="width: 100%">
              <el-option v-for="c in categories" :key="c.id" :label="c.name" :value="c.id" />
            </el-select>
          </div>
          <div class="ed-field">
            <label class="ed-label">标签</label>
            <el-select
              v-model="form.tags"
              multiple
              filterable
              allow-create
              default-first-option
              placeholder="输入后回车创建"
              style="width: 100%"
            >
              <el-option v-for="t in allTags" :key="t.id" :label="t.name" :value="t.name" />
            </el-select>
          </div>
        </section>

        <section class="ed-panel">
          <h4 class="ed-panel-title">封面</h4>
          <div class="cover-field">
            <el-input v-model="form.cover" placeholder="输入图片 URL，或使用右侧上传" />
            <el-upload :show-file-list="false" :http-request="doUpload" accept="image/*">
              <el-button :loading="uploading">
                <template #icon><XIcon name="Upload" :size="15" /></template>
                上传
              </el-button>
            </el-upload>
            <div v-if="form.cover" class="cover-preview">
              <img :src="form.cover" alt="封面预览" width="800" height="450" loading="lazy" decoding="async" @error="coverBroken = true" @load="coverBroken = false" />
              <span v-if="coverBroken" class="cover-broken">图片无法加载</span>
              <button class="cover-remove" title="移除封面" @click="removeCover">
                <XIcon name="X" :size="13" />
              </button>
            </div>
          </div>
        </section>

        <section class="ed-panel">
          <h4 class="ed-panel-title">摘要</h4>
          <div class="summary-field">
            <el-input
              v-model="form.summary"
              type="textarea"
              :rows="3"
              maxlength="500"
              show-word-limit
              placeholder="留空则自动截取正文前 150 字"
            />
            <el-button
              size="small"
              plain
              class="auto-summary-btn"
              :disabled="!form.content"
              title="从正文提取前 150 字"
              @click="autoSummary"
            >
              自动生成
            </el-button>
          </div>
        </section>

        <section class="ed-panel">
          <h4 class="ed-panel-title">选项</h4>
          <div class="ed-switches">
            <el-switch v-model="form.is_top" active-text="置顶" />
            <el-switch v-model="form.allow_comment" active-text="允许评论" />
            <el-switch v-model="form.allow_copy" active-text="允许复制" />
          </div>
        </section>
      </aside>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onUnmounted, watch, nextTick } from 'vue';
import { useRoute, useRouter, onBeforeRouteLeave } from 'vue-router';
import { ElMessage, ElMessageBox } from 'element-plus';
import XIcon from '@/components/ui/XIcon.vue';
import { articleApi, categoryApi, tagApi, uploadApi, draftApi } from '@/api';
import { renderMarkdown } from '@/utils/markdown';
import { ensureMarkdownStyles } from '@/styles/markdown';

// 正文样式按需注入（D6）：这些页面渲染 Markdown，入口不再静态加载 markdown.css
ensureMarkdownStyles();
import { countWords, readingMinutes as readingMinutesOf } from '@/utils/wordStats';
import { adminHref } from '@/utils/adminPath';
import { draftIsNewer } from '@/utils/draftFreshness';
import { setAiContext, setAiApplier, setAiSelection, pushAiUndo, resetAiBridge, aiSelection as aiSelectionRef } from '@/utils/aiBridge';
import {
  migrateLegacyPrefix,
  readSessionValue,
  removeStoredValue,
  writeSessionValue,
} from '@/utils/secureStorage';

const route = useRoute();
const router = useRouter();

const editingId = computed(() => route.params.id || null);


function goBack() {
  router.push(adminHref('articles'));
}

/** Markdown 快捷插入工具 */
const mdTools = [
  { label: '加粗', icon: 'Bold', open: '**', close: '**', placeholder: '加粗文字' },
  { label: '斜体', icon: 'Italic', open: '*', close: '*', placeholder: '斜体文字' },
  { label: '行内代码', icon: 'Code', open: '`', close: '`', placeholder: 'code' },
  { label: '标题', icon: 'Heading2', open: '\n## ', close: '', placeholder: '二级标题' },
  { label: '引用', icon: 'Quote', open: '\n> ', close: '', placeholder: '引用内容' },
  { label: '无序列表', icon: 'List', open: '\n- ', close: '', placeholder: '列表项' },
  { label: '有序列表', icon: 'ListOrdered', open: '\n1. ', close: '', placeholder: '有序列表项' },
  { label: '任务列表', icon: 'ListChecks', open: '\n- [ ] ', close: '', placeholder: '待办事项' },
  { label: '链接', icon: 'Link2', open: '[', close: '](https://)', placeholder: '链接文字' },
  { label: '图片', icon: 'Image', open: '![', close: '](https://)', placeholder: '图片描述' },
  { label: '分割线', icon: 'Minus', open: '\n\n---\n\n', close: '', placeholder: '' },
];

/** 在光标处插入 Markdown 片段（无选区时带占位文本并选中） */
function insertMd(tool) {
  const textarea = document.querySelector('.md-editor textarea');
  if (!textarea) return;
  const start = textarea.selectionStart ?? form.value.content.length;
  const end = textarea.selectionEnd ?? start;
  const selected = form.value.content.slice(start, end) || tool.placeholder || '';
  const before = form.value.content.slice(0, start);
  const after = form.value.content.slice(end);
  form.value.content = before + tool.open + selected + tool.close + after;
  // 光标回落到插入内容中间（选中占位文字）
  requestAnimationFrame(() => {
    textarea.focus();
    const s = start + tool.open.length;
    textarea.setSelectionRange(s, s + selected.length);
  });
}

/** 上传图片并插入 Markdown 图片语法 */
async function uploadAndInsert(e) {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  uploading.value = true;
  try {
    const res = await uploadApi.upload(file);
    const textarea = document.querySelector('.md-editor textarea');
    const pos = textarea?.selectionStart ?? form.value.content.length;
    form.value.content =
      form.value.content.slice(0, pos) + `\n![图片](${res.url})\n` + form.value.content.slice(pos);
    ElMessage.success('图片已上传并插入');
  } catch (err) {
    /* 拦截器已提示 */
  } finally {
    uploading.value = false;
  }
}

/** 粘贴图片直接上传插入（截图工作流：Ctrl+V 即传即插） */
async function onEditorPaste(e) {
  const files = e.clipboardData?.files;
  if (!files || !files.length) return;
  const img = [...files].find((f) => f.type.startsWith('image/'));
  if (!img) return;
  e.preventDefault();
  if (uploading.value) {
    ElMessage.warning('已有图片在上传，请稍候');
    return;
  }
  uploading.value = true;
  try {
    const res = await uploadApi.upload(img);
    const textarea = document.querySelector('.md-editor textarea');
    const pos = textarea?.selectionStart ?? form.value.content.length;
    form.value.content =
      form.value.content.slice(0, pos) + `\n![图片](${res.url})\n` + form.value.content.slice(pos);
    ElMessage.success('截图已上传并插入');
  } catch (err) {
    /* 拦截器已提示 */
  } finally {
    uploading.value = false;
  }
}

/* ---------- 拖拽图片上传（D4） ----------
 * 粘贴与点选已经支持，唯独拖拽没有 —— 而从文件管理器拖图进来是写作者最顺手的动作。
 * 三个事件必须分开写：dragenter/dragleave 在子元素间移动时会成对乱触发，
 * 用计数器而不是布尔值，否则鼠标划过一行字就会把遮罩闪没。
 */
const dragOver = ref(false);
let dragDepth = 0;

function hasImageFile(e) {
  const items = e.dataTransfer?.items;
  if (items && items.length) {
    return [...items].some((it) => it.kind === 'file' && String(it.type || '').startsWith('image/'));
  }
  return [...(e.dataTransfer?.files || [])].some((f) => String(f.type || '').startsWith('image/'));
}

function onDragEnter(e) {
  if (!hasImageFile(e)) return;
  dragDepth += 1;
  dragOver.value = true;
}

function onDragOver(e) {
  // 必须显式设置 dropEffect，否则部分浏览器（Safari）不允许 drop
  if (hasImageFile(e) && e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
}

function onDragLeave(e) {
  if (!hasImageFile(e)) return;
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) dragOver.value = false;
}

async function onDrop(e) {
  dragDepth = 0;
  dragOver.value = false;
  const files = [...(e.dataTransfer?.files || [])];
  const img = files.find((f) => String(f.type || '').startsWith('image/'));
  if (!img) return;
  if (uploading.value) {
    ElMessage.warning('已有图片在上传，请稍候');
    return;
  }
  uploading.value = true;
  try {
    const res = await uploadApi.upload(img);
    const textarea = document.querySelector('.md-editor textarea');
    const pos = textarea?.selectionStart ?? form.value.content.length;
    form.value.content =
      form.value.content.slice(0, pos) + `\n![${img.name.replace(/\.[^.]+$/, '') || '图片'}](${res.url})\n` + form.value.content.slice(pos);
    ElMessage.success('图片已上传并插入');
  } catch (err) {
    /* 拦截器已提示 */
  } finally {
    uploading.value = false;
  }
}

/* ---------- 专注模式（D4） ----------
 * 只做一件事：把「不属于写作」的东西从视野里拿掉（侧栏、设置面板、工具栏）。
 * 不用全屏 API：全屏会切走浏览器 UI，Esc 的行为也随之改变，反而打断写作。
 * 状态存 localStorage：下次进编辑器仍是你上次选的样子（写作者通常连续写几篇）。
 */
const FOCUS_KEY = 'xalor_editor_focus';
const focusMode = ref(readFlag(FOCUS_KEY));

function readFlag(key) {
  try {
    return localStorage.getItem(key) === '1';
  } catch (e) {
    return false;
  }
}

function toggleFocusMode() {
  focusMode.value = !focusMode.value;
  try {
    localStorage.setItem(FOCUS_KEY, focusMode.value ? '1' : '0');
  } catch (e) { /* 隐私模式下忽略 */ }
}

const mode = ref('write');
const categories = ref([]);
const allTags = ref([]); // 已有标签（下拉选择数据源）
const uploading = ref(false);
const savingDraft = ref(false);
const publishing = ref(false);
// 当前编辑文章的**库里** slug。用来判断用户有没有动过地址栏：
// 没动 → 请求体里不出现 slug（后端保持原值）；清空 → 发 ''（后端按标题重生成）。
// 保存成功后要用后端回传的新 slug 同步它，否则下一次保存会误判成「用户又清空了一次」。
const originalSlug = ref('');
// 当前编辑文章的服务端状态（用于发布二次确认：已发布文章直接保存不打扰）
const articleStatus = ref('');
const dirty = ref(false);
const coverBroken = ref(false);

const form = ref({
  title: '',
  slug: '',
  category_id: null,
  tags: [],
  cover: '',
  summary: '',
  content: '',
  is_top: false,
  allow_comment: true,
  allow_copy: true,
  status: 'draft',
  published_at: '',
});

/**
 * 浏览器标签页标题。
 *
 * ⚠ 这个 watch **必须写在 `form` 声明之后**，原因有两层：
 * 1. `watchEffect` 会立即同步跑一次 → form 还在 TDZ 里；
 * 2. **把 watchEffect 换成 watch 并不够** —— `watch` 的**第一个参数（getter）
 *    同样会立即求值**来收集依赖，所以 `() => form.value.title` 在声明处就抛
 *    `Cannot access 'form' before initialization`。
 * 实测这两种写法都会让整页底部显示「页面遇到了一点问题，请刷新重试」，
 * 而编辑器已经渲染出来 —— 页面处于「看起来能用、其实半死」的状态。
 * 放到 form 之后，问题一起消失。
 */
watch(
  () => form.value.title,
  () => {
    const mode = editingId.value ? '编辑文章' : '写文章';
    const title = form.value.title ? `${form.value.title} · ${mode}` : mode;
    document.title = `${title} · 管理后台`;
  }
);

// ---------- 本地自动保存（防误关丢稿） ----------
const DRAFT_KEY = () => `xalor_draft_${editingId.value || 'new'}`;
migrateLegacyPrefix('xalor_draft_');
let autosaveTimer = null;
// 服务端草稿的防抖定时器与版本号分开维护：
//   - 本地写入是同步的，2 秒足够；
//   - 服务端要走网络，5 秒一次，避免每个字符都打一个 PUT。
// rev 必须单调递增：它是服务端乐观并发的唯一判据（乱序到达时旧稿不能覆盖新稿）。
let serverDraftTimer = null;
let serverDraftRev = 0;
let serverDraftInFlight = false;
let serverDraftPending = false;
// 最近一次自动保存时间（编辑头部显示，确认草稿已落盘）
const autosavedAt = ref('');
// 本机 sessionStorage 写入失败标志（配额满/隐私模式禁用时不能继续显示「已自动保存」）
const localAutosaveFailed = ref(false);
// 服务端草稿状态：idle 不显示，saving/saved/local-only/error 四种
const serverDraftState = ref(null);
// 程序赋值（加载/恢复草稿）期间抑制自动保存，避免未编辑也标记为已修改
let suppressWatch = false;

function scheduleAutosave() {
  if (suppressWatch) return;
  dirty.value = true;
  clearTimeout(autosaveTimer);
  autosaveTimer = setTimeout(() => {
    const ok = writeSessionValue(DRAFT_KEY(), JSON.stringify(form.value));
    if (ok) {
      localAutosaveFailed.value = false;
      autosavedAt.value = new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
    } else {
      autosavedAt.value = '';
      localAutosaveFailed.value = true;
    }
    scheduleServerDraft();
  }, 2000);
}

/**
 * 服务端草稿：5 秒防抖 + 单飞。
 *
 * 「单飞」是必须的：保存请求还没回来时又到了下一次防抖，如果直接并发两个 PUT，
 * 服务端按 rev 会拒掉旧的那个，但**网络层不知道谁先到** —— 两个请求的 rev 可能
 * 在客户端被同时递增成不同值，最后到达的未必是内容最新的那次。
 * 所以这里只允许一个在途请求；期间的新改动打 `pending` 标记，回来后立刻补一次。
 */
function scheduleServerDraft() {
  clearTimeout(serverDraftTimer);
  serverDraftTimer = setTimeout(flushServerDraft, 5000);
}

async function flushServerDraft() {
  if (serverDraftInFlight) {
    serverDraftPending = true;
    return;
  }
  if (suppressWatch) return;
  serverDraftInFlight = true;
  serverDraftPending = false;
  serverDraftRev += 1;
  const rev = serverDraftRev;
  serverDraftState.value = { tone: 'saving', icon: 'CloudUpload', text: '同步中…' };
  try {
    const res = await draftApi.save(editingId.value || 0, {
      ...form.value,
      rev,
    });
    if (res && res.applied === false) {
      // 服务端已有更新版本（例如另一个标签页在写同一篇）：
      // 把自己的 rev 抬到服务端之上，下一次改动才能生效，并明确告知用户。
      serverDraftRev = Math.max(serverDraftRev, Number(res.rev) || 0);
      serverDraftState.value = { tone: 'warn', icon: 'CloudOff', text: '另一处有更新' };
    } else {
      serverDraftState.value = { tone: 'ok', icon: 'CloudUpload', text: '已同步到服务器' };
    }
  } catch (e) {
    // 网络失败不能让「已自动保存」这句话继续成立：本地确实写了，但换设备就没了。
    serverDraftState.value = { tone: 'warn', icon: 'CloudOff', text: '仅保存在本机' };
  } finally {
    serverDraftInFlight = false;
    if (serverDraftPending) {
      serverDraftPending = false;
      scheduleServerDraft();
    }
  }
}

/** 程序性替换表单值（不触发「已修改」标记） */
async function assignForm(next) {
  suppressWatch = true;
  form.value = { ...form.value, ...next };
  await nextTick();
  suppressWatch = false;
}

function clearDraft() {
  dirty.value = false;
  clearTimeout(autosaveTimer);
  clearTimeout(serverDraftTimer);
  removeStoredValue(DRAFT_KEY());
  // 正式保存成功后服务端草稿就没用了：不清的话下次打开会提示恢复一份过期内容。
  draftApi.remove(editingId.value || 0).catch(() => {});
}

/** 只清本地副本：打开已有文章时用这个 —— 此时服务端草稿可能正是要恢复的那份。 */
function clearLocalDraft() {
  dirty.value = false;
  clearTimeout(autosaveTimer);
  removeStoredValue(DRAFT_KEY());
}

/**
 * 恢复草稿：**先服务端、后本地**。
 *
 * 顺序不能反：服务端草稿是「换设备/清缓存后唯一还在的那份」，而 sessionStorage
 * 只活在这个标签页里。如果先弹本地，用户点了「丢弃」就把它一起删了 ——
 * 于是服务端那份明明更新，却再也没机会被看到。
 *
 * `articleUpdatedAt` 是文章本体的更新时间：草稿比它还旧就没有恢复价值，
 * 静默清掉（不打扰，也不留一份会反复弹窗的僵尸草稿）。
 */
async function restoreDraft(articleUpdatedAt = '') {
  let server = null;
  try {
    const res = await draftApi.get(editingId.value || 0);
    server = res && res.draft ? res.draft : null;
  } catch (e) {
    // 服务端取不到（离线/接口失败）不阻塞编辑器，继续尝试本地
    server = null;
  }
  if (server) {
    if (!draftIsNewer(server.updated_at, articleUpdatedAt)) {
      draftApi.remove(editingId.value || 0).catch(() => {});
    } else {
      serverDraftRev = Number(server.rev) || 0;
      const at = server.updated_at ? String(server.updated_at).replace('T', ' ').slice(0, 16) : '';
      try {
        await ElMessageBox.confirm(
          `服务器上有一份${at ? ` ${at} ` : ''}的自动草稿，是否恢复？`,
          '恢复草稿',
          { confirmButtonText: '恢复', cancelButtonText: '丢弃', type: 'info' }
        );
        await assignForm(server);
        dirty.value = true;
        ElMessage.success('已恢复服务器草稿');
        return;
      } catch (e) {
        draftApi.remove(editingId.value || 0).catch(() => {});
      }
    }
  }
  try {
    const raw = readSessionValue(DRAFT_KEY());
    if (!raw) return;
    const saved = JSON.parse(raw);
    // 新文章或有内容的草稿才提示恢复
    if (!saved || !saved.content) return;
    ElMessageBox.confirm('检测到未保存的草稿，是否恢复？', '本地草稿', {
      confirmButtonText: '恢复',
      cancelButtonText: '丢弃',
      type: 'info',
    })
      .then(async () => {
        await assignForm(saved);
        dirty.value = true;
        ElMessage.success('草稿已恢复');
      })
      .catch(() => clearDraft());
  } catch (e) { /* 忽略 */ }
}

function onBeforeUnload(e) {
  if (!dirty.value) return;
  e.preventDefault();
  e.returnValue = '';
}

onBeforeRouteLeave(async () => {
  if (!dirty.value) return true;
  try {
    await ElMessageBox.confirm('当前文章有尚未保存的修改，离开将丢失本次更改，是否确定离开？', '未保存提示', {
      confirmButtonText: '确定离开',
      cancelButtonText: '继续编辑',
      type: 'warning',
    });
    return true;
  } catch (e) {
    return false;
  }
});

const previewHtml = computed(() => renderMarkdown(form.value.content));

/** 自动生成摘要：剥离 Markdown 语法后截取前 150 字（已填则不覆盖） */
function autoSummary() {
  const md = form.value.content || '';
  // 原来这里 `if (!md.trim()) return;` —— **静默返回**。
  // 用户点了「自动生成摘要」，正文还空着时界面毫无反应：
  // 既不知道是按钮没生效，也不知道要先写正文。
  if (!md.trim()) return ElMessage.warning('正文还是空的，先写点内容再生成摘要');
  const plain = md
    .replace(/```[\s\S]*?```/g, ' ') // 代码块
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ') // 图片
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1') // 链接
    .replace(/[#>*_`~\-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!plain) {
    ElMessage.warning('正文中没有可提取的文本');
    return;
  }
  const summary = plain.slice(0, 150);
  if (form.value.summary && form.value.summary.trim()) {
    form.value.summary = summary;
    ElMessage.success('已用正文内容更新摘要');
  } else {
    form.value.summary = summary;
    ElMessage.success('摘要已生成');
  }
}

// 实时字数统计（中英文混合）。
// 与详情页、站点阅读统计共用同一口径：默认走 stripMarkdown（剔除 Markdown 语法噪音与代码块）。
// 这里曾经传 raw:true（把代码块也算进字数），于是同一篇文章编辑器报 10 分钟、详情页报 9 分钟 ——
// 两个数字同时出现在用户眼前，不一致就是 bug。代码块按「查阅式内容」不计入散文阅读量。
const wordCount = computed(() => countWords(form.value.content || '').total);

// 单篇阅读时长：同样不带 raw，且 minOne 避免「0 分钟」这种没有意义的展示。
const readingMinutes = computed(() => readingMinutesOf(form.value.content || '', { minOne: true }));

async function doUpload({ file }) {
  uploading.value = true;
  try {
    const res = await uploadApi.upload(file);
    form.value.cover = res.url;
    ElMessage.success('封面上传成功');
  } catch (e) {
    /* 拦截器已提示 */
  } finally {
    uploading.value = false;
  }
}

/** 移除封面（预览图右上角 ×；保存后生效） */
function removeCover() {
  form.value.cover = '';
  coverBroken.value = false;
}

/* ---------- 「清空」语义（与后端 admin.js 的 resolveArticlePatch 契约严格对齐）----------
 *
 * 后端的判定方式是「字段**出现**才处理」，而 JSON.stringify 会把 undefined 的键**整条丢掉** ——
 * 这就是原来两个 bug 的共同根因：
 *   - `published_at: form.published_at || undefined` → 清空日期 ⇒ 键消失 ⇒ 后端「保持原值」⇒ 旧时间纹丝不动；
 *   - `slug: form.slug || undefined` → 清空地址 ⇒ 键消失 ⇒ 后端「保持原值」⇒ 占位文案「留空自动生成」形同虚设。
 * 所以这里必须用「显式哨兵值」表达清空，而不是放任它变成 undefined。
 */

/** slug 提交值：
 *  没动过 → undefined（不出现 = 保持原值）
 *  清空   → ''（后端按标题重新生成并保证唯一）
 *  有内容 → 原样发送（后端 slugify 归一化 + 去重） */
function slugFieldForSubmit() {
  const current = String(form.value.slug || '').trim();
  const original = String(originalSlug.value || '').trim();
  if (current !== original) return current;
  // 库里 slug 本来就是空（异常行 / 早期导入）：顺手让后端补一个，下一次就有了
  if (!current && editingId.value) return '';
  return undefined;
}

/** 发布时间提交值：
 *  有值   → 原字符串
 *  清空   → **null**（后端置 NULL = 未排期；不能是 undefined，否则同样被 JSON 丢掉）
 *  null / '' / undefined 都是「日期框被清空」的表现形式，统一送 null。 */
function publishedAtFieldForSubmit() {
  const v = form.value.published_at;
  if (!v) return null;
  return String(v);
}

/** 保存成功后，把后端回传的**结果值**回灌到表单与状态。
 *
 *  为什么必须回灌：slug 被清空时是由后端按标题重新生成的，前端不知道新值 ——
 *  不回灌就会出现「输入框空着、真实地址却是 hello-world-1」，用户下一次保存
 *  又会在当前（空）值上再触发一次重生成，地址一路漂移。
 *  同时，已发布文章的地址一变，所有已有外链/收藏/分享卡片立刻失效，必须当场提醒。 */
function applySavedResult(saved, { wasPublished, prevSlug, prevPublishedAt }) {
  if (!saved || typeof saved !== 'object') return;
  if (typeof saved.slug === 'string' && saved.slug) {
    form.value.slug = saved.slug;
    originalSlug.value = saved.slug;
    if (wasPublished && prevSlug && saved.slug !== prevSlug) {
      ElMessage({
        type: 'warning',
        message: `文章地址已变更：/#/article/${saved.slug}，旧的外链与分享卡片会失效`,
        duration: 6000,
        showClose: true,
      });
    }
  }
  // 用 hasOwnProperty：回传 null（清空）与「根本没回传这个键」是两件不同的事
  if (Object.prototype.hasOwnProperty.call(saved, 'published_at')) {
    form.value.published_at = saved.published_at ? String(saved.published_at) : '';
    // 已发布文章被清掉发布时间 = 前台详情页不再显示日期、列表按建库时间兜底排序。
    // 这是允许的状态（导入备份的文章本来就可能没有 published_at），但必须让人知道。
    if (wasPublished && prevPublishedAt && !saved.published_at) {
      ElMessage({
        type: 'warning',
        message: '已清空发布时间：文章页将不再显示日期，排序会兜底到建库时间',
        duration: 6000,
        showClose: true,
      });
    }
  }
  if (saved.status && saved.status !== articleStatus.value) {
    articleStatus.value = saved.status;
    // form.status 与 articleStatus 必须同步：AI 助手的上下文读的是 form.status
    form.value.status = saved.status;
  }
}

async function save(data) {
  if (!form.value.title.trim()) {
    ElMessage.warning('请填写标题');
    return false;
  }
  if (!form.value.content.trim()) {
    ElMessage.warning('请填写正文');
    return false;
  }
  // 提示用：保存**之前**的已发布状态与地址（保存后 articleStatus/slug 就变了）
  const wasPublished = articleStatus.value === 'published';
  const prevSlug = String(originalSlug.value || '');
  // 同上：保存前是否本来有发布时间（用来区分「这次清掉了」与「本来就是空的」）
  const prevPublishedAt = form.value.published_at ? String(form.value.published_at) : '';
  const payload = {
    ...data,
    title: form.value.title.trim(),
    slug: slugFieldForSubmit(),
    category_id: form.value.category_id || null,
    tags: form.value.tags,
    cover: form.value.cover,
    summary: form.value.summary,
    content: form.value.content,
    is_top: form.value.is_top,
    allow_comment: form.value.allow_comment,
    allow_copy: form.value.allow_copy,
    published_at: publishedAtFieldForSubmit(),
  };
  try {
    if (editingId.value) {
      // articleApi.update 返回的是后端 data 字段（ok(res, {...}) 里的那个对象），
      // 不是 axios 的完整响应 —— 直接取 .slug / .published_at。
      const saved = await articleApi.update(editingId.value, payload);
      applySavedResult(saved, { wasPublished, prevSlug, prevPublishedAt });
    } else {
      await articleApi.create(payload);
    }
    clearDraft();
    const successMsg = data.status === 'published'
      ? (wasPublished ? '文章已更新' : '文章已发布')
      : (wasPublished ? '已转为草稿' : '草稿已保存');
    ElMessage.success(successMsg);
    router.push(adminHref('articles'));
    return true;
  } catch (e) {
    return false;
  }
}

async function saveDraft() {
  // 已发布文章转为草稿会直接从前台下线（读者链接 404），必须二次确认，
  // 防止站长把「保存草稿」当成「保存当前修改」误撤回线上文章。
  if (articleStatus.value === 'published') {
    try {
      await ElMessageBox.confirm(
        '这篇文章当前已发布，转为草稿后将从前台下线并无法访问，确定转为草稿吗？',
        '转为草稿确认',
        {
          type: 'warning',
          confirmButtonText: '转为草稿',
          cancelButtonText: '继续编辑',
        }
      );
    } catch (e) {
      return false;
    }
  }
  savingDraft.value = true;
  try {
    return await save({ status: 'draft' });
  } finally {
    savingDraft.value = false;
  }
}

async function publish({ confirmed = false } = {}) {
  // 新建或草稿状态下发布：二次确认（误点发布会直接对访客可见）
  // confirmed：调用方（AI 面板的发布确认卡片）已经让用户点过一次「发布」，
  // 这里不再重复弹窗；但那条路径本身必须有人工点击，不存在自动发布。
  if (!confirmed && articleStatus.value !== 'published') {
    try {
      await ElMessageBox.confirm('发布后文章将对访客可见，确定发布吗？', '发布确认', {
        type: 'warning',
        confirmButtonText: '发布',
        cancelButtonText: '继续编辑',
      });
    } catch (e) {
      return; // 取消发布
    }
  }
  publishing.value = true;
  try {
    // 必须把 save 的布尔结果透出去：AI 面板据此判断「已发布」还是失败，
    // 原来这里没有 return，失败时也会显示成功。
    return await save({ status: 'published' });
  } finally {
    publishing.value = false;
  }
}

onMounted(async () => {
  // 分类列表失败不阻塞编辑器打开（下拉可空，保存时服务端会校验）
  categoryApi
    .list()
    .then((res) => (categories.value = res || []))
    .catch(() => ElMessage.error('分类列表加载失败'));
  // 已有标签数据源：下拉可筛选选择（allow-create 仍支持输入新标签）
  tagApi.list().then((res) => (allTags.value = res || [])).catch(() => {});

  if (editingId.value) {
    // 加载失败必须显式终止：否则表单保持全空，管理员可能误以为文章内容丢失
    let article;
    try {
      article = await articleApi.adminDetail(editingId.value);
    } catch (e) {
      ElMessage.error('文章加载失败，请刷新重试');
      return;
    }
    if (article.content_decrypt_failed) {
      ElMessage.error('正文安全解密失败，请重新获取通行证或刷新');
      return;
    }
    articleStatus.value = article.status || '';
    // form.status 与 articleStatus 必须同步：前者是 AI 助手上下文里唯一的状态来源
    // （buildContext 读 form.status）。只写 articleStatus 时，编辑一篇**已发布**文章
    // 上报给模型的永远是 'draft'，模型会以为在改草稿而给出「发布前再检查一遍」之类错位建议。
    form.value.status = article.status || 'draft';
    await assignForm({
      title: article.title || '',
      slug: article.slug || '',
      category_id: article.category_id || null,
      tags: article.tags || [],
      cover: article.cover || '',
      summary: article.summary || '',
      content: article.content || '',
      is_top: !!article.is_top,
      allow_comment: article.allow_comment !== false,
      allow_copy: article.allow_copy !== false,
      published_at: article.published_at || '',
    });
    // 记下库里的 slug 作为「原始值」：之后用户没动过地址栏时，保存请求里就不该出现 slug
    // （出现 = 后端会重新 slugify 一遍，白跑一次去重；清空时才需要发 ''）。
    originalSlug.value = article.slug || '';
    clearLocalDraft();
    await restoreDraft(article.updated_at || '');
  } else {
    await restoreDraft('');
  }
  window.addEventListener('beforeunload', onBeforeUnload);
  window.addEventListener('keydown', onEditorKeydown);
  // AI 面板要用「当前选中的文本」做润色：selectionchange 对 textarea 同样触发
  document.addEventListener('selectionchange', syncAiSelection);
});

onUnmounted(() => {
  window.removeEventListener('beforeunload', onBeforeUnload);
  window.removeEventListener('keydown', onEditorKeydown);
  document.removeEventListener('selectionchange', syncAiSelection);
  // 关键：卸载时清掉待触发的自动保存定时器。
  // 否则 2 秒防抖窗口内离开编辑页，旧实例的回调会在卸载后触发，
  // 且 DRAFT_KEY() 延迟求值会读到已指向新文章的 editingId，
  // 把旧文章内容写入新文章的草稿键（下次新建/编辑时弹出错误的恢复草稿提示）
  clearTimeout(autosaveTimer);
  clearTimeout(serverDraftTimer);
  resetAiBridge();
});
/* ---------- AI 写作助手桥接 ----------
   把当前正在编辑的文章交给 AI 面板当上下文，并接收 AI 改好的内容直接写进表单。
   只有「改内容」的动作，没有发布 —— 发布永远由人点。
   所有正文/标题/摘要/标签的改动都先压撤销快照，面板上可一键撤销。 */

/** 把编辑器里的实时选区同步给 AI 面板（「润色选中」就靠它） */
function syncAiSelection() {
  const ta = document.querySelector('.md-editor textarea');
  if (!ta || document.activeElement !== ta) return;
  const start = ta.selectionStart ?? 0;
  const end = ta.selectionEnd ?? 0;
  if (end > start) {
    setAiSelection({ text: String(form.value.content || '').slice(start, end), start, end });
  } else {
    setAiSelection(null);
  }
}

/** applier 内取选区快照（润色/替换选区用） */
function aiSelectionBridge() {
  return aiSelectionRef && aiSelectionRef.value ? { ...aiSelectionRef.value } : null;
}

/** 内容快照：改前压栈，供面板撤销 */
function snap(label, field) {
  const old = form.value[field];
  pushAiUndo(label, () => {
    form.value[field] = old;
  });
}

watch(
  // 用轻量签名做依赖：正文可能上万字，每次输入都做深比较太亏
  () =>
    [
      form.value.title,
      form.value.summary,
      form.value.category_id,
      form.value.cover,
      form.value.slug,
      form.value.status,
      (form.value.tags || []).join(','),
      String(form.value.content || '').length,
    ].join(''),
  () => {
    setAiContext({
      type: 'article', // 面板据此显示写作快捷操作
      title: form.value.title,
      slug: form.value.slug,
      status: form.value.status,
      cover: form.value.cover,
      content: String(form.value.content || '').slice(0, 8000),
      summary: form.value.summary,
      tags: form.value.tags || [],
      category: (categories.value || []).find((c) => c.id === form.value.category_id)?.name || '',
      categories: categories.value || [],
    });
  },
  { immediate: true }
);

setAiApplier(async (name, args) => {
  switch (name) {
    case 'set_title': {
      if (!args.title) return null;
      snap('已改标题', 'title');
      form.value.title = String(args.title).slice(0, 200);
      return '已改标题';
    }
    case 'set_content': {
      if (typeof args.markdown !== 'string' || !args.markdown.trim()) return null;
      snap('已替换正文', 'content');
      form.value.content = args.markdown;
      return '已替换正文';
    }
    case 'append_content': {
      if (typeof args.markdown !== 'string' || !args.markdown.trim()) return null;
      snap('已追加正文', 'content');
      const cur = String(form.value.content || '').replace(/\s+$/, '');
      form.value.content = cur ? `${cur}\n\n${args.markdown}` : args.markdown;
      return '已追加正文';
    }
    case 'replace_selection': {
      if (typeof args.markdown !== 'string') return null;
      const content = String(form.value.content || '');
      const sel = aiSelectionBridge();
      if (!sel) return null; // 没有可用选区（或选区已被改没）
      let start = -1;
      if (content.slice(sel.start, sel.end) === sel.text) start = sel.start;
      else {
        const idx = content.indexOf(sel.text);
        if (idx !== -1) start = idx; // 偏移失效但原文还在：按内容找
      }
      if (start === -1) return null;
      snap('已替换选中文本', 'content');
      const end = start + sel.text.length;
      form.value.content = content.slice(0, start) + args.markdown + content.slice(end);
      return '已替换选中文本';
    }
    case 'insert_at_cursor': {
      if (typeof args.markdown !== 'string' || !args.markdown.trim()) return null;
      const content = String(form.value.content || '');
      const ta = document.querySelector('.md-editor textarea');
      const pos = ta && document.activeElement === ta ? ta.selectionStart ?? content.length : content.length;
      snap('已在光标处插入', 'content');
      form.value.content = content.slice(0, pos) + args.markdown + content.slice(pos);
      return '已在光标处插入';
    }
    case 'set_summary': {
      if (!args.summary) return null;
      snap('已写摘要', 'summary');
      form.value.summary = String(args.summary).slice(0, 500);
      return '已写摘要';
    }
    case 'set_tags': {
      if (!Array.isArray(args.tags)) return null;
      snap('已设标签', 'tags');
      form.value.tags = args.tags.map(String).filter(Boolean).slice(0, 10);
      return '已设标签';
    }
    case 'set_category': {
      const catName = String(args.category || '').trim();
      const cat = (categories.value || []).find((c) => c.name === catName);
      if (!cat || form.value.category_id === cat.id) return null; // 分类必须已存在
      const old = form.value.category_id;
      pushAiUndo(`已设分类：${cat.name}`, () => {
        form.value.category_id = old;
      });
      form.value.category_id = cat.id;
      return `已设分类：${cat.name}`;
    }
    case 'set_cover': {
      const url = String(args.url || '').trim();
      // 只接受 https 外链或本站转存路径
      if (!/^https:\/\//i.test(url) && !url.startsWith('/uploads/')) return null;
      const old = form.value.cover;
      pushAiUndo('已设封面', () => {
        form.value.cover = old;
      });
      form.value.cover = url;
      return '已设封面';
    }
    case 'set_options': {
      const o = args || {};
      const changed = [];
      if (typeof o.is_top === 'boolean' && o.is_top !== form.value.is_top) {
        form.value.is_top = o.is_top;
        changed.push('置顶');
      }
      if (typeof o.allow_comment === 'boolean' && o.allow_comment !== form.value.allow_comment) {
        form.value.allow_comment = o.allow_comment;
        changed.push('评论');
      }
      if (typeof o.allow_copy === 'boolean' && o.allow_copy !== form.value.allow_copy) {
        form.value.allow_copy = o.allow_copy;
        changed.push('复制');
      }
      if (o.publish_time && String(o.publish_time).slice(0, 20) !== String(form.value.published_at || '')) {
        form.value.published_at = String(o.publish_time).slice(0, 20);
        changed.push('发布时间');
      }
      return changed.length ? `已调整：${changed.join('、')}` : null;
    }
    case 'save_draft': {
      // 保存草稿（不是发布）：沿用页面自己的保存逻辑（校验/提示/本地草稿清理都在里面）
      if (savingDraft.value || publishing.value) return null;
      await saveDraft();
      return '已保存草稿';
    }
    case 'request_publish': {
      // 发布请求：面板的确认卡片已经让人点过一次「发布」，这里带 confirmed 跳过
      // 二次弹窗；若调用方没带确认标记，仍强制弹窗 —— 任何路径都不能自动发布。
      if (savingDraft.value || publishing.value) return null;
      if (!args?.confirmed) {
        try {
          await ElMessageBox.confirm('发布后文章将对访客可见，确定发布吗？', '发布确认', {
            type: 'warning',
            confirmButtonText: '发布',
            cancelButtonText: '继续编辑',
          });
        } catch (e) {
          return null;
        }
      }
      const okPublished = await publish({ confirmed: true });
      return okPublished === false ? null : '已发布';
    }
    case 'set_slug': {
      const slug = String(args.slug || '').trim().slice(0, 200);
      if (!slug) return null;
      snap('已改链接地址', 'slug');
      form.value.slug = slug;
      return '已改链接地址';
    }
    default:
      return null; // 未识别的动作 → 面板提示「当前页面不支持」
  }
});

/** 编辑器快捷键：Ctrl+S 按当前状态保存（已发布文章保持发布态更新，绝不静默降级为草稿），Ctrl+Enter 发布 */
function onEditorKeydown(e) {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
    e.preventDefault();
    if (!savingDraft.value && !publishing.value) {
      if (articleStatus.value === 'published') publish();
      else saveDraft();
    }
  } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
    e.preventDefault();
    if (!savingDraft.value && !publishing.value) publish();
  } else if (e.key === 'Escape' && focusMode.value) {
    // Esc 退出专注模式。不 preventDefault：如果此时有 Element Plus 的
    // 下拉/弹窗打开，它们先拿到 Esc 关自己，不该被这里抢走。
    toggleFocusMode();
  }
}

// 表单变化 → 防抖自动保存
watch(form, scheduleAutosave, { deep: true });
</script>

<style scoped>
/* ============================================================
   写作台
   —— 与前台同一套液态玻璃（--sg-*），两栏布局：左边写，右边设置
   ============================================================ */
.article-edit {
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding-bottom: 48px;
}

/* ---------------- 顶栏（吸顶玻璃条） ---------------- */
.ed-topbar {
  position: sticky;
  top: 0;
  z-index: 6;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
  padding: 10px 14px;
  border-radius: 18px;
  background: var(--sg-sheen), var(--sg-tint), var(--sg-surface);
  border: 1px solid var(--sg-edge);
  box-shadow: var(--sg-shadow), var(--sg-inner);
  backdrop-filter: var(--sg-blur-soft);
  -webkit-backdrop-filter: var(--sg-blur-soft);
}

.ed-topbar-left,
.ed-topbar-right {
  display: flex;
  align-items: center;
  gap: 10px;
}

.ed-icon-btn {
  width: 32px;
  height: 32px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 10px;
  color: var(--text-2);
  transition: color var(--dur) var(--ease), background var(--dur) var(--ease);
}

.ed-icon-btn:hover {
  color: var(--accent-text);
  background: color-mix(in srgb, var(--accent) 12%, transparent);
}

.ed-mode-tag {
  font-size: 0.84rem;
  font-weight: 600;
  color: var(--text-2);
}

/* .ed-kbd 已无任何模板引用（快捷键提示条改过结构），只保留仍在用的 .ed-autosave */
.ed-autosave {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 0.74rem;
  color: var(--text-3);
  white-space: nowrap;
}

/* ---------------- 两栏骨架 ---------------- */
.ed-body {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 336px;
  gap: 20px;
  align-items: start;
}

/* ---------------- 专注模式（D4） ----------------
 * 隐藏右侧设置栏与 Markdown 工具栏，正文区独占宽度。
 * 不用 position:fixed 覆盖全屏：编辑器在后台 Layout 的 main 里，
 * 固定定位会盖住顶栏的「保存/发布」——而专注写作恰恰最需要随手保存。
 */
.focus-mode .ed-side {
  display: none;
}

.focus-mode .ed-body {
  grid-template-columns: minmax(0, 1fr);
}

.focus-mode .ed-toolbar .md-toolbar,
.focus-mode .ed-toolbar .ed-stats {
  display: none;
}

.focus-mode .ed-title {
  font-size: clamp(1.5rem, 3.4vw, 2.3rem);
}

/* 专注模式下编辑器更高：把省下来的右栏空间还给正文 */
.focus-mode .md-editor :deep(.el-textarea__inner) {
  min-height: 62vh;
}

.ed-focus-btn[aria-pressed='true'] {
  color: var(--accent-text);
  background: color-mix(in srgb, var(--accent) 14%, transparent);
}

.ed-autosave-server.ok {
  color: var(--success-text);
}

.ed-autosave-server.warn {
  color: var(--warning-text);
}

/* ---------------- 拖拽上传（D4） ---------------- */
.ed-editor {
  position: relative;
}

.ed-editor.drag-over {
  outline: 2px dashed var(--accent);
  outline-offset: -2px;
}

.ed-drop-hint {
  position: absolute;
  inset: 44px 0 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  font-size: 0.92rem;
  color: var(--accent-text);
  background: color-mix(in srgb, var(--bg) 72%, transparent);
  backdrop-filter: blur(3px);
  pointer-events: none;
  z-index: 2;
}

.ed-main {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
}

/* ---------------- 标题与 slug ---------------- */
.ed-title {
  width: 100%;
  padding: 8px 4px;
  font-family: inherit;
  font-size: clamp(1.5rem, 3.2vw, 2rem);
  font-weight: 700;
  letter-spacing: -0.01em;
  line-height: 1.3;
  color: var(--text);
  background: transparent;
  border: none;
  border-bottom: 1px solid transparent;
  outline: none;
  transition: border-color var(--dur) var(--ease);
}

.ed-title::placeholder {
  color: var(--text-3);
  opacity: 0.55;
}

.ed-title:focus {
  border-bottom-color: color-mix(in srgb, var(--accent) 45%, transparent);
}

.ed-slug {
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 0 4px;
  font-size: 0.8rem;
  color: var(--text-3);
}

.ed-slug-input {
  flex: 1;
  min-width: 0;
  padding: 2px 0;
  font: inherit;
  color: var(--text-2);
  background: transparent;
  border: none;
  outline: none;
  transition: color var(--dur) var(--ease);
}

.ed-slug-input:focus {
  color: var(--text);
}

.ed-slug-input::placeholder {
  color: var(--text-3);
  opacity: 0.7;
}

/* ---------------- 编辑器 ---------------- */
.ed-editor {
  border-radius: 18px;
  overflow: hidden;
  background: var(--sg-sheen), var(--sg-tint), var(--sg-surface);
  border: 1px solid var(--sg-edge);
  box-shadow: var(--sg-shadow), var(--sg-inner);
  backdrop-filter: var(--sg-blur-soft);
  -webkit-backdrop-filter: var(--sg-blur-soft);
}

.ed-toolbar {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  padding: 8px 10px;
  border-bottom: 1px solid var(--sg-edge);
}

.ed-tab {
  padding: 5px 15px;
  border-radius: 999px;
  font-size: 0.84rem;
  font-weight: 600;
  color: var(--text-2);
  transition: color var(--dur) var(--ease), background var(--dur) var(--ease), box-shadow var(--dur) var(--ease);
}

.ed-tab:hover {
  color: var(--text);
  background: color-mix(in srgb, var(--text) 7%, transparent);
}

.ed-tab.active {
  color: var(--white);
  background: var(--accent-fill);
  box-shadow: 0 2px 10px color-mix(in srgb, var(--accent) 38%, transparent);
}

.ed-toolbar-gap {
  flex: 1;
  min-width: 8px;
}

.md-toolbar {
  display: flex;
  align-items: center;
  gap: 2px;
  flex-wrap: wrap;
}

.md-tool {
  width: 30px;
  height: 30px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 8px;
  color: var(--text-2);
  transition: color var(--dur) var(--ease), background var(--dur) var(--ease);
}

.md-tool:hover:not(:disabled) {
  color: var(--accent-text);
  background: color-mix(in srgb, var(--accent) 13%, transparent);
}

.md-tool:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.md-sep {
  width: 1px;
  height: 18px;
  margin: 0 6px;
  background: var(--sg-edge);
}

.ed-stats {
  font-size: 0.74rem;
  color: var(--text-3);
  white-space: nowrap;
}

.num {
  font-variant-numeric: tabular-nums;
}

/* 正文输入：去掉 EP 的边框与白底，直接"长"在玻璃上 */
.ed-editor :deep(.md-editor .el-textarea__inner) {
  min-height: 52vh !important;
  padding: 18px 20px;
  font-family: ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace;
  font-size: 0.94rem;
  line-height: 1.85;
  color: var(--text);
  background: transparent;
  border: none;
  box-shadow: none;
}

.ed-editor :deep(.md-editor .el-textarea__inner::placeholder) {
  color: var(--text-3);
  opacity: 0.65;
}

.ed-preview {
  min-height: 52vh;
  padding: 22px 24px;
}

.preview-empty {
  padding: 60px 0;
  text-align: center;
  color: var(--text-3);
}

.hidden-file {
  display: none;
}

/* ---------------- 右栏面板 ---------------- */
.ed-side {
  position: sticky;
  top: 82px; /* 顶栏高度 + 间距 */
  display: flex;
  flex-direction: column;
  gap: 14px;
  max-height: calc(100vh - 104px);
  overflow-y: auto;
  padding-right: 4px;
  /* 细滚动条，别在玻璃卡片旁杵一根粗灰条 */
  scrollbar-width: thin;
}

.ed-panel {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 16px 18px;
  border-radius: 18px;
  background: var(--sg-sheen), var(--sg-tint), var(--sg-surface);
  border: 1px solid var(--sg-edge);
  box-shadow: var(--sg-shadow), var(--sg-inner);
  backdrop-filter: var(--sg-blur-soft);
  -webkit-backdrop-filter: var(--sg-blur-soft);
}

.ed-panel-title {
  margin: 0;
  font-size: 0.72rem;
  font-weight: 700;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--text-3);
}

.ed-field {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.ed-label {
  font-size: 0.82rem;
  font-weight: 600;
  color: var(--text-2);
}

.ed-switches {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

/* EP 输入类控件在玻璃上的适配：去掉白底与描边 */
.ed-side :deep(.el-input__wrapper),
.ed-side :deep(.el-select__wrapper),
.ed-side :deep(.el-textarea__inner) {
  background: color-mix(in srgb, var(--text) 6%, transparent);
  box-shadow: none;
  border-radius: 10px;
}

.ed-side :deep(.el-input__wrapper.is-focus),
.ed-side :deep(.el-select__wrapper.is-focused) {
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--accent) 55%, transparent);
}

/* ---------------- 封面上传 ---------------- */
.cover-field {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.cover-preview {
  position: relative;
  border-radius: 12px;
  overflow: hidden;
  border: 1px solid var(--sg-edge);
}

.cover-preview img {
  display: block;
  width: 100%;
  height: auto;
}

.cover-broken {
  display: block;
  padding: 8px;
  font-size: 0.76rem;
  text-align: center;
  color: var(--text-3);
}

.cover-remove {
  position: absolute;
  top: 6px;
  right: 6px;
  width: 24px;
  height: 24px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 8px;
  color: var(--white);
  background: rgba(0, 0, 0, 0.45);
  backdrop-filter: blur(6px);
  transition: background var(--dur) var(--ease);
}

.cover-remove:hover {
  background: var(--accent);
}

/* ---------------- 摘要 ---------------- */
.summary-field {
  display: flex;
  flex-direction: column;
  gap: 8px;
  align-items: flex-start;
}

.summary-field :deep(.el-textarea) {
  width: 100%;
}

/* ---------------- 窄屏：合并为单栏 ---------------- */
@media (max-width: 1180px) {
  .ed-body {
    grid-template-columns: minmax(0, 1fr);
  }

  .ed-side {
    position: static;
    max-height: none;
    overflow: visible;
  }
}

@media (max-width: 720px) {
  .ed-topbar-right {
    width: 100%;
    justify-content: flex-end;
  }

  .ed-editor :deep(.md-editor .el-textarea__inner) {
    min-height: 44vh !important;
    padding: 14px 16px;
  }

  .ed-preview {
    min-height: 44vh;
    padding: 16px;
  }
}
</style>
