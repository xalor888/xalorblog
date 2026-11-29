import axios from 'axios';
import { ElMessage } from 'element-plus';
import { ensurePass, getTicket, forceRefresh } from '@/utils/pass';
import { getFingerprint } from '@/utils/fingerprint';
import { decryptContent } from '@/utils/crypto';
import { getCachedAdminPath, getAdminPath, refreshAdminPath } from '@/utils/adminPath';
import { getAuthToken } from '@/utils/authSession';
import { buildRequestSignature } from '@/utils/requestSignature';

// 接口前缀与后端一致（生产可改为随机字符串，前端同环境变量注入）
const API_PREFIX = import.meta.env.VITE_API_PREFIX || '/api';

const request = axios.create({
  baseURL: API_PREFIX,
  timeout: 20000,
});

/**
 * 在途 GET 的取消能力。
 *
 * 为什么需要：切路由（或连点两个分类）时，前一个页面的请求还在路上，
 * 它的响应回来后会**覆盖**新页面的列表状态 —— 用户看到的是上一页的内容配上新标题，
 * 或列表闪烁两次。这类问题在慢网络/大分页时最明显，而本地开发几乎看不到。
 *
 * 只取消 GET：写请求一旦发出必须走完（取消会产生「服务端已写入但前端不知道」的
 * 半成功状态，比重复提交更难处理）。
 *
 * 取消是**静默**的：被取消的请求不弹 toast、不重试、不触发 401 跳转。
 */
const inflightGets = new Map();
let cancelSeq = 0;

function registerAbort(config) {
  const method = (config.method || 'get').toLowerCase();
  if (method !== 'get') return;
  if (typeof AbortController === 'undefined') return;
  const ac = new AbortController();
  cancelSeq += 1;
  const key = `g${cancelSeq}`;
  inflightGets.set(key, ac);
  config.signal = ac.signal;
  config._abortKey = key;
}

function releaseAbort(config) {
  if (config && config._abortKey) inflightGets.delete(config._abortKey);
}

/** 取消所有在途 GET（路由切换 / 手动刷新列表时调用）。返回取消的数量。 */
export function cancelInflightGets(reason = 'navigate') {
  const n = inflightGets.size;
  for (const ac of inflightGets.values()) {
    try { ac.abort(reason); } catch (e) { /* 忽略：浏览器差异 */ }
  }
  inflightGets.clear();
  return n;
}

/** 请求签名：X-Sig = HMAC(key=ticket, method|path|ts|bodyHash|jti|nonce)
 *  唯一实现在 utils/requestSignature.js（与 signedFetch 共用同一份，
 *  别再在本文件里抄第二份 —— 抄两份的结果是口径悄悄分叉、整站 403）。
 *  axios 侧 config.url 相对 baseURL，本身不含 /api 前缀 → stripApiPrefix: false */
function signRequest(config) {
  return buildRequestSignature({
    ticket: getTicket(),
    method: config.method,
    url: config.url,
    data: config.data,
  });
}

// 请求拦截：附加票据 + 指纹 + JWT + 时间戳 + 签名
request.interceptors.request.use(async (config) => {
  registerAbort(config);
  await ensurePass();
  const fp = await getFingerprint();
  config.headers['X-Fp'] = fp;
  config.headers['X-Pass'] = getTicket();
  // 记录本次请求所用的票据：正文加密与请求时的票据绑定 ——
  // 若请求在途期间票据被 8 分钟自动续期替换，响应到达时 getTicket()
  // 已指向新票据，直接解密会因密钥不匹配而失败（正文渲染为空）
  config._ticket = getTicket();
  /**
   * 留一份「未被 axios 加工过」的原始 body，供重试时还原。
   *
   * ⚠ 这是一个必须记录的坑：axios 的 dispatchRequest 会**原地**把
   * `config.data` 换成序列化后的字符串（`config.data = transformData(...)`）。
   * 我们签名时算的是 `sha256(JSON.stringify(config.data))`，而服务端算的是
   * `sha256(JSON.stringify(req.body))`（已解析的对象）。首次请求两者一致，
   * 但响应拦截器里重试用的正是**同一个 config 对象** —— 此时 `config.data`
   * 已经是字符串 `'{"title":"t"}'`，再 `JSON.stringify` 一次会变成
   * `'"{\\"title\\":\\"t\\"}"'`（多包了一层引号并转义），哈希与服务端永久对不上。
   *
   * 后果：票据过期 / 后台秘钥路径变更后，**所有写请求的重试都必然 403**
   * （GET 无 body 所以不受影响，问题只在写操作上，极难与「网络抖动」区分）。
   *
   * 补充：签名实现抽到 utils/requestSignature.js 之后，字符串 body 按**原样**
   * 参与哈希，上面那条「再 stringify 一次」的路径本身已不再发生。这份
   * `_rawData` 仍然保留 —— 它保证重试发出的 body 与首次逐字节相同，
   * 不依赖 axios 各版本对字符串 body 的处理细节。
   */
  if (config.data && typeof config.data === 'object' && typeof config.data.append !== 'function') {
    config._rawData = config.data;
  }
  // JWT 认证头：后台接口依赖它通过 authRequired
  const token = getAuthToken();
  if (token) config.headers['Authorization'] = `Bearer ${token}`;
  const method = (config.method || 'get').toLowerCase();
  if (method !== 'head' && method !== 'options') {
    const { ts, sig, nonce } = await signRequest(config);
    config.headers['X-Timestamp'] = ts;
    config.headers['X-Sig'] = sig;
    config.headers['X-Nonce'] = nonce;
  }
  return config;
});

