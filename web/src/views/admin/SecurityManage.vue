<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { Shield, Save } from 'lucide-vue-next';
import { toast } from 'vue-sonner';
import { securityApi } from '@/api';
import { isCanceledError } from '@/utils/format';
import XSkeleton from '@/components/ui/XSkeleton.vue';
import XErrorState from '@/components/ui/XErrorState.vue';

const overview = ref<Record<string, unknown> | null>(null);
const config = ref<Record<string, unknown>>({ wafEnabled: true, wafThreshold: 5, paranoiaLevel: 1 });
const banIp = ref('');
const banMinutes = ref(60);
const loading = ref(true);
const savingCfg = ref(false);
const banning = ref(false);
const error = ref('');

async function load() {
  loading.value = true;
  error.value = '';
  try {
    const [ov, cfg] = await Promise.all([securityApi.overview(), securityApi.getConfig()]);
    overview.value = ov;
    config.value = { ...cfg };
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
      wafEnabled: Boolean(config.value.wafEnabled),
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
    <h1 class="font-display text-2xl sm:text-3xl font-normal flex items-center gap-2"><Shield class="w-6 h-6" /> 安全中心</h1>

    <XSkeleton v-if="loading" :rows="4" height="68px" />
    <XErrorState v-else-if="error" :message="error" @retry="load" />
    <template v-else>
      <div class="p-6 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper-raised)] space-y-4 max-w-2xl">
        <h2 class="font-display text-lg font-normal">WAF 异常评分策略</h2>
        <label class="inline-flex items-center gap-2 text-sm"><input v-model="config.wafEnabled" type="checkbox" /> 启用 WAF 实时拦截</label>
        <div class="grid sm:grid-cols-2 gap-4">
          <div><label class="field-label" for="sec-thr">拦截阈值（默认 5）</label><input id="sec-thr" v-model.number="config.wafThreshold" type="number" min="3" max="20" class="field-input" /></div>
          <div>
            <label class="field-label" for="sec-pl">严格级别（Paranoia Level）</label>
            <select id="sec-pl" v-model.number="config.paranoiaLevel" class="field-select">
              <option :value="1">PL 1（低误杀，推荐）</option>
              <option :value="2">PL 2（中等严格）</option>
              <option :value="3">PL 3（高敏审计）</option>
            </select>
          </div>
        </div>
        <button type="button" class="btn-ink" :disabled="savingCfg" @click="saveCfg"><Save class="w-4 h-4" /> {{ savingCfg ? '保存中…' : '保存策略' }}</button>
      </div>

      <div class="p-6 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper-raised)] space-y-4">
        <h2 class="font-display text-lg font-normal">手动封禁 / 解封</h2>
        <form class="flex flex-wrap gap-3" @submit.prevent="doBan">
          <input v-model="banIp" class="field-input max-w-xs font-mono" placeholder="输入 IPv4 / IPv6 地址" aria-label="封禁 IP" required />
          <input v-model.number="banMinutes" type="number" min="5" max="10080" class="field-input max-w-[120px]" placeholder="分钟" aria-label="封禁分钟数" />
          <button type="submit" class="btn-seal" :disabled="banning">{{ banning ? '封禁中…' : '封禁' }}</button>
        </form>

        <ul v-if="Array.isArray(overview?.bans) && overview.bans.length" class="divide-y divide-[var(--rule)] p-0 m-0 list-none">
          <li v-for="b in overview.bans as Array<any>" :key="b.ip" class="py-3 flex items-center justify-between gap-4 text-sm">
            <div>
              <span class="font-data">{{ b.ip }}</span>
              <span class="ml-3 text-xs text-[var(--ink-muted)]">{{ b.reason }} · 至 {{ b.until }}</span>
            </div>
            <button type="button" class="btn-ghost !py-1 !px-2.5 !text-xs" @click="unban(b.ip)">解封</button>
          </li>
        </ul>
        <p v-else class="text-xs text-[var(--ink-muted)] m-0">当前没有封禁中的 IP。</p>
      </div>
    </template>
  </div>
</template>
