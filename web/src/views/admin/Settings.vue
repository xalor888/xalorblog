<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { Save, Mail, Download } from 'lucide-vue-next';
import { toast } from 'vue-sonner';
import { authApi, settingsApi } from '@/api';
import { formatRejectedSettings, isCanceledError } from '@/utils/format';
import XSkeleton from '@/components/ui/XSkeleton.vue';
import XErrorState from '@/components/ui/XErrorState.vue';

const form = ref<Record<string, string>>({
  site_name: '',
  site_desc: '',
  about_content: '',
  home_since_date: '',
  site_url: '',
});
const oldPassword = ref('');
const newPassword = ref('');
const totpEnabled = ref(false);
const saving = ref(false);
const savingPwd = ref(false);
const loading = ref(true);
const error = ref('');

async function save() {
  if (saving.value) return;
  saving.value = true;
  try {
    const res = await settingsApi.save(form.value);
    const rejected = formatRejectedSettings(res?.rejected);
    if (rejected) toast.warning(`部分字段未写入：${rejected}`);
    else toast.success('站点设置已保存');
  } catch { /* handled */ } finally {
    saving.value = false;
  }
}

async function testMail() {
  try {
    await settingsApi.testMail();
    toast.success('测试邮件已发出');
  } catch { /* handled */ }
}

async function exportBackup() {
  try {
    const data = await settingsApi.exportBackup();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `xalor-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch { /* handled */ }
}

async function changePwd() {
  if (savingPwd.value || !oldPassword.value || !newPassword.value) return;
  savingPwd.value = true;
  try {
    await authApi.changePassword({ oldPassword: oldPassword.value, newPassword: newPassword.value });
    oldPassword.value = '';
    newPassword.value = '';
    toast.success('密码已更新');
  } catch { /* handled */ } finally {
    savingPwd.value = false;
  }
}

async function load() {
  loading.value = true;
  error.value = '';
  try {
    const [s, twofa] = await Promise.all([
      settingsApi.get(),
      authApi.twoFaStatus().catch(() => ({ enabled: false })),
    ]);
    for (const k of Object.keys(form.value)) {
      if (k === 'home_since_date') {
        form.value[k] = String(s.home_since_date ?? s.started_at ?? '');
      } else {
        form.value[k] = String(s[k] ?? '');
      }
    }
    totpEnabled.value = Boolean(twofa?.enabled);
  } catch (e) {
    if (isCanceledError(e)) return;
    error.value = (e as Error).message || '站点设置加载失败';
  } finally {
    loading.value = false;
  }
}

onMounted(load);
</script>

<template>
  <div class="space-y-8 max-w-3xl">
    <div class="flex flex-wrap items-center justify-between gap-4">
      <h1 class="font-display text-2xl sm:text-3xl font-normal">站点设置</h1>
      <div class="flex gap-2">
        <button type="button" class="btn-ghost" @click="testMail"><Mail class="w-4 h-4" /> 测试邮件</button>
        <button type="button" class="btn-ghost" @click="exportBackup"><Download class="w-4 h-4" /> 导出备份</button>
      </div>
    </div>

    <XSkeleton v-if="loading" :rows="4" height="58px" />
    <XErrorState v-else-if="error" :message="error" @retry="load" />
    <template v-else>
      <form class="p-6 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper-raised)] space-y-4" @submit.prevent="save">
        <div class="grid sm:grid-cols-2 gap-4">
          <div><label class="field-label" for="st-name">站点名称</label><input id="st-name" v-model="form.site_name" class="field-input" /></div>
          <div><label class="field-label" for="st-date">建站日期</label><input id="st-date" v-model="form.home_since_date" type="date" class="field-input" /></div>
        </div>
        <div><label class="field-label" for="st-desc">站点简介</label><input id="st-desc" v-model="form.site_desc" class="field-input" /></div>
        <div><label class="field-label" for="st-about">关于页面 Markdown</label><textarea id="st-about" v-model="form.about_content" rows="6" class="field-textarea font-mono text-xs" /></div>
        <button type="submit" class="btn-ink" :disabled="saving"><Save class="w-4 h-4" /> {{ saving ? '保存中…' : '保存站点设置' }}</button>
      </form>

      <form class="p-6 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper-raised)] space-y-4" @submit.prevent="changePwd">
        <div class="flex items-center justify-between">
          <h2 class="font-display text-lg font-normal">账号与密码</h2>
          <span class="badge-soft" :class="totpEnabled ? 'badge-ok' : 'badge-warn'">{{ totpEnabled ? '2FA 已启用' : '2FA 未开启' }}</span>
        </div>
        <div class="grid sm:grid-cols-2 gap-4">
          <div><label class="field-label" for="st-old-pwd">原密码</label><input id="st-old-pwd" v-model="oldPassword" type="password" autocomplete="current-password" class="field-input" required /></div>
          <div><label class="field-label" for="st-new-pwd">新密码</label><input id="st-new-pwd" v-model="newPassword" type="password" autocomplete="new-password" class="field-input" minlength="8" required /></div>
        </div>
        <button type="submit" class="btn-ghost" :disabled="savingPwd">{{ savingPwd ? '更新中…' : '更新密码' }}</button>
      </form>
    </template>
  </div>
</template>
