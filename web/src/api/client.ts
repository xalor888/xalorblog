import axios, { type AxiosRequestConfig, type InternalAxiosRequestConfig } from 'axios';
import { toast } from 'vue-sonner';
import { ensurePass, forceRefresh, getTicket } from '@/utils/pass';
import { getFingerprint } from '@/utils/fingerprint';
import { decryptContent } from '@/utils/crypto';
import { getAdminPath, getCachedAdminPath, refreshAdminPath } from '@/utils/adminPath';
import { getAuthToken } from '@/utils/authSession';
import { buildRequestSignature } from '@/utils/requestSignature';

const API_PREFIX = import.meta.env.VITE_API_PREFIX || '/api';

export interface ApiError extends Error {
  status?: number;
  errorCode?: string;
  canceled?: boolean;
}

interface ExtConfig extends InternalAxiosRequestConfig {
  silent?: boolean;
  _abortKey?: string;
  _ticket?: string;
  _retried?: boolean;
  _rawData?: unknown;
}

const client = axios.create({
  baseURL: API_PREFIX,
  timeout: 20_000,
});

const inflightGets = new Map<string, AbortController>();
let seq = 0;

export function cancelInflightGets(reason = 'navigate'): number {
  const n = inflightGets.size;
  for (const ac of inflightGets.values()) {
    try { ac.abort(reason); } catch { /* ignore */ }
  }
  inflightGets.clear();
  return n;
}

const recentToasts = new Map<string, number>();
function toastOnce(kind: 'error' | 'warning', msg: string): void {
  if (!msg) return;
  const now = Date.now();
  if (now - (recentToasts.get(msg) || 0) < 3500) return;
  recentToasts.set(msg, now);
  if (recentToasts.size > 40) {
    for (const [k, t] of recentToasts) {
      if (now - t > 12_000) recentToasts.delete(k);
    }
  }
  if (kind === 'warning') toast.warning(msg);
  else toast.error(msg);
}

client.interceptors.request.use(async (rawConfig) => {
  const config = rawConfig as ExtConfig;
  const method = (config.method || 'get').toLowerCase();
  if (method === 'get' && typeof AbortController !== 'undefined') {
    const ac = new AbortController();
    seq += 1;
    const key = `g${seq}`;
    inflightGets.set(key, ac);
    config.signal = ac.signal;
    config._abortKey = key;
  }

  await ensurePass();
  const fp = await getFingerprint();
  const ticket = getTicket();
  config.headers.set('X-Fp', fp);
  config.headers.set('X-Pass', ticket);
  config._ticket = ticket;

  if (config.data && typeof config.data === 'object' && typeof (config.data as FormData).append !== 'function') {
    config._rawData = config.data;
  }

  const token = getAuthToken();
  if (token) config.headers.set('Authorization', `Bearer ${token}`);

  if (method !== 'head' && method !== 'options') {
    const { ts, sig, nonce } = await buildRequestSignature({
      ticket,
      method,
      url: config.url || '/',
    });
    config.headers.set('X-Timestamp', ts);
    config.headers.set('X-Sig', sig);
    config.headers.set('X-Nonce', nonce);
  }
  return config;
});

client.interceptors.response.use(
  async (response) => {
    const cfg = response.config as ExtConfig;
    if (cfg._abortKey) inflightGets.delete(cfg._abortKey);
    const body = response.data as { code?: number; message?: string; errorCode?: string; data?: unknown };
    if (body && body.code !== 0) {
      if (!cfg.silent) toastOnce('error', body.message || '请求失败');
      const err: ApiError = new Error(body.message || '请求失败');
      err.errorCode = body.errorCode;
      return Promise.reject(err);
    }
    const data = body?.data as Record<string, unknown> | undefined;
    if (data && typeof data === 'object' && !Array.isArray(data) && data.content_enc && typeof data.content === 'string') {
      const plain = await decryptContent(data.content, cfg._ticket, String(data.content_key || data.slug || ''));
      data.content = plain;
      data.content_enc = false;
      data.content_decrypt_failed = !plain;
    }
    return data as never;
  },
  async (error) => {
    const cfg = error.config as ExtConfig | undefined;
    if (cfg?._abortKey) inflightGets.delete(cfg._abortKey);

    if (error.code === 'ERR_CANCELED' || error.name === 'CanceledError') {
      const canceled: ApiError = new Error('请求已取消');
      canceled.canceled = true;
      return Promise.reject(canceled);
    }

    const status: number | undefined = error.response?.status;
    const resData = error.response?.data as { message?: string; errorCode?: string } | undefined;
    const message = resData?.message || error.message || '网络错误';
    const errorCode = resData?.errorCode;

    if (status === 401) {
      try {
        const { useAuthStore } = await import('@/stores/auth');
        useAuthStore().clearSession();
      } catch { /* ignore */ }
      let key = getCachedAdminPath();
      if (!key) key = await getAdminPath();
      const onLogin = key && location.hash.includes(`/${key}/login`);
      if (!cfg?.silent) toastOnce('error', message || '请先登录');
      if (key && !onLogin) location.hash = `#/${key}/login`;
    } else if (
      status === 403 &&
      cfg &&
      !cfg._retried &&
      (errorCode === 'TICKET_INVALID' || errorCode === 'SIG_INVALID' || /访问被拒绝|通行证/.test(message))
    ) {
      try {
        await forceRefresh();
        cfg._retried = true;
        if (cfg._rawData !== undefined) cfg.data = cfg._rawData;
        return await client(cfg);
      } catch {
        toastOnce('error', '安全通道失效，请刷新页面');
      }
    } else if (status === 404 && cfg && !cfg._retried && getCachedAdminPath() && cfg.url?.includes(`/${getCachedAdminPath()}/`)) {
      const oldKey = getCachedAdminPath();
      await refreshAdminPath();
      const newKey = getCachedAdminPath();
      if (newKey && newKey !== oldKey) {
        cfg._retried = true;
        cfg.url = cfg.url.replace(new RegExp(`^/${oldKey}/`), `/${newKey}/`);
        if (cfg._rawData !== undefined) cfg.data = cfg._rawData;
        return await client(cfg);
      }
    } else if (status === 429) {
      if (!cfg?.silent) toastOnce('warning', message || '操作过于频繁，请稍后再试');
    } else if (!cfg?.silent) {
      toastOnce('error', message);
    }

    const wrapped: ApiError = new Error(message);
    wrapped.status = status;
    wrapped.errorCode = errorCode;
    return Promise.reject(wrapped);
  },
);

export type ReqCfg = AxiosRequestConfig & { silent?: boolean };
export default client;
