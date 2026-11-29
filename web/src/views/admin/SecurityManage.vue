<template>
  <div class="security-manage">
    <div v-if="loading" class="panel security-skeleton" role="status" aria-live="polite">
      <span class="sr-only">安全数据加载中，请稍候</span>
      <div v-for="i in 5" :key="i" class="ss-row" aria-hidden="true">
        <span class="ss-icon"></span><span class="ss-line"></span>
      </div>
    </div>

    <div v-else-if="loadError" class="panel load-error" role="alert">
      <XIcon name="ShieldAlert" :size="22" />
      <p>安全数据加载失败</p>
      <button class="export-btn" type="button" @click="refresh">重试</button>
    </div>
    <!-- 安全状态卡片 -->
    <div v-if="!loading" class="sec-cards">
      <div class="sec-card">
        <div class="sec-card-icon shield">
          <XIcon name="ShieldCheck" :size="20" />
        </div>
        <div>
          <p class="sc-label">反爬防护</p>
          <p class="sc-value" :class="{ ok: passValid }">{{ passValid ? '通行证有效' : '票据异常' }}</p>
        </div>
      </div>
      <div class="sec-card">
        <div class="sec-card-icon warn">
          <XIcon name="ShieldAlert" :size="20" />
        </div>
        <div>
          <p class="sc-label">已拦截攻击</p>
          <p class="sc-value">{{ stats.event_total || 0 }} 次</p>
        </div>
      </div>
      <div class="sec-card">
        <div class="sec-card-icon ban">
          <XIcon name="Ban" :size="20" />
        </div>
        <div>
          <p class="sc-label">封禁中的 IP</p>
          <p class="sc-value">{{ (stats.banned || []).length }} 个</p>
        </div>
      </div>
      <div class="sec-card">
        <div class="sec-card-icon key">
          <XIcon name="KeyRound" :size="20" />
        </div>
        <div>
          <p class="sc-label">活跃会话</p>
          <p class="sc-value">{{ sessions.length }} 个</p>
        </div>
      </div>
    </div>

    <!-- 攻击类型分布 -->
    <div v-if="!loading && Object.keys(stats.type_counts || {}).length" class="panel">
      <div class="panel-head">
        <h3 class="panel-title"><XIcon name="BarChart3" :size="16" /> 攻击类型分布</h3>
      </div>
      <div class="type-grid">
        <div v-for="(cnt, type) in stats.type_counts" :key="type" class="type-cell" :class="'tc-' + typeClass(type)">
          <span class="tc-label">{{ typeLabel(type) }}</span>
          <span class="tc-count num">{{ cnt }}</span>
        </div>
      </div>
    </div>

    <!-- 攻击事件日志 -->
    <div v-if="!loading" class="panel">
      <div class="panel-head">
        <h3 class="panel-title"><XIcon name="Activity" :size="16" /> 攻击拦截日志</h3>
        <button class="export-btn" title="导出 CSV" @click="exportCsv">
          <XIcon name="Download" :size="14" /> 导出
        </button>
      </div>
      <div v-if="!events.length" class="panel-empty">
        <XIcon name="ShieldCheck" :size="26" />
        <p>暂无攻击记录，安全状态良好</p>
      </div>
      <div v-else class="event-list">
        <div v-for="(e, i) in events" :key="i" class="event-row">
          <span class="event-type" :class="typeClass(e.type)">{{ typeLabel(e.type) }}</span>
          <span class="event-ip num">{{ e.ip }}</span>
          <span class="event-path">{{ e.path }}</span>
          <span class="event-detail">{{ e.detail }}</span>
          <span class="event-time">{{ timeAgo(e.t) }}</span>
        </div>
      </div>
    </div>

    <!-- 封禁列表 -->
    <div v-if="!loading" class="panel">
      <div class="panel-head">
        <h3 class="panel-title"><XIcon name="Ban" :size="16" /> 封禁中的 IP</h3>
      </div>
      <div v-if="!(stats.banned || []).length" class="panel-empty">
        <XIcon name="Smile" :size="26" />
        <p>当前没有封禁的 IP</p>
      </div>
      <MobileCardList
        v-else-if="isMobile"
        :items="bannedItems"
        :actions="bannedActions"
        aria-label="封禁中的 IP"
        id-prefix="ban"
        @action="onBannedAction"
      />
      <el-table v-else :data="stats.banned" size="small" class="sec-table">
        <el-table-column prop="ip" label="IP 地址" width="140" />
        <el-table-column prop="reason" label="封禁原因" v-if="!isMobile" min-width="200" show-overflow-tooltip />
        <el-table-column label="累计违规" v-if="!isMobile" width="90">
          <template #default="{ row }">{{ row.strikes }} 次</template>
        </el-table-column>
        <el-table-column label="封禁轮次" v-if="!isMobile" width="90">
          <template #default="{ row }">{{ row.banCount }} 轮</template>
        </el-table-column>
        <el-table-column label="剩余时间" width="120">
          <template #default="{ row }">{{ formatRemain(row.remain) }}</template>
        </el-table-column>
        <el-table-column label="操作" width="90" align="right">
          <template #default="{ row }">
            <el-button size="small" link type="primary" @click="unbanIp(row.ip)">解封</el-button>
          </template>
        </el-table-column>
      </el-table>
    </div>

    <!-- 管理员操作审计 -->
    <div v-if="!loading" class="panel">
      <div class="panel-head">
        <h3 class="panel-title"><XIcon name="History" :size="16" /> 管理员操作审计</h3>
        <button class="export-btn" title="导出 CSV" @click="exportAuditCsv">
          <XIcon name="Download" :size="14" /> 导出
        </button>
      </div>
      <div v-if="!auditLogs.length" class="panel-empty">
        <XIcon name="FileClock" :size="26" />
        <p>暂无审计记录</p>
      </div>
      <MobileCardList
        v-else-if="isMobile"
        :items="auditItems"
        :actions="[]"
        aria-label="管理员操作审计"
        id-prefix="sec-audit"
      />
      <el-table v-else :data="auditLogs" size="small" class="sec-table">
        <el-table-column prop="username" label="操作者" width="100" />
        <el-table-column prop="action" label="操作" min-width="200" />
        <el-table-column prop="detail" label="摘要" v-if="!isMobile" min-width="180" show-overflow-tooltip />
        <el-table-column prop="ip" label="IP" v-if="!isMobile" width="130" />
        <el-table-column label="时间" v-if="!isMobile" width="160">
          <template #default="{ row }">{{ formatTime(row.created_at) }}</template>
        </el-table-column>
      </el-table>
    </div>

    <!-- 登录会话 -->
    <div v-if="!loading" class="panel">
      <div class="panel-head">
        <h3 class="panel-title"><XIcon name="MonitorSmartphone" :size="16" /> 登录会话</h3>
        <div class="panel-actions">
          <el-button v-if="sessions.filter((s) => !s.current).length" size="small" type="danger" plain @click="logoutAll">
            退出其他设备
          </el-button>
        </div>
      </div>
      <div v-if="!sessions.length" class="panel-empty">
        <XIcon name="MonitorOff" :size="26" />
        <p>暂无会话记录</p>
      </div>
      <MobileCardList
        v-else-if="isMobile"
        :items="sessionItems"
        :actions="sessionActions"
        aria-label="登录会话"
        id-prefix="sess"
        @action="onSessionAction"
      />
      <el-table v-else :data="sessions" size="small" class="sec-table">
        <el-table-column label="设备指纹" v-if="!isMobile" min-width="180">
          <template #default="{ row }">
            <span class="fp mono">{{ row.fp || '—' }}</span>
          </template>
        </el-table-column>
        <el-table-column label="IP" width="140">
          <template #default="{ row }">{{ row.ip || '—' }}</template>
        </el-table-column>
        <el-table-column label="登录时间" width="170">
          <template #default="{ row }">{{ formatTime(row.created_at) }}</template>
        </el-table-column>
        <el-table-column label="状态" width="110">
          <template #default="{ row }">
            <el-tag v-if="row.current" type="success" size="small" effect="light">当前设备</el-tag>
            <el-tag v-else-if="row.revoked" type="info" size="small" effect="plain">已撤销</el-tag>
            <el-tag v-else type="warning" size="small" effect="plain">在线</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="120" align="right">
          <template #default="{ row }">
            <el-button v-if="!row.current && !row.revoked" type="danger" size="small" plain @click="revoke(row.jti)">
              撤销
            </el-button>
          </template>
        </el-table-column>
      </el-table>
    </div>

    <!-- WAF 防护设置 -->
    <div class="panel" v-if="!loading && cfg">
      <div class="panel-head">
        <h3 class="panel-title"><XIcon name="SlidersHorizontal" :size="16" /> WAF 防护设置</h3>
        <div class="panel-actions">
          <span v-if="cfgDirty" class="panel-hint dirty">有未保存的修改</span>
          <el-button size="small" type="primary" :loading="savingCfg" :disabled="!cfgDirty" @click="saveCfg">
            保存配置
          </el-button>
          <el-button size="small" :disabled="!cfgDirty" @click="resetCfg">放弃修改</el-button>
        </div>
      </div>

      <div class="cfg-grid">
        <!-- 防护开关 -->
        <div class="cfg-section">
          <p class="cfg-title">防护开关</p>
          <div class="switch-row"><span>扫描器 / AI 爬虫 UA 硬拦</span><el-switch v-model="cfg.scannerUaBlock" @change="markDirty" /></div>
          <div class="switch-row"><span>蜜罐路径</span><el-switch v-model="cfg.honeypotEnabled" @change="markDirty" /></div>
          <div class="switch-row"><span>404 目录爆破检测</span><el-switch v-model="cfg.scan404Enabled" @change="markDirty" /></div>
          <div class="switch-row" v-for="(label, g) in GROUP_LABELS" :key="g">
            <span>{{ label }}规则组</span>
            <el-switch v-model="cfg.groups[g]" @change="markDirty" />
          </div>
        </div>

        <!-- 阈值 -->
        <div class="cfg-section">
          <p class="cfg-title">封禁阈值</p>
          <div class="num-row"><span>封禁积分门槛</span><el-input-number v-model="cfg.banScore" :min="5" :max="100" size="small" @change="markDirty" /></div>
          <div class="num-row"><span>蜜罐命中权重</span><el-input-number v-model="cfg.weights.honeypot" :min="1" :max="20" size="small" @change="markDirty" /></div>
          <div class="num-row"><span>WAF 命中权重</span><el-input-number v-model="cfg.weights.waf" :min="1" :max="20" size="small" @change="markDirty" /></div>
          <div class="num-row"><span>认证失败权重</span><el-input-number v-model="cfg.weights.auth" :min="1" :max="20" size="small" @change="markDirty" /></div>
          <div class="num-row"><span>限流/扫描权重</span><el-input-number v-model="cfg.weights.rate" :min="1" :max="20" size="small" @change="markDirty" /></div>
          <div class="num-row"><span>垃圾提交权重</span><el-input-number v-model="cfg.weights.spam" :min="1" :max="20" size="small" @change="markDirty" /></div>
          <div class="num-row"><span>首次封禁（分钟）</span><el-input-number v-model="cfg.baseBanMinutes" :min="1" :max="1440" size="small" @change="markDirty" /></div>
          <div class="num-row"><span>封禁上限（小时）</span><el-input-number v-model="cfg.maxBanHours" :min="1" :max="720" size="small" @change="markDirty" /></div>
          <div class="num-row"><span>累犯轮次重置（天，0 不重置）</span><el-input-number v-model="cfg.banCountResetDays" :min="0" :max="365" size="small" @change="markDirty" /></div>
          <div class="num-row"><span>404 扫描阈值（30 秒）</span><el-input-number v-model="cfg.scanThreshold" :min="3" :max="100" size="small" @change="markDirty" /></div>
        </div>

        <!-- 白名单与词库 -->
        <div class="cfg-section">
          <p class="cfg-title">可信 IP 白名单</p>
          <p class="cfg-hint">支持单 IP 与 CIDR，回车添加</p>
          <el-select v-model="cfg.trustedIps" multiple filterable allow-create default-first-option
            placeholder="如 203.0.113.7 或 198.51.100.0/24" class="cfg-tags" @change="markDirty" />
          <p class="cfg-title">自定义敏感词</p>
          <p class="cfg-hint">≥2 字，回车添加</p>
          <el-select v-model="cfg.customSensitiveWords" multiple filterable allow-create default-first-option
            placeholder="如 某某推广" class="cfg-tags" @change="markDirty" />
          <p class="cfg-title">豁免词</p>
          <p class="cfg-hint">命中豁免词则跳过敏感词判定</p>
          <el-select v-model="cfg.allowWords" multiple filterable allow-create default-first-option
            placeholder="如 回收" class="cfg-tags" @change="markDirty" />
        </div>
      </div>

      <!-- 禁用规则 -->
      <div class="cfg-rules">
        <p class="cfg-title">禁用单条规则</p>
        <p class="cfg-hint">关闭后该规则不生效</p>
        <el-select v-model="cfg.disabledRules" multiple filterable clearable placeholder="选择要禁用的规则 ID"
          class="cfg-tags" @change="markDirty">
          <el-option-group v-for="(rules, g) in rulesByGroup" :key="g" :label="GROUP_LABELS[g] || g">
            <el-option v-for="r in rules" :key="r.id" :value="r.id" :label="`${r.id} ${r.note}`" />
          </el-option-group>
        </el-select>
      </div>

      <!-- 规则测试器 -->
      <div class="cfg-tester">
        <p class="cfg-title">规则测试器</p>
        <p class="cfg-hint">测试模式：不拦截、不记分</p>
        <div class="test-row">
          <el-input v-model="testText" type="textarea" :rows="2" maxlength="4000"
            placeholder="例如：union select 1,2,3 或 select the color from the palette" class="test-input" />
          <el-button type="primary" plain :loading="testLoading" @click="runTest">检测</el-button>
        </div>
        <div v-if="testResult" class="test-result">
          <el-tag v-if="!testResult.hits.length" type="success" effect="light">未命中任何规则（正常文本）</el-tag>
          <template v-else>
            <el-tag v-for="h in testResult.hits" :key="h.id" type="danger" effect="light" class="test-hit">
              {{ h.id }}（{{ GROUP_LABELS[h.group] || h.group }} · {{ h.note }} · 命中位置 {{ h.scope === 'query' ? '查询串' : '请求体' }}）
            </el-tag>
          </template>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onUnmounted } from 'vue';