/**
 * 重试前把 body 还原成「未序列化的对象」。
 *
 * 见请求拦截器里 `_rawData` 的注释：axios 会把 config.data 原地替换成字符串，
 * 而我们的签名算的是 `JSON.stringify(config.data)`。若直接拿这个被加工过的
 * config 重试，字符串会被再 stringify 一次（多一层引号 + 转义），
 * 哈希与服务端永久不一致 —— 写请求的重试 100% 拿 403。
 *
 * 只处理「原本是普通对象」的请求；FormData / URLSearchParams / 字符串
 * 都不该被改写（前者不能序列化，后两者本来就是 body 本身）。
 */
function restoreRawBody(cfg) {
  if (cfg && cfg._rawData !== undefined) cfg.data = cfg._rawData;
  return cfg;
}

// 响应拦截：统一错误处理 + 正文解密
//
// 同一文案的提示在短时间内只弹一次：锁屏唤醒 / 票据过期瞬间，往往并发失败一串
// 相同请求（典型：3 个 seed 一起 429），会瞬间叠出好几条一模一样的 toast 且
// 都没有关闭钮——看起来像「一个关不掉的弹窗」。这里统一去重 + 给关闭钮。
const recentToasts = new Map(); // message -> 上次弹出时间戳
// toast 顶部偏移：导航是浮起的玻璃条（top 12 + 最高 72px），默认的 top:16 会跟它叠在一起。
// 统一把 toast 压到导航之下，避免提示条嵌进导航里、看着像「粘在顶栏上的弹窗」。
const TOAST_OFFSET = 96;
function toastOnce(kind, message) {
  if (!message) return;
  const now = Date.now();
  if (now - (recentToasts.get(message) || 0) < 4000) return;
  recentToasts.set(message, now);
  // 防长时间运行缓慢涨内存
  if (recentToasts.size > 50) {
    for (const [k, t] of recentToasts) {
      if (now - t > 15000) recentToasts.delete(k);
    }
  }
  ElMessage({ type: kind, message, showClose: true, offset: TOAST_OFFSET });
}

