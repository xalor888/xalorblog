<template>
  <div class="ai-usage">
    <!-- 页头：标题 + 时间范围 + 刷新 -->
    <div class="usage-head">
      <div class="usage-head-text">
        <h2 class="usage-title">AI 用量</h2>
        <p class="usage-sub">近 {{ days }} 天的调用次数、耗时、token 与成本估算</p>
      </div>
      <div class="usage-actions">
        <div class="range-group" role="group" aria-label="统计范围">
          <button
            v-for="d in RANGES"
            :key="d"
            type="button"
            class="range-btn"
            :class="{ active: days === d }"
            :aria-pressed="days === d"
            :disabled="loading && days === d"
            @click="setRange(d)"
          >{{ d }} 天</button>
        </div>
        <button class="usage-refresh" type="button" :disabled="loading" @click="load">
          <XIcon name="RefreshCw" :size="14" :class="{ 'spin-icon': loading }" /> 刷新
        </button>
      </div>
    </div>

    <!-- 取数失败：与「没有调用」必须可区分，且重试就在失败块里 -->
    <div v-if="loadFailed" class="panel load-error" role="alert">
      <XIcon name="ShieldAlert" :size="22" />
      <p>AI 用量加载失败，可能是网络波动或服务暂时不可用</p>
      <button class="usage-retry" type="button" :disabled="loading" @click="load">
        {{ loading ? '重试中…' : '重试' }}
      </button>
    </div>

    <!-- 首屏骨架：初值全 0，直接渲染会被读成「这些天没有调用」。
         切换范围时旧数据不属于新范围，同样先显示骨架，避免「14 天的数字顶着 7 天的标题」。 -->
    <div v-if="loading && (!data || dataDays !== days)" class="panel usage-skeleton" role="status" aria-live="polite">
      <span class="sr-only">AI 用量加载中，请稍候</span>
      <div v-for="i in 4" :key="i" class="us-row" aria-hidden="true">
        <span class="us-cell"></span>
        <span class="us-cell short"></span>
      </div>
    </div>

    <template v-else-if="data && dataDays === days">
      <!-- 空态：确实一次都没调用过（与失败态分开） -->
      <div v-if="empty" class="panel panel-empty">
        <XIcon name="BarChart3" :size="26" />
        <p>近 {{ days }} 天还没有 AI 调用</p>
        <p class="empty-hint">在后台右上角打开 AI 助手发起一次对话后，这里会出现用量统计。</p>
      </div>

      <template v-else>
        <!-- 摘要卡 -->
        <div class="stat-grid">
          <div v-for="s in statCards" :key="s.label" class="stat-card panel">
            <span class="stat-icon" :class="'tone-' + s.tone"><XIcon :name="s.icon" :size="19" /></span>
            <span class="stat-body">
              <span class="stat-value">{{ s.value }}</span>
              <span class="stat-label">{{ s.label }}</span>
              <span v-if="s.hint" class="stat-hint">{{ s.hint }}</span>
            </span>
          </div>
        </div>

        <!-- 成本说明：未配置单价时给出去处，而不是显示一个假的 0 -->
        <div class="cost-note" :class="{ warn: !pricing.configured }">
          <XIcon :name="pricing.configured ? 'Check' : 'ShieldAlert'" :size="15" />
          <span v-if="pricing.configured">
            成本按 {{ pricing.currency }} {{ pricing.inputPerM }} / 百万输入 token、
            {{ pricing.outputPerM }} / 百万输出 token 估算，仅供参考。
          </span>
          <span v-else>
            未配置单价，暂不估算成本。
            <router-link :to="adminHref('settings')">去站点设置填写</router-link>
          </span>
        </div>

        <!-- 每日调用 -->
        <div class="panel">
          <div class="panel-head">
            <h3 class="panel-title"><XIcon name="BarChart3" :size="16" /> 每日调用</h3>
            <span class="panel-hint">悬停柱子查看当天明细</span>
          </div>
          <div class="day-bars" role="img" :aria-label="`近 ${days} 天每日调用量`">
            <div
              v-for="d in byDay"
              :key="d.date"
              class="day-col"
              :title="`${d.date} · 调用 ${d.calls} · 失败 ${d.errors} · token ${d.tokens}`"
            >
              <span class="day-track">
                <span class="day-fill" :class="{ 'has-error': d.errors > 0 }" :style="{ height: barHeight(d.calls) }"></span>
              </span>
            </div>
          </div>
          <div class="day-axis">
            <span>{{ byDay.length ? byDay[0].date.slice(5) : '' }}</span>
            <span>{{ byDay.length ? byDay[byDay.length - 1].date.slice(5) : '' }}</span>
          </div>
        </div>

        <!-- 工具 / 模型分布 -->
        <div class="split-grid">
          <div class="panel">
            <div class="panel-head">
              <h3 class="panel-title"><XIcon name="Sparkles" :size="16" /> 按工具</h3>
              <span class="panel-hint">共 {{ toolCalls }} 次</span>
            </div>
            <div v-if="!byTool.length" class="panel-empty slim">
              <p>这些调用没有使用工具</p>
            </div>
            <ul v-else class="dist-list">
              <li v-for="t in byTool" :key="t.name" class="dist-row">
                <span class="dist-name" :title="t.name">{{ toolLabel(t.name) }}</span>
                <span class="dist-track"><span class="dist-fill" :style="{ width: share(t.count, toolCalls) }"></span></span>
                <span class="dist-count num">{{ t.count }}</span>
              </li>
            </ul>
          </div>

          <div class="panel">
            <div class="panel-head">
              <h3 class="panel-title"><XIcon name="Activity" :size="16" /> 按模型</h3>
              <span class="panel-hint">{{ data.byModel.length }} 个</span>
            </div>
            <div v-if="!data.byModel.length" class="panel-empty slim">
              <p>没有记录到模型名</p>
            </div>
            <ul v-else class="dist-list">
              <li v-for="m in data.byModel" :key="m.model" class="dist-row">
                <span class="dist-name" :title="m.model">{{ m.model }}</span>
                <span class="dist-track"><span class="dist-fill teal" :style="{ width: share(m.count, data.calls) }"></span></span>
                <span class="dist-count num">{{ m.count }}</span>
              </li>
            </ul>
          </div>
        </div>

        <!-- 按天明细 -->
        <div class="panel table-panel">
          <div class="panel-head">
            <h3 class="panel-title"><XIcon name="FileText" :size="16" /> 按天明细</h3>
          </div>
          <TableSkeleton v-if="loading" :rows="3" />
          <el-table v-else :data="dayRows" size="small">
            <el-table-column prop="date" label="日期" min-width="110" />
            <el-table-column prop="calls" label="调用" width="90" align="right" />
            <el-table-column prop="errors" label="失败" width="90" align="right">
              <template #default="{ row }">
                <span :class="{ 'err-cell': row.errors > 0 }">{{ row.errors }}</span>
              </template>
            </el-table-column>
            <el-table-column prop="tokens" label="token" min-width="110" align="right">
              <template #default="{ row }">{{ formatNumber(row.tokens) }}</template>
            </el-table-column>
            <template #empty>
              <span>没有按天数据</span>
            </template>
          </el-table>
        </div>
      </template>
    </template>
  </div>