import { onBeforeRouteLeave } from 'vue-router';
import { ElMessage, ElMessageBox } from 'element-plus';
import XIcon from '@/components/ui/XIcon.vue';
import MobileCardList from '@/components/admin/MobileCardList.vue';
import { securityApi, authApi } from '@/api';
import { formatDateTime } from '@/utils/format';
import { useIsMobile } from '@/composables/useMedia';
import { downloadBlob } from '@/utils/download';

const isMobile = useIsMobile();

const stats = ref({ banned: [], events: [], event_total: 0, type_counts: {} });
const events = computed(() => stats.value.events || []);
const sessions = ref([]);
const auditLogs = ref([]);
const passValid = ref(false);
const loadError = ref(false);
const loading = ref(true);
/** 首屏是否已经成功取过数：之后的重试/轮询一律走静默刷新，不再闪骨架 */
const hasLoaded = ref(false);

const TYPE_LABELS = {
  waf: 'WAF 拦截',
  'waf-mon': 'WAF 监控',
  rate: '高频请求',
  auth: '认证失败',
  ban: '自动封禁',
  honeypot: '蜜罐命中',
  spam: '垃圾提交',
  unban: '手动解封',
  scan: '扫描行为',
};

function typeLabel(type) {
  return TYPE_LABELS[type] || type || '事件';
}

