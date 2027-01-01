import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import { authApi } from '@/api';
import {
  clearAdminDrafts,
  clearAuthSession,
  getAuthToken,
  getCachedAuthUser,
  setAuthSession,
  setCachedAuthUser,
} from '@/utils/authSession';

export const useAuthStore = defineStore('auth', () => {
  const token = ref<string>(getAuthToken());
  const user = ref<Record<string, unknown> | null>(getCachedAuthUser());
  const isLoggedIn = computed(() => Boolean(token.value));

  async function login(username: string, password: string, totp?: string) {
    const res = await authApi.login({ username, password, ...(totp ? { totp } : {}) }, { silent: true });
    token.value = res.token;
    user.value = res.user;
    setAuthSession(res.token, res.user);
    return res;
  }

  async function fetchMe() {
    if (!token.value) return null;
    try {
      const me = await authApi.me();
      user.value = me;
      setCachedAuthUser(me);
      return me;
    } catch {
      return null;
    }
  }

  function clearSession() {
    token.value = '';
    user.value = null;
    clearAuthSession();
  }

  async function logout() {
    try {
      if (token.value) await authApi.logout();
    } catch { /* ignore */ }
    clearSession();
    clearAdminDrafts();
  }

  return { token, user, isLoggedIn, login, fetchMe, clearSession, logout };
});