</template>

<script setup>
import { computed, ref, onMounted } from 'vue';
import XIcon from '@/components/ui/XIcon.vue';
import TableSkeleton from '@/components/admin/TableSkeleton.vue';
import { aiUsageApi } from '@/api';
import { adminHref } from '@/utils/adminPath';
import { formatNumber } from '@/utils/format';

const RANGES = [7, 14, 30];
const days = ref(14);
const data = ref(null);
/** 当前 data 对应的范围：范围切换在途时不能拿旧范围的数字配新标题 */
const dataDays = ref(0);
const loading = ref(false);
const loadFailed = ref(false);
/** 快速切换范围时丢弃过期响应：慢的那次不能覆盖新范围的数据 */
let seq = 0;

const empty = computed(() => !!data.value && Number(data.value.calls || 0) === 0);
const byDay = computed(() => (Array.isArray(data.value?.byDay) ? data.value.byDay : []));
const byTool = computed(() => (Array.isArray(data.value?.byTool) ? data.value.byTool : []));
const toolCalls = computed(() => Number(data.value?.toolCalls) || 0);
const pricing = computed(() => data.value?.pricing || { configured: false });

/** 按天明细倒序：最近的一天在最上面 */
const dayRows = computed(() => [...byDay.value].reverse());

const statCards = computed(() => {
  const d = data.value || {};
  const total = Number(d.calls) || 0;
  const errs = Number(d.errorCalls) || 0;
  const okRate = total ? ((Number(d.okCalls) || 0) / total) * 100 : 0;
  const cost = d.cost;
  return [
    {
      label: '调用次数',
      value: formatNumber(total),
      hint: `成功 ${formatNumber(d.okCalls)}`,
      icon: 'Activity',
      tone: 'teal',
    },
    {
      label: '成功率',
      value: total ? `${okRate.toFixed(1)}%` : '—',
      hint: errs ? `失败 ${formatNumber(errs)} 次` : '没有失败调用',
      icon: errs ? 'ShieldAlert' : 'ShieldCheck',
      tone: errs ? 'amber' : 'teal',
    },
    {
      label: 'token 合计',
      value: formatNumber(d.totalTokens),
      hint: `输入 ${formatNumber(d.promptTokens)} · 输出 ${formatNumber(d.completionTokens)}`,
      icon: 'BarChart3',
      tone: 'violet',
    },
    {
      label: '耗时 p50 / p95',
      value: `${formatMs(d.p50)} / ${formatMs(d.p95)}`,
      hint: `平均 ${formatMs(d.avgMs)}`,
      icon: 'Clock3',
      tone: 'blue',
    },
    {
      label: '估算成本',
      value: cost === null || cost === undefined ? '—' : `${pricing.value.currency || ''} ${Number(cost).toFixed(4)}`.trim(),
      hint: cost === null || cost === undefined ? '未配置单价' : '按当前单价估算',
      icon: 'Sparkles',
      tone: cost === null || cost === undefined ? 'amber' : 'teal',
    },
  ];
});

