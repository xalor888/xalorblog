<script setup lang="ts">
import { nextTick, ref } from 'vue';
import { useRouter } from 'vue-router';
import { toast } from 'vue-sonner';
import { useAuthStore } from '@/stores/auth';
import { adminHref } from '@/utils/adminPath';
import type { ApiError } from '@/api/client';

const router = useRouter();
const auth = useAuthStore();

const username = ref('');
const password = ref('');
const totp = ref('');
const needTotp = ref(false);
const loading = ref(false);
const errMsg = ref('');
const totpRef = ref<HTMLInputElement | null>(null);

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
      totpRef.value?.focus();
    } else {
      errMsg.value = err.message || '登录失败';
    }
  } finally {
    loading.value = false;
  }
}
</script>

<template>
  <div class="min-h-svh flex items-center justify-center px-5 py-12 bg-[var(--paper)]">
    <form
      class="w-full max-w-[380px] p-8 rounded-[var(--r-lg)] bg-[var(--paper-raised)] border border-[var(--rule)] shadow-[var(--shadow-sheet)] space-y-5"
      @submit.prevent="submit"
    >
      <div class="text-center">
        <img src="/logo-256.webp" alt="Xalor" class="w-12 h-12 rounded-full mx-auto mb-3 object-cover" />
        <h1 class="font-display text-2xl font-normal text-[var(--ink)]">管理后台</h1>
      </div>

      <div>
        <label class="field-label" for="login-user">用户名</label>
        <input id="login-user" v-model="username" type="text" autocomplete="username" class="field-input" required />
      </div>

      <div>
        <label class="field-label" for="login-pass">密码</label>
        <input id="login-pass" v-model="password" type="password" autocomplete="current-password" class="field-input" required />
      </div>

      <div v-if="needTotp">
        <label class="field-label" for="login-totp">两步验证码</label>
        <input
          id="login-totp"
          ref="totpRef"
          v-model="totp"
          type="text"
          inputmode="numeric"
          autocomplete="one-time-code"
          maxlength="6"
          class="field-input font-mono tracking-widest text-center"
          placeholder="000000"
        />
      </div>

      <p v-if="errMsg" role="alert" class="text-xs text-[var(--danger)] m-0">{{ errMsg }}</p>

      <button type="submit" class="btn-ink w-full" :disabled="loading">
        {{ loading ? '验证中…' : needTotp ? '验证并登录' : '登录' }}
      </button>
    </form>
  </div>
</template>
