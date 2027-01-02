<script setup lang="ts">
import { computed, h, onMounted, ref } from 'vue';
import type { ColumnDef } from '@tanstack/vue-table';
import { Ban, Save, Shield, ShieldAlert, Unlock } from 'lucide-vue-next';
import { toast } from 'vue-sonner';
import { securityApi } from '@/api';
import { formatShortDate, isCanceledError } from '@/utils/format';
import DataTable from '@/components/admin/ui/DataTable.vue';
import UiButton from '@/components/admin/ui/UiButton.vue';
import UiBadge from '@/components/admin/ui/UiBadge.vue';
import UiSelect from '@/components/admin/ui/UiSelect.vue';
import UiSwitch from '@/components/admin/ui/UiSwitch.vue';
import UiTabs from '@/components/admin/ui/UiTabs.vue';
import XSkeleton from '@/components/ui/XSkeleton.vue';
import XErrorState from '@/components/ui/XErrorState.vue';

interface BanRow {
  ip: string;
  reason?: string;
  until?: string;
}

interface AuditItem {
  id?: string | number;
  time?: string;
  created_at?: string;
  ip?: string;
  rule?: string;
  action?: string;
  path?: string;
  score?: number;
}

const activeTab = ref('waf');
const overview = ref<Record<string, unknown> | null>(null);
const auditRows = ref<AuditItem[]>([]);
const config = ref<{ wafEnabled: boolean; wafThreshold: number; paranoiaLevel: string }>({
  wafEnabled: true,
  wafThreshold: 5,
  paranoiaLevel: '1',
});

const banIp = ref('');
const banMinutes = ref(60);
const loading = ref(true);
const savingCfg = ref(false);
const banning = ref(false);
const error = ref('');

const plOptions = [
  { value: '1', label: 'PL 1（低误杀，推荐）' },
  { value: '2', label: 'PL 2（中等严格）' },
  { value: '3', label: 'PL 3（高敏审计）' },
];

const bans = computed<BanRow[]>(() =>
  Array.isArray(overview.value?.bans) ? (overview.value!.bans as BanRow[]) : [],
);

const tabs = computed(() => [
  { value: 'waf', label: 'WAF 策略' },
  { value: 'bans', label: 'IP 封禁', count: bans.value.length },
  { value: 'audit', label: '安全审计', count: auditRows.value.length },
]);

const banColumns: ColumnDef<BanRow, any>[] = [
  {
    accessorKey: 'ip',
    header: 'IP 地址',
    cell: ({ row }) => h('span', { class: 'font-data text-xs font-medium' }, row.original.ip),
  },
  {
    accessorKey: 'reason',
    header: '封禁原因',
    cell: ({ row }) => h('span', { class: 'text-xs text-[var(--ink-soft)]' }, row.original.reason || '—'),
  },
  {
    accessorKey: 'until',
    header: '到期时间',
    cell: ({ row }) => h('span', { class: 'font-data text-xs text-[var(--ink-muted)] tabular-nums' }, row.original.until || '—'),
  },
  {
    id: 'actions',
    header: '操作',
    enableSorting: false,
    meta: { align: 'right' },
    cell: ({ row }) =>
      h(
        UiButton,
        { variant: 'outline', size: 'sm', onClick: () => void unban(row.original.ip) },
        { default: () => [h(Unlock, { class: 'w-3.5 h-3.5' }), ' 解封'] },
      ),
  },
];

const auditColumns: ColumnDef<AuditItem, any>[] = [
  {
    id: 'time',
    header: '时间',
    accessorFn: (r) => r.time || r.created_at || '',
    cell: ({ row }) =>
      h('span', { class: 'font-data text-xs text-[var(--ink-muted)] tabular-nums' }, formatShortDate(row.original.time || row.original.created_at || '') || '—'),
  },
  {
    accessorKey: 'ip',
    header: '来源 IP',
    cell: ({ row }) => h('span', { class: 'font-data text-xs' }, row.original.ip || '—'),
  },
  {
    accessorKey: 'path',
    header: '请求路径',
    cell: ({ row }) => h('span', { class: 'font-mono text-xs text-[var(--ink-soft)] truncate block max-w-[260px]' }, row.original.path || '—'),
  },
  {
    accessorKey: 'rule',
    header: '命中规则',
    cell: ({ row }) => h(UiBadge, { variant: 'warn' }, { default: () => row.original.rule || row.original.action || 'WAF' }),
  },
  {
    accessorKey: 'score',
    header: '评分',
    cell: ({ row }) => h('span', { class: 'font-data text-xs tabular-nums' }, String(row.original.score ?? '—')),
  },
];

async function load() {
  loading.value = true;
  error.value = '';
  try {
    const [ov, cfg, aud] = await Promise.all([
      securityApi.overview(),
      securityApi.getConfig(),
      securityApi.audit().catch(() => ({})),
    ]);
    overview.value = ov;
    config.value = {
      wafEnabled: Boolean(cfg.wafEnabled ?? true),
      wafThreshold: Number(cfg.wafThreshold) || 5,
      paranoiaLevel: String(cfg.paranoiaLevel || 1),
    };
    const rawAudit = (aud as Record<string, unknown>)?.items ?? (aud as Record<string, unknown>)?.events ?? (aud as Record<string, unknown>)?.logs ?? [];
    auditRows.value = Array.isArray(rawAudit) ? (rawAudit as AuditItem[]) : [];
  } catch (e) {
    if (isCanceledError(e)) return;
    error.value = (e as Error).message || '安全中心数据读取失败';
  } finally {
    loading.value = false;
  }
}