request.interceptors.response.use(
  async (response) => {
    releaseAbort(response.config);
    const res = response.data;
    if (res.code !== 0) {
      if (!response.config?.silent) toastOnce('error', res.message || '请求失败');
      return Promise.reject(new Error(res.message || '请求失败'));
    }
    // 解密加密正文（用请求时的票据，防在途续期导致密钥不匹配）
    let data = res.data;
    if (data && data.content_enc && typeof data.content === 'string') {
      try {
        const plain = await decryptContent(
          data.content,
          response.config?._ticket,
          data.content_key || data.slug || '',
        );
        data.content = plain;
        data.content_enc = false;
        data.content_decrypt_failed = !plain;
      } catch (e) {
        data.content = '';
        data.content_enc = false;
        data.content_decrypt_failed = true;
      }
    }
    // 若 data 为纯对象且服务端附带了 message，挂载 _message 便于调用方展示服务端反馈
    if (data && typeof data === 'object' && !Array.isArray(data) && res.message && !('message' in data)) {
      data.message = res.message;
    }
    return data;
  },
  async (error) => {
    releaseAbort(error.config);
    // 被主动取消的 GET：静默失败（不 toast、不重试、不跳转）。
    // 用 code 判断而非 message —— 各浏览器取消原因文案不同。
    if (error.code === 'ERR_CANCELED' || error.name === 'CanceledError') {
      const canceled = new Error('请求已取消');
      canceled.canceled = true;
      return Promise.reject(canceled);
    }
    const status = error.response?.status;
    const message = error.response?.data?.message || error.message || '网络错误';
    const isGateError = status === 403 && /通行证|访问被拒绝|安全通道|请求来源不匹配|通行证校验失败|需要重新验证/.test(message);
    if (status === 401) {
      // 已在登录页（如密码/验证码错误）：直接提示，不跳转
      const cached = getCachedAdminPath();
      const onLoginPage = cached && location.hash.includes(`/${cached}/login`);
      // 同步清空 Pinia store（防 isLoggedIn 残留 true 显示已登录状态）；
      // 动态 import 避免 api ↔ store 循环依赖
      try {
        const { useAuthStore } = await import('@/stores/auth');
        useAuthStore().clearSession();
      } catch (e) { /* 忽略 */ }
      if (!cached) {
        try {
          await getAdminPath();
        } catch (e) { /* 忽略 */ }
      }
      const key = getCachedAdminPath();
      // silent：调用方自己解释错误（登录页的「请输入两步验证码」不是错误提示）
      const quiet = error.config?.silent === true;
      if (onLoginPage || !key) {
        if (!quiet) toastOnce('error', message || '请先登录');
      } else if (!location.hash.includes(`/${key}/login`)) {
        if (!quiet) toastOnce('error', message || '请先登录');
        location.hash = `#/${key}/login`;
      }
    } else if (isGateError) {
      // 票据失效：强制重新建立安全通道后重试一次
      try {
        await forceRefresh();
        const cfg = error.config;
        if (cfg && !cfg._retried) {
          cfg._retried = true;
          return request(restoreRawBody(cfg));
        }
      } catch (e) {
        toastOnce('error', '安全通道失效，请刷新页面');
      }
    } else if (
      status === 404 &&
      getCachedAdminPath() &&
      error.config?.url?.includes(`/${getCachedAdminPath()}/`)
    ) {
      // 后台秘钥路径失效（服务端更换了 JWT_SECRET / ADMIN_PATH）：
      // 刷新路径后重试一次
      try {
        const cfg = error.config;
        const oldKey = getCachedAdminPath();
        await refreshAdminPath();
        const newKey = getCachedAdminPath();
        if (cfg && !cfg._retried && newKey && newKey !== oldKey) {
          cfg._retried = true;
          cfg.url = cfg.url.replace(new RegExp(`^/${oldKey}/`), `/${newKey}/`);
          return request(restoreRawBody(cfg));
        }
      } catch (e) { /* 忽略 */ }
    } else if (status === 429) {
      // 限流（防刷/读取频率上限）：非错误语义，用 warning 提示避免误报。
      // 关键：后台静默请求（如 seed 预热）的 429 不该打扰用户。
      if (!error.config?.silent) toastOnce('warning', message || '操作过于频繁，请稍后再试');
    } else if (status === 403 && error.response?.headers?.['retry-after']) {
      // IP 被自动封禁：给出剩余时间（Retry-After 秒数），可操作提示替代通用错误
      const remain = Math.ceil(Number(error.response.headers['retry-after']) / 60);
      toastOnce('warning', `访问被拒绝：该 IP 因异常行为被临时封禁，约 ${remain} 分钟后自动解除`);
    } else if (!error.config?.silent) {
      toastOnce('error', message);
    }
    return Promise.reject(error);
  }
);

/* ============ 后台接口辅助：拼入秘钥路径 ============
 * 全部管理接口（写操作 + 管理列表）都挂在 /api/<秘钥路径>/ 之下，
 * 与前台接口完全隔离，公共前缀下探测不到任何后台路由 */
function adminUrl(path) {
  const key = getCachedAdminPath();
  return key ? `/${key}${path}` : '';
}

function adminGet(path, params) {
  const url = adminUrl(path);
  if (!url) return Promise.reject(new Error('后台路径未加载'));
  return request.get(url, { params });
}

function adminPost(path, data, config) {
  const url = adminUrl(path);
  if (!url) return Promise.reject(new Error('后台路径未加载'));
  return request.post(url, data, config);
}

function adminPut(path, data) {
  const url = adminUrl(path);
  if (!url) return Promise.reject(new Error('后台路径未加载'));
  return request.put(url, data);
}

function adminDelete(path, config) {
  const url = adminUrl(path);
  if (!url) return Promise.reject(new Error('后台路径未加载'));
  return request.delete(url, config);
}

