<script setup lang="ts">
import { onMounted, ref } from 'vue';
import {
  Copy,
  DatabaseBackup,
  Download,
  KeyRound,
  LogOut,
  Mail,
  Save,
  ShieldCheck,
  ShieldOff,
  Upload,
} from 'lucide-vue-next';
import QRCode from 'qrcode';
import { toast } from 'vue-sonner';
import { authApi, settingsApi } from '@/api';
import { askConfirm } from '@/utils/confirm';
import { formatRejectedSettings, formatShortDate, isCanceledError } from '@/utils/format';
import CodeMirrorEditor from '@/components/admin/CodeMirrorEditor.vue';
import UiButton from '@/components/admin/ui/UiButton.vue';
import UiBadge from '@/components/admin/ui/UiBadge.vue';
import UiTabs from '@/components/admin/ui/UiTabs.vue';
import XSkeleton from '@/components/ui/XSkeleton.vue';
import XErrorState from '@/components/ui/XErrorState.vue';

const activeTab = ref('site');
const tabs = [
  { value: 'site', label: '站点信息' },
  { value: 'security', label: '账号安全' },
  { value: 'twofa', label: '两步验证' },
  { value: 'backup', label: '备份与邮件' },
];

const form = ref<Record<string, string>>({
  site_name: '',
  site_desc: '',
  about_content: '',
  home_since_date: '',
  site_url: '',
});

const oldPassword = ref('');
const newPassword = ref('');
const sessions = ref<Array<Record<string, unknown>>>([]);

const totpEnabled = ref(false);
const setupPassword = ref('');
const setupSecret = ref('');
const setupQrUrl = ref('');
const verifyCode = ref('');
const disableCode = ref('');
const twoFaBusy = ref(false);

const saving = ref(false);
const savingPwd = ref(false);
const importing = ref(false);
const testingMail = ref(false);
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
  if (testingMail.value) return;
  testingMail.value = true;
  try {
    await settingsApi.testMail();
    toast.success('测试邮件已发出');
  } catch { /* handled */ } finally {
    testingMail.value = false;
  }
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
    toast.success('备份已下载');
  } catch { /* handled */ }
}

async function onImportBackup(e: Event) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  try {
    const raw = JSON.parse(await file.text()) as Record<string, unknown>;
    if (!(await askConfirm({ title: '导入备份', message: `确认从「${file.name}」恢复站点设置？此操作将覆盖当前同名配置。`, destructive: true }))) {
      return;
    }
    importing.value = true;
    await settingsApi.importBackup(raw);
    toast.success('备份已导入');
    await load();
  } catch {
    toast.error('备份文件解析或导入失败');
  } finally {
    importing.value = false;
    input.value = '';
  }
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

async function revokeSession(jti: string) {
  try {
    await authApi.revokeSession(jti);
    sessions.value = sessions.value.filter((s) => String(s.jti) !== jti);
    toast.success('会话已吊销');
  } catch { /* handled */ }
}

async function logoutAllSessions() {
  if (!(await askConfirm({ title: '登出全部设备', message: '所有已登录会话都将失效，包括当前浏览器。', destructive: true }))) return;
  try {
    await authApi.logoutAll();
    toast.success('已登出所有会话');
  } catch { /* handled */ }
}

async function startTwoFaSetup() {
  if (twoFaBusy.value || !setupPassword.value) return;
  twoFaBusy.value = true;
  try {
    const res = await authApi.twoFaSetup(setupPassword.value);
    setupSecret.value = res.secret;
    setupQrUrl.value = await QRCode.toDataURL(res.otpauth, { width: 196, margin: 1 });
    setupPassword.value = '';
    toast.success('请扫码并输入 6 位验证码完成绑定');
  } catch { /* handled */ } finally {
    twoFaBusy.value = false;
  }
}

async function verifyTwoFa() {
  if (twoFaBusy.value || !verifyCode.value.trim()) return;
  twoFaBusy.value = true;
  try {
    await authApi.twoFaVerify(verifyCode.value.trim());
    totpEnabled.value = true;
    setupSecret.value = '';
    setupQrUrl.value = '';
    verifyCode.value = '';
    toast.success('两步验证已启用');
  } catch { /* handled */ } finally {
    twoFaBusy.value = false;
  }
}

async function disableTwoFa() {
  if (twoFaBusy.value || !disableCode.value.trim()) return;
  twoFaBusy.value = true;
  try {
    await authApi.twoFaDisable(disableCode.value.trim());
    totpEnabled.value = false;
    disableCode.value = '';
    toast.success('两步验证已关闭');
  } catch { /* handled */ } finally {
    twoFaBusy.value = false;
  }
}

async function copySecret() {
  try {
    await navigator.clipboard.writeText(setupSecret.value);
    toast.success('密钥已复制');
  } catch {
    toast.error('复制失败');
  }
}