async function saveCfg() {
  if (savingCfg.value) return;
  savingCfg.value = true;
  try {
    await securityApi.saveConfig({
      wafEnabled: config.value.wafEnabled,
      wafThreshold: Math.min(20, Math.max(3, Number(config.value.wafThreshold) || 5)),
      paranoiaLevel: Number(config.value.paranoiaLevel) || 1,
    });
    toast.success('安全策略已更新');
  } catch { /* handled */ } finally {
    savingCfg.value = false;
  }
}

async function doBan() {
  if (banning.value || !banIp.value.trim()) return;
  banning.value = true;
  try {
    const mins = Math.min(10080, Math.max(5, Number(banMinutes.value) || 60));
    await securityApi.ban(banIp.value.trim(), mins, '后台手动封禁');
    banIp.value = '';
    toast.success('已封禁 IP');
    await load();
  } catch { /* handled */ } finally {
    banning.value = false;
  }
}

async function unban(ip: string) {
  try {
    await securityApi.unban(ip);
    toast.success('已解封');
    await load();
  } catch { /* handled */ }
}

onMounted(load);
</script>

<template>
  <div class="space-y-6">
    <div class="flex flex-wrap items-center justify-between gap-4">
      <div class="flex items-center gap-3">
        <Shield class="w-6 h-6 text-[var(--ink-soft)]" />
        <h1 class="font-display text-2xl sm:text-3xl font-normal">安全中心</h1>
        <UiBadge v-if="!loading && !error" :variant="config.wafEnabled ? 'ok' : 'danger'">
          {{ config.wafEnabled ? 'WAF 运行中' : 'WAF 已停用' }}
        </UiBadge>
      </div>
    </div>

    <XSkeleton v-if="loading" :rows="4" height="68px" />
    <XErrorState v-else-if="error" :message="error" @retry="load" />
    <template v-else>
      <UiTabs v-model="activeTab" :items="tabs" variant="underline" />

      <!-- WAF 策略 -->
      <section v-show="activeTab === 'waf'" class="p-6 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper-raised)] space-y-6 max-w-2xl">
        <div class="flex items-center justify-between gap-4 pb-4 border-b border-[var(--rule)]">
          <div>
            <div class="text-sm font-medium">实时异常评分拦截</div>
            <div class="text-xs text-[var(--ink-muted)] mt-1 font-data">Paranoia Level {{ config.paranoiaLevel }} · 阈值 {{ config.wafThreshold }}</div>
          </div>
          <UiSwitch v-model="config.wafEnabled" aria-label="启用 WAF 实时拦截" />
        </div>

        <div class="grid sm:grid-cols-2 gap-5">
          <div>
            <label class="field-label" for="sec-thr">拦截阈值（3 – 20）</label>
            <input id="sec-thr" v-model.number="config.wafThreshold" type="number" min="3" max="20" class="field-input tabular-nums" />
          </div>
          <div>
            <label class="field-label">严格级别</label>
            <UiSelect v-model="config.paranoiaLevel" :options="plOptions" aria-label="严格级别" />
          </div>
        </div>

        <div class="flex justify-end pt-2">
          <UiButton :disabled="savingCfg" @click="saveCfg">
            <Save class="w-4 h-4" /> {{ savingCfg ? '保存中…' : '保存策略' }}
          </UiButton>
        </div>
      </section>

      <!-- IP 封禁 -->
      <section v-show="activeTab === 'bans'" class="space-y-4">
        <form class="flex flex-wrap items-end gap-3 p-5 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper-raised)]" @submit.prevent="doBan">
          <div class="flex-1 min-w-[210px] max-w-xs">
            <label class="field-label" for="ban-ip">IPv4 / IPv6 地址</label>
            <input id="ban-ip" v-model="banIp" class="field-input font-mono text-xs" placeholder="203.0.113.42" required />
          </div>
          <div class="w-28">
            <label class="field-label" for="ban-min">封禁分钟</label>
            <input id="ban-min" v-model.number="banMinutes" type="number" min="5" max="10080" class="field-input tabular-nums" />
          </div>
          <UiButton type="submit" variant="seal" :disabled="banning">
            <Ban class="w-4 h-4" /> {{ banning ? '封禁中…' : '立即封禁' }}
          </UiButton>
        </form>

        <DataTable
          :data="bans"
          :columns="banColumns"
          row-id-key="ip"
          searchable
          search-placeholder="筛选封禁 IP…"
          empty-text="当前没有封禁中的 IP"
        />
      </section>

      <!-- 安全审计 -->
      <section v-show="activeTab === 'audit'" class="space-y-3">
        <div v-if="!auditRows.length" class="p-8 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper-raised)] text-center text-sm text-[var(--ink-muted)] flex flex-col items-center gap-2">
          <ShieldAlert class="w-5 h-5 opacity-55" />
          <span>近期无异常拦截事件</span>
        </div>
        <DataTable
          v-else
          :data="auditRows"
          :columns="auditColumns"
          searchable
          search-placeholder="筛选 IP / 路径 / 规则…"
          empty-text="暂无审计记录"
        />
      </section>
    </template>
  </div>
</template>
