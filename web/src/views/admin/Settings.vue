<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { Save, Mail, Download } from 'lucide-vue-next';
import { toast } from 'vue-sonner';
import { authApi, settingsApi } from '@/api';

const form = ref<Record<string, string>>({
  site_name: '',
  site_desc: '',
  about_content: '',
  started_at: '',
  site_url: '',
});
const oldPassword = ref('');
const newPassword = ref('');
const totpEnabled = ref(false);
const saving = ref(false);

async function save() {
  saving.value = true;
  try {
    const res = await settingsApi.save(form.value);
    if (res?.rejected?.length) toast.warning(`部分字段未写入：${res.rejected.join(', ')}`);
    else toast.success('站点设置已保存');
  } finally {
    saving.value = false;
  }
}

async function testMail() {
  await settingsApi.testMail();
  toast.success('测试邮件已发出');
}

async function exportBackup() {
  const data = await settingsApi.exportBackup();
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `xalor-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
}

async function changePwd() {
  if (!oldPassword.value || !newPassword.value) return;
  await authApi.changePassword({ oldPassword: oldPassword.value, newPassword: newPassword.value });
  oldPassword.value = '';
  newPassword.value = '';
  toast.success('密码已更新');
}

onMounted(async () => {
  const [s, twofa] = await Promise.all([
    settingsApi.get(),
    authApi.twoFaStatus().catch(() => ({ enabled: false })),
  ]);
  for (const k of Object.keys(form.value)) form.value[k] = String(s[k] ?? '');
  totpEnabled.value = Boolean(twofa?.enabled);
});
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

    <form class="p-6 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper-raised)] space-y-4" @submit.prevent="save">
      <div class="grid sm:grid-cols-2 gap-4">
        <div><label class="field-label">站点名称</label><input v-model="form.site_name" class="field-input" /></div>
        <div><label class="field-label">建站日期</label><input v-model="form.started_at" type="date" class="field-input" /></div>
      </div>
      <div><label class="field-label">站点简介</label><input v-model="form.site_desc" class="field-input" /></div>
      <div><label class="field-label">关于页面 Markdown</label><textarea v-model="form.about_content" rows="6" class="field-textarea font-mono text-xs" /></div>
      <button type="submit" class="btn-ink" :disabled="saving"><Save class="w-4 h-4" /> 保存站点设置</button>
    </form>

    <form class="p-6 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper-raised)] space-y-4" @submit.prevent="changePwd">
      <div class="flex items-center justify-between">
        <h2 class="font-display text-lg font-normal">账号与密码</h2>
        <span class="badge-soft" :class="totpEnabled ? 'badge-ok' : 'badge-warn'">{{ totpEnabled ? '2FA 已启用' : '2FA 未开启' }}</span>
      </div>
      <div class="grid sm:grid-cols-2 gap-4">
        <div><label class="field-label">原密码</label><input v-model="oldPassword" type="password" class="field-input" required /></div>
        <div><label class="field-label">新密码</label><input v-model="newPassword" type="password" class="field-input" minlength="8" required /></div>
      </div>
      <button type="submit" class="btn-ghost">更新密码</button>
    </form>
  </div>
</template>