function formatMs(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return '0 ms';
  if (n >= 1000) return `${(n / 1000).toFixed(1)} s`;
  return `${Math.round(n)} ms`;
}

/** 柱高：有调用就至少 6%，避免 1 次调用在图上完全看不见 */
function barHeight(calls) {
  const max = Math.max(1, ...byDay.value.map((d) => Number(d.calls) || 0));
  const n = Number(calls) || 0;
  if (!n) return '2px';
  return `${Math.max(6, Math.round((n / max) * 100))}%`;
}

/** 占比宽度：分母为 0 时不画 */
function share(n, total) {
  const t = Number(total) || 0;
  if (!t) return '0%';
  return `${Math.max(2, Math.round((Number(n) / t) * 100))}%`;
}

/** 工具名 → 中文标签（与服务端 policy 的命名同形，未知名原样显示） */
const TOOL_LABELS = {
  get_article: '读取文章',
  set_title: '改标题',
  set_summary: '改摘要',
  set_tags: '改标签',
  set_category: '改分类',
  set_cover: '改封面',
  set_content: '改正文',
  insert_content: '插入正文',
  save_draft: '存草稿',
  link_article: '关联文章',
  search_images: '搜图片',
  save_image: '转存图片',
  web_search: '联网搜索',
  list_articles: '列文章',
  list_comments: '列评论',
  list_messages: '列留言',
  request_publish: '请求发布',
};

function toolLabel(name) {
  return TOOL_LABELS[name] || name;
}

async function load() {
  const my = ++seq;
  const range = days.value;
  loading.value = true;
  loadFailed.value = false;
  try {
    const res = await aiUsageApi.usage(range);
    if (my !== seq) return;
    data.value = res || {};
    dataDays.value = range;
  } catch (e) {
    if (my !== seq) return;
    // 失败时旧数据留在内存里，但模板只在 dataDays === days 时渲染：
    // 刷新同一范围失败可以继续看已取到的数字；切范围失败则不拿旧范围的数字顶新标题。
    loadFailed.value = true;
  } finally {
    if (my === seq) loading.value = false;
  }
}

function setRange(d) {
  if (days.value === d && !loadFailed.value) return;
  days.value = d;
  load();
}

onMounted(load);
</script>

<style scoped>
.ai-usage {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.usage-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
}

.usage-title {
  margin: 0;
  font-size: 1.15rem;
  font-weight: 700;
  color: var(--text);
}

.usage-sub {
  margin: 4px 0 0;
  font-size: 0.8rem;
  color: var(--text-3);
}

.usage-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.range-group {
  display: inline-flex;
  padding: 3px;
  gap: 2px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--card);
}

.range-btn {
  min-height: 32px;
  padding: 0 12px;
  border: 0;
  border-radius: calc(var(--radius-sm) - 3px);
  background: transparent;
  color: var(--text-3);
  font-size: 0.8rem;
  cursor: pointer;
}

.range-btn:hover:not(:disabled) {
  color: var(--text);
  background: var(--bg-soft);
}

.range-btn.active {
  background: var(--accent-soft);
  color: var(--accent-text);
  font-weight: 600;
}

.range-btn:disabled {
  cursor: default;
}

.usage-refresh,
.usage-retry {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 36px;
  padding: 0 14px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--card);
  color: var(--text);
  font-size: 0.82rem;
  cursor: pointer;
}

.usage-refresh:hover:not(:disabled) {
  border-color: var(--accent);
  color: var(--accent-text);
}

.usage-refresh:disabled,
.usage-retry:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.spin-icon {
  animation: usage-spin 0.9s linear infinite;
}