const bannedItems = computed(() => (stats.value.banned || []).map((r) => ({
  id: r.ip,
  title: r.ip,
  badge: formatRemain(r.remain),
  meta: [r.reason, `${r.strikes ?? 0} 次违规`, `${r.banCount ?? 0} 轮`].filter(Boolean).join(' · '),
})));

const bannedActions = [{ key: 'unban', label: '解封', tone: 'primary' }];

function onBannedAction({ key, item }) {
  if (key === 'unban') unbanIp(item.id);
}

const auditItems = computed(() => auditLogs.value.map((r) => ({
  id: r.id,
  title: `${r.username || '—'} · ${r.action || ''}`,
  meta: [r.detail, r.ip, formatTime(r.created_at)].filter(Boolean).join(' · '),
})));

const sessionItems = computed(() => sessions.value.map((r) => ({
  id: r.jti,
  title: r.fp || r.ip || '未知设备',
  badge: r.current ? '当前设备' : (r.revoked ? '已撤销' : '在线'),
  badgeTone: r.current ? 'ok' : (r.revoked ? 'info' : 'warn'),
  meta: [r.ip, formatTime(r.created_at)].filter(Boolean).join(' · '),
})));

const sessionActions = [
  { key: 'revoke', label: '撤销', tone: 'danger', when: (item) => item.badge === '在线' },
];