export default request;

/* ============ 业务 API ============ */

export const authApi = {
  /**
   * `silent`：登录页自己处理全部错误文案 —— 密码错误要弹提示，
   * 而「请输入两步验证码」不该被当成错误 toast（那只是流程的下一步）。
   * 交给拦截器统一 toast 会把这两种情况混在一起。
   */
  login: (data, config) => request.post('/auth/login', data, config),
  me: () => request.get('/auth/me'),
  changePassword: (data) => request.put('/auth/password', data),
  sessions: () => request.get('/auth/sessions'),
  revokeSession: (jti) => request.delete(`/auth/sessions/${jti}`),
  logout: () => request.post('/auth/logout'),
  logoutAll: () => request.post('/auth/logout-all'),
  // 两步验证（TOTP）
  twoFaStatus: () => request.get('/auth/2fa/status'),
  twoFaSetup: (password) => request.post('/auth/2fa/setup', { password }),
  twoFaVerify: (code) => request.post('/auth/2fa/verify', { code }),
  twoFaDisable: (code) => request.post('/auth/2fa/disable', { code }),
};

export const articleApi = {
  list: (params) => request.get('/articles', { params }),
  detail: (slug) => request.get(`/articles/slug/${slug}`),
  random: () => request.get('/articles/random'),
  archive: () => request.get('/articles/archive'),
  neighbors: (id) => request.get(`/articles/neighbors/${id}`),
  related: (id) => request.get(`/articles/related/${id}`),
  like: (id) => request.post(`/articles/${id}/like`),
  // 以下为后台接口（秘钥路径下）
  adminList: (params) => adminGet('/articles/admin/list', params),
  adminDetail: (id) => adminGet(`/articles/admin/${id}`),
  create: (data) => adminPost('/articles', data),
  update: (id, data) => adminPut(`/articles/${id}`, data),
  remove: (id) => adminDelete(`/articles/${id}`),
  batchDelete: (ids) => adminPost('/articles/batch-delete', { ids }),
  batchUpdate: (ids, action, extra = {}) => adminPost('/articles/batch-update', { ids, action, ...extra }),
  duplicate: (id) => adminPost(`/articles/${id}/duplicate`),
  importBackup: (items) => adminPost('/articles/admin/import', { items }),
};

/** 编辑器服务端草稿（D4）：自动保存 / 恢复 / 正式保存后清理 */
export const draftApi = {
  get: (articleId) => adminGet(`/drafts/${articleId}`),
  save: (articleId, data) => adminPut(`/drafts/${articleId}`, data),
  remove: (articleId) => adminDelete(`/drafts/${articleId}`),
};

export const categoryApi = {
  list: () => request.get('/categories'),
  create: (data) => adminPost('/categories', data),
  update: (id, data) => adminPut(`/categories/${id}`, data),
  remove: (id) => adminDelete(`/categories/${id}`),
};

export const tagApi = {
  list: () => request.get('/tags'),
  create: (data) => adminPost('/tags', data),
  remove: (id) => adminDelete(`/tags/${id}`),
  merge: (fromId, toId) => adminPost('/tags/merge', { from_id: fromId, to_id: toId }),
};

export const commentApi = {
  list: (articleId, sort) => request.get(`/comments/article/${articleId}`, { params: { sort } }),
  recent: () => request.get('/comments/recent'),
  create: (data, config) => request.post('/comments', data, config),
  like: (id) => request.post(`/comments/${id}/like`),
  reAi: (id) => adminPost(`/comments/${id}/re-ai`),
  adminList: (params) => adminGet('/comments/admin/list', params),
  adminExport: (params) => adminGet('/comments/admin/export', params),
  updateStatus: (id, status) => adminPut(`/comments/${id}/status`, { status }),
  remove: (id) => adminDelete(`/comments/${id}`),
  batchDelete: (ids) => adminPost('/comments/batch-delete', { ids }),
  batchStatus: (ids, status) => adminPost('/comments/batch-status', { ids, status }),
  approveAll: () => adminPost('/comments/approve-all'),
};

export const linkApi = {
  list: () => request.get('/links'),
  apply: (data, config) => request.post('/links', data, config),
  adminList: (params) => adminGet('/links/admin/list', params),
  updateStatus: (id, data) => adminPut(`/links/${id}/status`, data),
  batchStatus: (ids, status) => adminPost('/links/batch-status', { ids, status }),
  remove: (id) => adminDelete(`/links/${id}`),
  batchDelete: (ids) => adminPost('/links/batch-delete', { ids }),
  approveAll: () => adminPost('/links/approve-all'),
};

