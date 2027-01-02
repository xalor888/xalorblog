<script setup lang="ts">
import { nextTick, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { Sun, Moon, Monitor, Lock, ArrowRight } from 'lucide-vue-next';
import { toast } from 'vue-sonner';
import { useAuthStore } from '@/stores/auth';
import { useThemeStore } from '@/stores/theme';
import { adminHref } from '@/utils/adminPath';
import type { ApiError } from '@/api/client';
import AlluraSignature from '@/components/editorial/AlluraSignature.vue';
import UiButton from '@/components/admin/ui/UiButton.vue';

const router = useRouter();
const auth = useAuthStore();
const theme = useThemeStore();

const username = ref('');
const password = ref('');
const totp = ref('');
const needTotp = ref(false);
const loading = ref(false);
const errMsg = ref('');
const totpInputRef = ref<HTMLInputElement | null>(null);
const sigProgress = ref(0);

onMounted(() => {
  const start = performance.now();
  const dur = 1100;
  const tick = (now: number) => {
    const t = Math.min(1, (now - start) / dur);
    sigProgress.value = t;
    if (t < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
});

async function submit() {
  if (!username.value.trim() || !password.value) {
    errMsg.value = '请输入用户名和密码';
    return;
  }
  loading.value = true;
  errMsg.value = '';
  try {
    await auth.login(username.value.trim(), password.value, needTotp.value ? totp.value.trim() : undefined);
    toast.success('欢迎回来');
    router.replace(adminHref('dashboard'));
  } catch (e) {
    const err = e as ApiError;
    if (err.errorCode === 'TOTP_REQUIRED') {
      needTotp.value = true;
      errMsg.value = '请输入两步验证 6 位动态码';
      await nextTick();
      totpInputRef.value?.focus();
    } else {
      errMsg.value = err.message || '登录失败';
    }
  } finally {
    loading.value = false;
  }
}
</script>

<template>
  <div class="min-h-svh grid lg:grid-cols-12 bg-[var(--paper)] text-[var(--ink)] relative">
    <!-- 右上角主题切换 -->
    <div class="fixed top-5 right-5 z-20">
      <UiButton
        variant="outline"
        size="icon"
        aria-label="切换主题"
        @click="theme.cycleMode()"
      >
        <Sun v-if="theme.mode === 'light'" class="w-4 h-4" />
        <Moon v-else-if="theme.mode === 'dark'" class="w-4 h-4" />
        <Monitor v-else class="w-4 h-4" />
      </UiButton>
    </div>

    <!-- 左侧暗房品牌面板 -->
    <div class="hidden lg:flex lg:col-span-6 relative flex-col justify-between p-14 bg-[#05070a] text-[#f1f3f7] overflow-hidden">
      <div
        aria-hidden="true"
        class="pointer-events-none absolute -top-24 -right-24 w-[420px] h-[420px] rounded-full opacity-20 blur-3xl"
        style="background: radial-gradient(circle, #e27856, transparent 70%);"
      />
      <div
        aria-hidden="true"
        class="pointer-events-none absolute -bottom-28 -left-20 w-[420px] h-[420px] rounded-full opacity-18 blur-3xl"
        style="background: radial-gradient(circle, #3e5b84, transparent 70%);"
      />

      <div class="relative z-10 flex items-center gap-3">
        <img src="/logo.png" alt="Xalor" class="w-9 h-9 rounded-full object-cover ring-1 ring-white/15" />
        <span class="font-data text-xs tracking-widest text-[#8a94a6] uppercase">Console</span>
      </div>

      <div class="relative z-10 max-w-md space-y-6" style="--ink: #f1f3f7; --seal: #e27856;">
        <AlluraSignature :progress="sigProgress" width-class="w-[290px]" />
        <p class="font-editorial text-lg leading-relaxed text-[#b6bfce] m-0">
          写作、手记、项目舞台与安全策略的统一工作台。
        </p>
      </div>

      <div class="relative z-10 flex items-center gap-2 text-xs font-data text-[#788394]">
        <Lock class="w-3.5 h-3.5" />
        <span>PoW · HMAC · TOTP · Anomaly WAF</span>
      </div>
    </div>

    <!-- 右侧登录表单 -->
    <div class="lg:col-span-6 flex items-center justify-center p-6 sm:p-12">
      <form
        class="w-full max-w-[390px] space-y-6"
        @submit.prevent="submit"
      >
        <div class="space-y-2">
          <div class="lg:hidden mb-4">
            <AlluraSignature :progress="1" width-class="w-[150px]" />
          </div>
          <h1 class="font-display text-3xl font-normal tracking-tight text-[var(--ink)]">登录后台</h1>
          <p class="text-sm text-[var(--ink-muted)] m-0">输入管理员账号继续。</p>
        </div>

        <div class="space-y-4">
          <div>
            <label class="field-label" for="login-user">用户名</label>
            <input
              id="login-user"
              v-model="username"
              type="text"
              autocomplete="username"
              class="field-input !h-10"
              placeholder="admin"
              required
            />
          </div>

          <div>
            <label class="field-label" for="login-pass">密码</label>
            <input
              id="login-pass"
              v-model="password"
              type="password"
              autocomplete="current-password"
              class="field-input !h-10"
              placeholder="••••••••"
              required
            />
          </div>

          <div v-if="needTotp">
            <label class="field-label" for="login-totp">两步验证码</label>
            <input
              id="login-totp"
              ref="totpInputRef"
              v-model="totp"
              type="text"
              inputmode="numeric"
              maxlength="6"
              class="field-input !h-10 font-mono tracking-[0.28em] text-center"
              placeholder="000000"
            />
          </div>
        </div>

        <p v-if="errMsg" role="alert" class="text-xs px-3 py-2 rounded-[var(--r-sm)] bg-[var(--danger-soft)] text-[var(--danger)] m-0">
          {{ errMsg }}
        </p>

        <UiButton type="submit" size="lg" class="w-full" :disabled="loading">
          <span>{{ loading ? '验证中…' : needTotp ? '验证并登录' : '进入工作台' }}</span>
          <ArrowRight v-if="!loading" class="w-4 h-4" />
        </UiButton>
      </form>
    </div>
  </div>
</template>