async function load() {
  loading.value = true;
  error.value = '';
  try {
    const [s, twofa, sess] = await Promise.all([
      settingsApi.get(),
      authApi.twoFaStatus().catch(() => ({ enabled: false })),
      authApi.sessions().catch(() => []),
    ]);
    for (const k of Object.keys(form.value)) {
      if (k === 'home_since_date') {
        form.value[k] = String(s.home_since_date ?? s.started_at ?? '');
      } else {
        form.value[k] = String(s[k] ?? '');
      }
    }
    totpEnabled.value = Boolean(twofa?.enabled);
    sessions.value = Array.isArray(sess) ? sess : [];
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
  <div class="space-y-6 max-w-4xl">
    <div class="flex flex-wrap items-center justify-between gap-4">
      <div class="flex items-center gap-3">
        <h1 class="font-display text-2xl sm:text-3xl font-normal">站点设置</h1>
        <UiBadge v-if="!loading" :variant="totpEnabled ? 'ok' : 'warn'">
          {{ totpEnabled ? '2FA 已启用' : '2FA 未开启' }}
        </UiBadge>
      </div>
    </div>

    <XSkeleton v-if="loading" :rows="4" height="58px" />
    <XErrorState v-else-if="error" :message="error" @retry="load" />
    <template v-else>
      <UiTabs v-model="activeTab" :items="tabs" variant="underline" />

      <!-- 站点信息 -->
      <form v-show="activeTab === 'site'" class="p-6 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper-raised)] space-y-5" @submit.prevent="save">
        <div class="grid sm:grid-cols-2 gap-4">
          <div><label class="field-label" for="st-name">站点名称</label><input id="st-name" v-model="form.site_name" class="field-input" /></div>
          <div><label class="field-label" for="st-date">建站日期</label><input id="st-date" v-model="form.home_since_date" type="date" class="field-input" /></div>
        </div>
        <div><label class="field-label" for="st-desc">站点简介</label><input id="st-desc" v-model="form.site_desc" class="field-input" /></div>
        <div>
          <label class="field-label">关于页面 Markdown</label>
          <CodeMirrorEditor v-model="form.about_content" min-height="280px" placeholder="编写关于页面的内容…" />
        </div>
        <div class="flex justify-end">
          <UiButton type="submit" :disabled="saving">
            <Save class="w-4 h-4" /> {{ saving ? '保存中…' : '保存站点设置' }}
          </UiButton>
        </div>
      </form>

      <!-- 账号安全 -->
      <div v-show="activeTab === 'security'" class="space-y-5">
        <form class="p-6 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper-raised)] space-y-4" @submit.prevent="changePwd">
          <div class="flex items-center gap-2 text-sm font-medium text-[var(--ink-soft)] pb-3 border-b border-[var(--rule)]">
            <KeyRound class="w-4 h-4 text-[var(--ink-muted)]" /> 修改登录密码
          </div>
          <div class="grid sm:grid-cols-2 gap-4">
            <div><label class="field-label" for="st-old-pwd">原密码</label><input id="st-old-pwd" v-model="oldPassword" type="password" autocomplete="current-password" class="field-input" required /></div>
            <div><label class="field-label" for="st-new-pwd">新密码（至少 8 位）</label><input id="st-new-pwd" v-model="newPassword" type="password" autocomplete="new-password" class="field-input" minlength="8" required /></div>
          </div>
          <div class="flex justify-end">
            <UiButton type="submit" variant="outline" :disabled="savingPwd">{{ savingPwd ? '更新中…' : '更新密码' }}</UiButton>
          </div>
        </form>

        <div class="p-6 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper-raised)] space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--rule)]">
            <span class="text-sm font-medium text-[var(--ink-soft)]">活跃会话（{{ sessions.length }}）</span>
            <UiButton v-if="sessions.length > 0" variant="destructive" size="sm" @click="logoutAllSessions">
              <LogOut class="w-3.5 h-3.5" /> 登出全部设备
            </UiButton>
          </div>
          <ul v-if="sessions.length" class="divide-y divide-[var(--rule)] p-0 m-0 list-none">
            <li v-for="s in sessions" :key="String(s.jti)" class="py-3 flex items-center justify-between gap-4 text-sm">
              <div class="min-w-0">
                <div class="font-data text-xs truncate">{{ s.ip || '未知 IP' }} · {{ s.ua || '浏览器会话' }}</div>
                <div class="text-xs text-[var(--ink-muted)] mt-0.5 tabular-nums">{{ formatShortDate(String(s.created_at || s.iat || '')) }}</div>
              </div>
              <UiButton variant="outline" size="sm" @click="revokeSession(String(s.jti))">吊销</UiButton>
            </li>
          </ul>
          <p v-else class="text-xs text-[var(--ink-muted)] m-0">当前仅显示本次登录会话或暂无记录。</p>
        </div>
      </div>

      <!-- 两步验证 -->
      <div v-show="activeTab === 'twofa'" class="p-6 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper-raised)] space-y-5">
        <div class="flex items-center justify-between pb-3 border-b border-[var(--rule)]">
          <div class="flex items-center gap-2 text-sm font-medium text-[var(--ink-soft)]">
            <ShieldCheck v-if="totpEnabled" class="w-4 h-4 text-[var(--ok)]" />
            <ShieldOff v-else class="w-4 h-4 text-[var(--warn)]" />
            TOTP 动态口令验证
          </div>
          <UiBadge :variant="totpEnabled ? 'ok' : 'warn'">{{ totpEnabled ? '已启用' : '未启用' }}</UiBadge>
        </div>

        <template v-if="!totpEnabled">
          <form v-if="!setupQrUrl" class="flex flex-wrap items-end gap-3" @submit.prevent="startTwoFaSetup">
            <div class="flex-1 min-w-[220px] max-w-xs">
              <label class="field-label" for="twofa-pwd">当前密码</label>
              <input id="twofa-pwd" v-model="setupPassword" type="password" autocomplete="current-password" class="field-input" required />
            </div>
            <UiButton type="submit" :disabled="twoFaBusy">{{ twoFaBusy ? '生成中…' : '生成绑定二维码' }}</UiButton>
          </form>

          <div v-else class="grid sm:grid-cols-[auto_1fr] gap-6 items-start">
            <div class="p-3 rounded-[var(--r-md)] border border-[var(--rule)] bg-white inline-block">
              <img :src="setupQrUrl" alt="2FA 二维码" class="w-44 h-44 block" />
            </div>
            <div class="space-y-4">
              <div>
                <div class="field-label">手动密钥</div>
                <div class="flex items-center gap-2">
                  <code class="px-3 py-2 rounded-[var(--r-sm)] bg-[var(--paper-wash)] font-data text-xs break-all">{{ setupSecret }}</code>
                  <UiButton variant="outline" size="icon" aria-label="复制密钥" @click="copySecret"><Copy class="w-3.5 h-3.5" /></UiButton>
                </div>
              </div>
              <form class="flex flex-wrap items-end gap-3" @submit.prevent="verifyTwoFa">
                <div class="w-40">
                  <label class="field-label" for="twofa-code">6 位验证码</label>
                  <input id="twofa-code" v-model="verifyCode" inputmode="numeric" maxlength="6" class="field-input font-data tracking-widest" placeholder="000000" required />
                </div>
                <UiButton type="submit" variant="seal" :disabled="twoFaBusy">{{ twoFaBusy ? '验证中…' : '确认启用' }}</UiButton>
              </form>
            </div>
          </div>
        </template>

        <form v-else class="flex flex-wrap items-end gap-3" @submit.prevent="disableTwoFa">
          <div class="w-44">
            <label class="field-label" for="twofa-disable">输入动态口令关闭 2FA</label>
            <input id="twofa-disable" v-model="disableCode" inputmode="numeric" maxlength="6" class="field-input font-data tracking-widest" placeholder="000000" required />
          </div>
          <UiButton type="submit" variant="destructive" :disabled="twoFaBusy">{{ twoFaBusy ? '关闭中…' : '关闭两步验证' }}</UiButton>
        </form>
      </div>

      <!-- 备份与邮件 -->
      <div v-show="activeTab === 'backup'" class="grid sm:grid-cols-2 gap-5">
        <div class="p-6 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper-raised)] flex flex-col justify-between gap-4">
          <div class="space-y-1.5">
            <div class="flex items-center gap-2 text-sm font-medium text-[var(--ink-soft)]">
              <DatabaseBackup class="w-4 h-4 text-[var(--ink-muted)]" /> JSON 配置备份
            </div>
            <p class="text-xs text-[var(--ink-muted)] m-0 leading-relaxed">导出当前全部站点配置与内容元数据，或从历史 JSON 恢复。</p>
          </div>
          <div class="flex flex-wrap gap-2">
            <UiButton variant="default" size="sm" @click="exportBackup"><Download class="w-3.5 h-3.5" /> 导出备份</UiButton>
            <label class="inline-flex h-8 px-3 items-center gap-1.5 rounded-[var(--r-sm)] border border-[var(--rule-strong)] bg-[var(--paper-raised)] hover:bg-[var(--paper-wash)] text-xs font-medium cursor-pointer transition-colors">
              <Upload class="w-3.5 h-3.5" /> {{ importing ? '导入中…' : '导入备份' }}
              <input type="file" accept="application/json,.json" class="hidden" :disabled="importing" @change="onImportBackup" />
            </label>
          </div>
        </div>

        <div class="p-6 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper-raised)] flex flex-col justify-between gap-4">
          <div class="space-y-1.5">
            <div class="flex items-center gap-2 text-sm font-medium text-[var(--ink-soft)]">
              <Mail class="w-4 h-4 text-[var(--ink-muted)]" /> SMTP 通知测试
            </div>
            <p class="text-xs text-[var(--ink-muted)] m-0 leading-relaxed">向管理员邮箱发送一封测试邮件，检查评论与留言通知通道。</p>
          </div>
          <div>
            <UiButton variant="outline" size="sm" :disabled="testingMail" @click="testMail">
              <Mail class="w-3.5 h-3.5" /> {{ testingMail ? '发送中…' : '发送测试邮件' }}
            </UiButton>
          </div>
        </div>
      </div>
    </template>
  </div>
</template>