export const messageApi = {
  list: (params) => request.get('/messages', { params }),
  create: (data, config) => request.post('/messages', data, config),
  reAi: (id) => adminPost(`/messages/${id}/re-ai`),
  adminList: (params) => adminGet('/messages/admin/list', params),
  updateStatus: (id, status) => adminPut(`/messages/${id}/status`, { status }),
  batchStatus: (ids, status) => adminPost('/messages/batch-status', { ids, status }),
  remove: (id) => adminDelete(`/messages/${id}`),
  batchDelete: (ids) => adminPost('/messages/batch-delete', { ids }),
  reply: (id, reply) => adminPut(`/messages/${id}/reply`, { reply }),
  approveAll: () => adminPost('/messages/approve-all'),
};

export const hitokotoApi = {
  get: () => request.get('/hitokoto', { silent: true }),
};

export const statsApi = {
  record: () => request.post('/stats/record'),
  summary: () => request.get('/stats/summary'),
  // 整站阅读统计（总字数 / 篇数 / 篇均 / 最长一篇 / 累计时长）。
  // 走带签名的 request 实例：/stats/reading 不在 gate 的 GATE_SKIP 白名单里，
  // 裸 fetch 一定 403（与 /stats/summary 完全同级）。
  reading: () => request.get('/stats/reading'),
  dashboard: (days) => adminGet('/stats/dashboard', days ? { days } : {}),
};

export const settingsApi = {
  get: () => request.get('/settings'),
  save: (data) => adminPut('/settings', data),
  exportBackup: () => adminGet('/settings/export'),
  importBackup: (data) => adminPost('/settings/import', data),
  testMail: () => adminPost('/settings/test-mail'),
};

export const securityApi = {
  overview: () => adminGet('/security'),
  audit: () => adminGet('/security/audit'),
  unban: (ip) => adminPost('/security/unban', { ip }),
  ban: (ip, minutes, reason) => adminPost('/security/ban', { ip, minutes, reason }),
  getConfig: () => adminGet('/security/config'),
  saveConfig: (data) => adminPut('/security/config', data),
  // 测试文本 base64 传输：测试器必须能接收攻击载荷本身（绕过全局 WAF body 扫描）
  testRule: (text) => adminPost('/security/test', {
    text_b64: btoa(unescape(encodeURIComponent(String(text || '')))),
  }),
};

export const auditApi = {
  list: (params) => adminGet('/audit/logs', params),
  clear: () => adminDelete('/audit/logs', { data: { confirm: true } }),
};

/** AI 用量（A5）：只读汇总，days 由服务端夹到 1..90 */
export const aiUsageApi = {
  usage: (days = 14) => adminGet('/ai/usage', { days }),
};

export const uploadApi = {
  upload: (file) => {
    const form = new FormData();
    form.append('file', file);
    return adminPost('/upload', form);
  },
};

export const imagesApi = {
  list: () => adminGet('/uploads/list'),
  // name 可能是 `ai/x.png`（AI 转存图在子目录里）：逐段编码并保留 `/`。
  // 整段 encodeURIComponent 会把分隔符编成 %2F，请求落到 `:filename` 路由后
  // 被判「文件名不合法」—— 子目录图从此既看不见也删不掉。
  remove: (name) => adminDelete(`/uploads/${String(name).split('/').map(encodeURIComponent).join('/')}`),
  cleanupOrphans: () => adminPost('/uploads/cleanup-orphans'),
};

/* ============ 个人主页（xalor.cn） ============ */

/** 手记：与文章同级防护（票据 + X-Sig；正文按条 AES-GCM，由响应拦截器自动解密） */
export const noteApi = {
  list: (params) => request.get('/notes', { params }),
  detail: (id) => request.get(`/notes/${id}`),
  like: (id) => request.post(`/notes/${id}/like`),
  // 后台接口（秘钥路径下）
  adminList: (params) => adminGet('/notes/admin/list', params),
  adminDetail: (id) => adminGet(`/notes/admin/${id}`),
  create: (data) => adminPost('/notes', data),
  update: (id, data) => adminPut(`/notes/${id}`, data),
  remove: (id) => adminDelete(`/notes/${id}`),
  batchDelete: (ids) => adminPost('/notes/batch-delete', { ids }),
  batchUpdate: (ids, action) => adminPost('/notes/batch-update', { ids, action }),
};