function onSessionAction({ key, item }) {
  if (key === 'revoke') revoke(item.id);
}

function typeClass(type) {
  if (type === 'waf' || type === 'scan') return 't-waf';
  if (type === 'auth') return 't-auth';
  if (type === 'ban' || type === 'honeypot') return 't-ban';
  if (type === 'spam') return 't-spam';
  return 't-rate';
}

/** 导出攻击事件为 CSV（含表头，UTF-8 BOM 兼容 Excel） */
function exportCsv() {
  if (!events.value.length) return ElMessage.info('暂无攻击记录可导出');
  // Excel 公式注入防护：= + - @ 制表符/回车开头的值前缀单引号（path/detail 可为攻击者可控文本）
  const esc = (s) => {
    const str = String(s ?? '');
    const safe = /^[=+\-@\t\r]/.test(str.trimStart()) ? `'${str}` : str;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  const rows = [
    ['时间', '类型', 'IP', '路径', '详情'].map(esc).join(','),
    ...events.value.map((e) =>
      [new Date(e.t).toLocaleString('zh-CN'), typeLabel(e.type), e.ip, e.path, e.detail].map(esc).join(',')
    ),
  ];
  const blob = new Blob(['\ufeff' + rows.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  downloadBlob(blob, `security-events-${new Date().toISOString().slice(0, 10)}.csv`);
}

/** 导出管理员操作审计为 CSV（时间/用户/操作/详情/IP） */
function exportAuditCsv() {
  if (!auditLogs.value.length) return ElMessage.info('暂无审计记录可导出');
  // 与 exportCsv 同款公式注入防护
  const esc = (s) => {
    const str = String(s ?? '');
    const safe = /^[=+\-@\t\r]/.test(str.trimStart()) ? `'${str}` : str;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  const rows = [
    ['时间', '用户', '操作', '详情', 'IP'].map(esc).join(','),
    ...auditLogs.value.map((a) =>
      [new Date(a.created_at).toLocaleString('zh-CN'), a.username, a.action, a.detail, a.ip].map(esc).join(',')
    ),
  ];
  const blob = new Blob(['\ufeff' + rows.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  downloadBlob(blob, `security-audit-${new Date().toISOString().slice(0, 10)}.csv`);
}

let inFlight = null;

/**
 * 拉取安全概览。
 *
 * `silent` 用于轮询/回到前台：**不能**把 loading 置回 true —— 模板里所有面板
 * 都挂在 `v-if="!loading"` 上，一旦置 true 整页会被换成骨架屏，
 * 每 5 秒闪一次，看起来就是「疯狂刷新」。静默刷新只更新数据，DOM 不动。
 */
async function refresh({ silent = false } = {}) {
  // 轮询与手动重试可能重叠：复用同一个在途请求，避免堆叠。
  if (inFlight) return inFlight;
  const firstLoad = !hasLoaded.value;
  if (!silent && firstLoad) loading.value = true;
  loadError.value = false;
  try {
    inFlight = (async () => {
      const [sec, sess, audit] = await Promise.all([
        securityApi.overview(),
        authApi.sessions(),
        securityApi.audit(),
      ]);
      stats.value = {
        banned: sec?.banned || [],
        events: sec?.events || [],
        event_total: Number(sec?.event_total) || 0,
        type_counts: sec?.type_counts || {},
      };
      sessions.value = Array.isArray(sess) ? sess : [];
      auditLogs.value = Array.isArray(audit) ? audit : [];
      passValid.value = sec?.pass_valid === true;
      loadError.value = false;
      hasLoaded.value = true;
    })();
    await inFlight;
  } catch (e) {
    // 静默刷新失败时保留已有数据，不把整页替换成错误态（下一次轮询会自愈）。
    if (!hasLoaded.value) loadError.value = true;
  } finally {
    inFlight = null;
    loading.value = false;
  }
}

function timeAgo(t) {
  const diff = Math.max(0, Date.now() - t);
  if (diff < 1000) return '刚刚';
  if (diff < 60000) return `${Math.floor(diff / 1000)} 秒前`;
  return `${Math.floor(diff / 60000)} 分钟前`;
}

function formatRemain(seconds) {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return m > 0 ? `${m} 分 ${s} 秒` : `${s} 秒`;
}

function formatTime(ts) {
  return formatDateTime(ts);
}

async function revoke(jti) {
  try {
    await ElMessageBox.confirm('撤销后该设备将立即退出登录，确定继续？', '撤销会话', {
      type: 'warning',
      confirmButtonText: '撤销',
      cancelButtonText: '取消',
    });
    await authApi.revokeSession(jti);
    ElMessage.success('会话已撤销');
    refresh();
  } catch (e) {
    /* 取消或失败 */
  }
}

async function unbanIp(ip) {
  try {
    await ElMessageBox.confirm(`确定解封 IP「${ip}」吗？`, '解封确认', {
      type: 'warning',
      confirmButtonText: '解封',
      cancelButtonText: '取消',
    });
    await securityApi.unban(ip);
    ElMessage.success('已解封');
    refresh();
  } catch (e) {
    /* 取消或失败 */
  }
}

async function logoutAll() {
  try {
    await ElMessageBox.confirm('将退出当前账号在其他所有设备上的登录，确定继续？', '退出其他设备', {
      type: 'warning',
      confirmButtonText: '退出',
      cancelButtonText: '取消',
    });
    await authApi.logoutAll();
    ElMessage.success('其他设备已全部退出');
    refresh();
  } catch (e) {
    /* 取消或失败 */
  }
}

/* ==================== WAF 防护设置 ==================== */
const GROUP_LABELS = {
  SQL: 'SQL 注入',
  XSS: 'XSS',
  TRAVERSAL: '路径遍历',
  CMD: '命令注入',
  SSRF: 'SSRF',
  MISC: '注入杂项',
};

const cfg = ref(null);          // 本地可编辑副本
const rulesByGroup = ref({});
const cfgDirty = ref(false);
const savingCfg = ref(false);
const testText = ref('');
const testResult = ref(null);
const testLoading = ref(false);

function markDirty() {
  cfgDirty.value = true;
}

async function loadConfig() {
  try {
    const data = await securityApi.getConfig();
    const c = data?.config || {};
    cfg.value = {
      ...c,
      groups: { SQL: true, XSS: true, TRAVERSAL: true, CMD: true, SSRF: true, MISC: true, ...(c.groups || {}) },
      weights: { honeypot: 6, waf: 3, auth: 3, rate: 2, spam: 1, ...(c.weights || {}) },
      disabledRules: c.disabledRules || [],
      trustedIps: c.trustedIps || [],
      customSensitiveWords: c.customSensitiveWords || [],
      allowWords: c.allowWords || [],
    };
    const byGroup = {};
    for (const r of data?.rules || []) {
      (byGroup[r.group] = byGroup[r.group] || []).push(r);
    }
    rulesByGroup.value = byGroup;
    cfgDirty.value = false;
  } catch (e) {
    /* 配置面板隐藏（cfg 为 null 不渲染），日志区照常 */
  }
}

function resetCfg() {
  loadConfig();
}

async function saveCfg() {
  try {
    await ElMessageBox.confirm('保存后立即对全站生效，确定提交？', '保存安全配置', {
      type: 'warning',
      confirmButtonText: '保存',
      cancelButtonText: '取消',
    });
  } catch (e) {
    return;
  }
  savingCfg.value = true;
  try {
    await securityApi.saveConfig(cfg.value);
    ElMessage.success('安全配置已保存');
    await loadConfig();
  } catch (e) {
    ElMessage.error(e?.response?.data?.message || e?.message || '保存失败');
  } finally {
    savingCfg.value = false;
  }
}

async function runTest() {
  if (!testText.value.trim()) return ElMessage.info('请输入要检测的文本');
  testLoading.value = true;
  try {
    const data = await securityApi.testRule(testText.value);
    testResult.value = data || { hits: [] };
  } catch (e) {
    ElMessage.error('检测失败');
  } finally {
    testLoading.value = false;
  }
}

onBeforeRouteLeave(async () => {
  if (!cfgDirty.value) return true;
  try {
    await ElMessageBox.confirm('WAF 防护配置有未保存的修改，离开将丢失本次更改，是否确定离开？', '未保存提示', {
      confirmButtonText: '确定离开',
      cancelButtonText: '继续编辑',
      type: 'warning',
    });
    return true;
  } catch (e) {
    return false;
  }
});

let timer = null;
/** 轮询间隔：安全概览是低频数据，5 秒一次既费请求又让页面持续抖动 */
const POLL_MS = 30000;

function onVisibilityChange() {
  if (!document.hidden) {
    // 回到前台只做静默刷新，不闪骨架
    refresh({ silent: true });
  }
}

onMounted(() => {
  refresh();
  loadConfig();
  timer = setInterval(() => {
    if (!document.hidden) refresh({ silent: true });
  }, POLL_MS);
  document.addEventListener('visibilitychange', onVisibilityChange);
});

onUnmounted(() => {
  clearInterval(timer);
  document.removeEventListener('visibilitychange', onVisibilityChange);
});
</script>

<style scoped>
.security-skeleton { display: grid; gap: 12px; padding: 20px; }
.ss-row { display: flex; align-items: center; gap: 14px; height: 48px; }
.ss-icon { width: 34px; height: 34px; border-radius: 8px; background: var(--bg-soft); flex: none; }
.ss-line {
  width: 44%;
  height: 15px;
  border-radius: 6px;
  background: linear-gradient(90deg, var(--bg-soft) 25%, var(--card) 50%, var(--bg-soft) 75%);
  background-size: 200% 100%;
  animation: ss-shimmer 1.4s linear infinite;
}
@media (prefers-reduced-motion: reduce) { .ss-line { animation: none; } }
@keyframes ss-shimmer { from { background-position: 200% 0; } to { background-position: -200% 0; } }
.security-manage {
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.load-error {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  color: var(--text-2);
}

/* ============ 状态卡片 ============ */
.sec-cards {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: 14px;
}

.sec-card {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 20px;
  background: var(--card);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  box-shadow: var(--shadow-1);
}

.sec-card-icon {
  width: 42px;
  height: 42px;
  border-radius: 11px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.sec-card-icon.shield { background: color-mix(in srgb, var(--teal) 12%, transparent); color: var(--teal); }
.sec-card-icon.warn { background: color-mix(in srgb, var(--amber) 12%, transparent); color: var(--amber); }
.sec-card-icon.ban { background: color-mix(in srgb, var(--rose) 12%, transparent); color: var(--rose); }
.sec-card-icon.key { background: color-mix(in srgb, var(--blue) 12%, transparent); color: var(--blue); }

.sc-label {
  font-size: 0.76rem;
  color: var(--text-3);
  letter-spacing: 0.06em;
  margin-bottom: 4px;
}

.sc-value {
  font-size: 1.15rem;
  font-weight: 750;
}

.sc-value.ok {
  color: var(--teal);
}

/* ============ 面板 ============ */
.panel {
  background: var(--card);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  box-shadow: var(--shadow-1);
  padding: 22px;
}

.panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 16px;
  gap: 12px;
  flex-wrap: wrap;
}

.panel-actions {
  display: flex;
  align-items: center;
  gap: 12px;
}

.panel-title {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 1rem;
  font-weight: 700;
}

.panel-hint {
  font-size: 0.76rem;
  color: var(--text-3);
}

.export-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 12px;
  border-radius: 7px;
  border: 1px solid var(--border);
  background: var(--card);
  color: var(--text-2);
  font-size: 0.78rem;
  transition: all var(--dur) var(--ease);
}

.export-btn:hover {
  color: var(--accent-text);
  border-color: var(--accent);
  background: var(--accent-soft);
}

.panel-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 34px 0;
  color: var(--text-3);
  font-size: 0.9rem;
}

/* ============ 攻击类型分布 ============ */
.type-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(110px, 1fr));
  gap: 10px;
}

.type-cell {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 16px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: var(--bg);
}

.tc-label {
  font-size: 0.82rem;
  color: var(--text-2);
}

.tc-count {
  font-size: 1.2rem;
  font-weight: 750;
}

.tc-t-waf { color: var(--rose); }
.tc-t-auth { color: var(--amber); }
.tc-t-ban { color: var(--rose); }
.tc-t-rate { color: var(--blue); }
.tc-t-spam { color: var(--violet); }
.tc-t-honeypot { color: var(--rose); }

/* ============ 事件日志 ============ */
.event-list {
  display: flex;
  flex-direction: column;
  max-height: 360px;
  overflow-y: auto;
}

.event-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 9px 4px;
  border-bottom: 1px dashed var(--border);
  font-size: 0.86rem;
}

@media (max-width: 820px) {
  .event-row {
    flex-wrap: wrap;
    row-gap: 4px;
  }

  .event-detail {
    max-width: 100%;
  }
}

.event-row:last-child {
  border-bottom: none;
}

.event-type {
  flex-shrink: 0;
  font-size: 0.72rem;
  font-weight: 700;
  padding: 2px 9px;
  border-radius: 5px;
}

/* 事件类型徽标：文字比底色深一档。
   原来两者同色，只有 alpha 差 —— 实测 2.46 / 4.01 / 4.42:1，
   而这是安全日志里最先被扫读的一列（一眼要知道「这是什么类型的事件」）。
   色相保持不变，只压深前景，观感仍是同一颜色的深浅两层。 */
.t-waf { background: color-mix(in srgb, var(--rose) 12%, transparent); color: var(--rose-text); }
.t-auth { background: color-mix(in srgb, var(--amber) 14%, transparent); color: var(--warning-text); }
.t-ban { background: color-mix(in srgb, var(--rose) 16%, transparent); color: var(--rose-text); }
.t-rate { background: color-mix(in srgb, var(--blue) 12%, transparent); color: var(--blue-text); }
.t-spam { background: color-mix(in srgb, var(--violet) 12%, transparent); color: var(--violet-text); }

.event-ip {
  flex-shrink: 0;
  font-family: var(--font-mono);
  font-size: 0.82rem;
}

.event-path {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--text-2);
}

.event-detail {
  color: var(--text-3);
  font-size: 0.78rem;
  flex-shrink: 0;
  max-width: 200px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.event-time {
  flex-shrink: 0;
  color: var(--text-3);
  font-size: 0.76rem;
}

/* ============ 表格 ============ */
.sec-table {
  width: 100%;
}

.fp.mono {
  font-family: var(--font-mono);
  font-size: 0.74rem;
  color: var(--text-2);
  word-break: break-all;
}

/* ============ WAF 防护设置 ============ */
.dirty {
  color: var(--amber);
  font-weight: 600;
}

.cfg-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
  gap: 24px;
}

.cfg-section {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.cfg-title {
  font-size: 0.86rem;
  font-weight: 700;
  color: var(--text);
  margin-bottom: 2px;
}

.cfg-hint {
  font-size: 0.74rem;
  color: var(--text-3);
  line-height: 1.5;
  margin-bottom: 4px;
}

.switch-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 7px 0;
  font-size: 0.84rem;
  color: var(--text-2);
  border-bottom: 1px dashed var(--border);
}

.switch-row:last-child {
  border-bottom: none;
}

.num-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 5px 0;
  font-size: 0.82rem;
  color: var(--text-2);
}

.cfg-tags {
  width: 100%;
}

.cfg-rules,
.cfg-tester {
  margin-top: 20px;
  padding-top: 16px;
  border-top: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.test-row {
  display: flex;
  gap: 10px;
  align-items: stretch;
}

.test-input {
  flex: 1;
}

.test-result {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  padding-top: 4px;
}

.test-hit {
  max-width: 100%;
}
</style>