@keyframes usage-spin {
  to { transform: rotate(360deg); }
}

@media (prefers-reduced-motion: reduce) {
  .spin-icon { animation: none; }
}

.panel {
  padding: 16px 18px;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--card);
}

.load-error {
  display: flex;
  align-items: center;
  gap: 12px;
  border-color: var(--danger);
}

.load-error p {
  flex: 1;
  margin: 0;
  font-size: 0.85rem;
  line-height: 1.5;
}

.usage-retry {
  flex: none;
  border-color: var(--danger);
  color: var(--danger);
}

.usage-retry:hover:not(:disabled) {
  background: var(--danger);
  color: var(--white);
}

.usage-skeleton .us-row {
  display: flex;
  align-items: center;
  gap: 16px;
  height: 44px;
  border-bottom: 1px solid var(--border);
}

.usage-skeleton .us-row:last-child {
  border-bottom: 0;
}

.us-cell {
  flex: 1;
  height: 14px;
  border-radius: 6px;
  background: var(--bg-soft);
}

.us-cell.short {
  flex: 0 0 22%;
}

.panel-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 48px 20px;
  color: var(--text-3);
  text-align: center;
}

.panel-empty p {
  margin: 0;
  font-size: 0.9rem;
}

.panel-empty.slim {
  padding: 24px 12px;
}

.empty-hint {
  font-size: 0.78rem;
  max-width: 34em;
}

.stat-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: 12px;
}

.stat-card {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 14px 16px;
}

.stat-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  flex: none;
  border-radius: 10px;
  background: var(--bg-soft);
  color: var(--text-2);
}

.stat-icon.tone-teal { color: var(--teal); }
.stat-icon.tone-amber { color: var(--amber-text); }
.stat-icon.tone-violet { color: var(--violet); }
.stat-icon.tone-blue { color: var(--blue); }

.stat-body {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.stat-value {
  font-size: 1.2rem;
  font-weight: 700;
  color: var(--text);
  line-height: 1.25;
}

.stat-label {
  font-size: 0.78rem;
  color: var(--text-3);
}

.stat-hint {
  font-size: 0.72rem;
  color: var(--text-3);
}

.cost-note {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 14px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--bg-soft);
  color: var(--text-2);
  font-size: 0.78rem;
  line-height: 1.5;
}

.cost-note.warn {
  border-color: var(--amber);
  color: var(--amber-text);
}

.cost-note a {
  color: inherit;
  text-decoration: underline;
  text-underline-offset: 2px;
}

.panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
}

.panel-title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  font-size: 0.9rem;
  font-weight: 600;
  color: var(--text);
}

.panel-hint {
  font-size: 0.74rem;
  color: var(--text-3);
}

.day-bars {
  display: flex;
  align-items: flex-end;
  gap: 3px;
  height: 120px;
}

.day-col {
  flex: 1;
  min-width: 0;
  height: 100%;
  display: flex;
  align-items: flex-end;
}

.day-track {
  position: relative;
  width: 100%;
  height: 100%;
  border-radius: 3px;
  background: var(--bg-soft);
  overflow: hidden;
}

.day-fill {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  border-radius: 3px;
  background: var(--teal);
}

.day-fill.has-error {
  background: var(--amber);
}

.day-axis {
  display: flex;
  justify-content: space-between;
  margin-top: 6px;
  font-size: 0.7rem;
  color: var(--text-3);
}

.split-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
  gap: 16px;
}

.dist-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.dist-row {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 0.8rem;
}

.dist-name {
  flex: 0 0 96px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--text-2);
}

.dist-track {
  flex: 1;
  height: 8px;
  border-radius: 4px;
  background: var(--bg-soft);
  overflow: hidden;
}

.dist-fill {
  display: block;
  height: 100%;
  border-radius: 4px;
  background: var(--violet);
}

.dist-fill.teal {
  background: var(--teal);
}

.dist-count {
  flex: 0 0 44px;
  text-align: right;
  color: var(--text-2);
  font-variant-numeric: tabular-nums;
}

.num {
  font-variant-numeric: tabular-nums;
}

.table-panel {
  padding-bottom: 8px;
}

.err-cell {
  color: var(--danger);
  font-weight: 600;
}

@media (max-width: 820px) {
  .usage-head {
    align-items: flex-start;
    flex-direction: column;
  }

  .usage-actions {
    width: 100%;
    justify-content: space-between;
  }

  .stat-grid {
    grid-template-columns: 1fr;
  }

  .split-grid {
    grid-template-columns: 1fr;
  }

  .day-bars {
    gap: 2px;
    height: 96px;
  }
}
</style>
