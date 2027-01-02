import client, { cancelInflightGets, type ReqCfg } from './client';
import { getCachedAdminPath } from '@/utils/adminPath';

function adminUrl(path: string): string {
  const key = getCachedAdminPath();
  return key ? `/${key}${path}` : '';
}

function adminReq<T>(method: 'get' | 'post' | 'put' | 'delete', path: string, dataOrParams?: unknown, cfg?: ReqCfg): Promise<T> {
  const url = adminUrl(path);
  if (!url) return Promise.reject(new Error('后台路径未加载'));
  if (method === 'get') return client.get(url, { ...(cfg || {}), params: dataOrParams }) as Promise<T>;
  if (method === 'delete') return client.delete(url, { ...(cfg || {}), data: dataOrParams }) as Promise<T>;
  if (method === 'put') return client.put(url, dataOrParams, cfg) as Promise<T>;
  return client.post(url, dataOrParams, cfg) as Promise<T>;
}

export const authApi = {
  login: (data: { username: string; password: string; totp?: string }, cfg?: ReqCfg) =>
    client.post<unknown, { token: string; user: Record<string, unknown> }>('/auth/login', data, cfg),
  me: () => client.get<unknown, Record<string, unknown>>('/auth/me'),
  changePassword: (data: { oldPassword: string; newPassword: string }) => client.put('/auth/password', data),
  sessions: () => client.get<unknown, Array<Record<string, unknown>>>('/auth/sessions'),
  revokeSession: (jti: string) => client.delete(`/auth/sessions/${encodeURIComponent(jti)}`),
  logout: () => client.post('/auth/logout'),
  logoutAll: () => client.post('/auth/logout-all'),
  twoFaStatus: () => client.get<unknown, { enabled: boolean }>('/auth/2fa/status'),
  twoFaSetup: (password: string) => client.post<unknown, { secret: string; otpauth: string }>('/auth/2fa/setup', { password }),
  twoFaVerify: (code: string) => client.post('/auth/2fa/verify', { code }),
  twoFaDisable: (code: string) => client.post('/auth/2fa/disable', { code }),
};

export const articleApi = {
  list: (params?: Record<string, unknown>) => client.get<unknown, { items: Array<Record<string, unknown>>; total: number }>('/articles', { params }),
  detail: (slug: string) => client.get<unknown, Record<string, unknown>>(`/articles/slug/${encodeURIComponent(slug)}`),
  random: () => client.get<unknown, { slug: string }>('/articles/random'),
  archive: () => client.get<unknown, Array<Record<string, unknown>>>('/articles/archive'),
  neighbors: (id: number) => client.get<unknown, { prev: Record<string, unknown> | null; next: Record<string, unknown> | null }>(`/articles/neighbors/${id}`),
  related: (id: number) => client.get<unknown, Array<Record<string, unknown>>>(`/articles/related/${id}`),
  like: (id: number) => client.post<unknown, { likes: number }>(`/articles/${id}/like`),
  adminList: (params?: Record<string, unknown>) => adminReq<{ items: Array<Record<string, unknown>>; total: number }>('get', '/articles/admin/list', params),
  adminDetail: (id: number) => adminReq<Record<string, unknown>>('get', `/articles/admin/${id}`),
  create: (data: Record<string, unknown>) => adminReq<{ id: number }>('post', '/articles', data),
  update: (id: number, data: Record<string, unknown>) => adminReq('put', `/articles/${id}`, data),
  remove: (id: number) => adminReq('delete', `/articles/${id}`),
  batchDelete: (ids: number[]) => adminReq('post', '/articles/batch-delete', { ids }),
  batchUpdate: (ids: number[], action: string, extra?: Record<string, unknown>) => adminReq('post', '/articles/batch-update', { ids, action, ...(extra || {}) }),
  duplicate: (id: number) => adminReq<{ id: number }>('post', `/articles/${id}/duplicate`),
  importBackup: (items: Array<Record<string, unknown>>) => adminReq<{ imported: number }>('post', '/articles/admin/import', { items }),
};

export const draftApi = {
  get: (articleId: number) => adminReq<Record<string, unknown> | null>('get', `/drafts/${articleId}`),
  save: (articleId: number, data: Record<string, unknown>) => adminReq('put', `/drafts/${articleId}`, data),
  remove: (articleId: number) => adminReq('delete', `/drafts/${articleId}`),
};

export const noteApi = {
  list: (params?: Record<string, unknown>) => client.get<unknown, { items: Array<Record<string, unknown>>; total: number }>('/notes', { params }),
  detail: (id: number | string) => client.get<unknown, Record<string, unknown>>(`/notes/${id}`),
  like: (id: number | string) => client.post<unknown, { likes: number }>(`/notes/${id}/like`),
  adminList: (params?: Record<string, unknown>) => adminReq<{ items: Array<Record<string, unknown>>; total: number }>('get', '/notes/admin/list', params),
  adminDetail: (id: number | string) => adminReq<Record<string, unknown>>('get', `/notes/admin/${id}`),
  create: (data: Record<string, unknown>) => adminReq<{ id: number }>('post', '/notes', data),
  update: (id: number | string, data: Record<string, unknown>) => adminReq('put', `/notes/${id}`, data),
  remove: (id: number | string) => adminReq('delete', `/notes/${id}`),
  batchDelete: (ids: number[]) => adminReq('post', '/notes/batch-delete', { ids }),
  batchUpdate: (ids: number[], action: string) => adminReq('post', '/notes/batch-update', { ids, action }),
};

export const projectApi = {
  list: () => client.get<unknown, Array<Record<string, unknown>>>('/projects'),
  adminList: () => adminReq<Array<Record<string, unknown>>>('get', '/projects/admin/list'),
  create: (data: Record<string, unknown>) => adminReq<{ id: number }>('post', '/projects', data),
  update: (id: number, data: Record<string, unknown>) => adminReq('put', `/projects/${id}`, data),
  remove: (id: number) => adminReq('delete', `/projects/${id}`),
};

export const categoryApi = {
  list: () => client.get<unknown, Array<Record<string, unknown>>>('/categories'),
  create: (data: Record<string, unknown>) => adminReq('post', '/categories', data),
  update: (id: number, data: Record<string, unknown>) => adminReq('put', `/categories/${id}`, data),
  remove: (id: number) => adminReq('delete', `/categories/${id}`),
};

export const tagApi = {
  list: () => client.get<unknown, Array<Record<string, unknown>>>('/tags'),
  create: (data: Record<string, unknown>) => adminReq('post', '/tags', data),
  remove: (id: number) => adminReq('delete', `/tags/${id}`),
  merge: (fromId: number, toId: number) => adminReq('post', '/tags/merge', { from_id: fromId, to_id: toId }),
};

export const commentApi = {
  list: (articleId: number, sort = 'newest') => client.get<unknown, Array<Record<string, unknown>>>(`/comments/article/${articleId}`, { params: { sort } }),
  recent: () => client.get<unknown, Array<Record<string, unknown>>>('/comments/recent'),
  create: (data: Record<string, unknown>, cfg?: ReqCfg) => client.post('/comments', data, cfg),
  like: (id: number) => client.post<unknown, { likes: number }>(`/comments/${id}/like`),
  adminList: (params?: Record<string, unknown>) => adminReq<{ items: Array<Record<string, unknown>>; total: number }>('get', '/comments/admin/list', params),
  updateStatus: (id: number, status: string) => adminReq('put', `/comments/${id}/status`, { status }),
  remove: (id: number) => adminReq('delete', `/comments/${id}`),
  batchDelete: (ids: number[]) => adminReq('post', '/comments/batch-delete', { ids }),
  batchStatus: (ids: number[], status: string) => adminReq('post', '/comments/batch-status', { ids, status }),
  approveAll: () => adminReq<{ affected: number }>('post', '/comments/approve-all'),
};

export const linkApi = {
  list: () => client.get<unknown, Array<Record<string, unknown>>>('/links'),
  apply: (data: Record<string, unknown>, cfg?: ReqCfg) => client.post('/links', data, cfg),
  adminList: (params?: Record<string, unknown>) => adminReq<{ items: Array<Record<string, unknown>>; total: number }>('get', '/links/admin/list', params),
  updateStatus: (id: number, data: Record<string, unknown>) => adminReq('put', `/links/${id}/status`, data),
  remove: (id: number) => adminReq('delete', `/links/${id}`),
  approveAll: () => adminReq<{ affected: number }>('post', '/links/approve-all'),
};

export const messageApi = {
  list: (params?: Record<string, unknown>) => client.get<unknown, { items: Array<Record<string, unknown>>; total: number }>('/messages', { params }),
  create: (data: Record<string, unknown>, cfg?: ReqCfg) => client.post('/messages', data, cfg),
  adminList: (params?: Record<string, unknown>) => adminReq<{ items: Array<Record<string, unknown>>; total: number }>('get', '/messages/admin/list', params),
  updateStatus: (id: number, status: string) => adminReq('put', `/messages/${id}/status`, { status }),
  remove: (id: number) => adminReq('delete', `/messages/${id}`),
  reply: (id: number, reply: string) => adminReq('put', `/messages/${id}/reply`, { reply }),
  approveAll: () => adminReq<{ affected: number }>('post', '/messages/approve-all'),
};

export const statsApi = {
  record: () => client.post('/stats/record', {}, { silent: true } as ReqCfg),
  summary: () => client.get<unknown, Record<string, number>>('/stats/summary'),
  reading: () => client.get<unknown, Record<string, unknown>>('/stats/reading'),
  dashboard: (days = 14) => adminReq<Record<string, unknown>>('get', '/stats/dashboard', { days }),
};

export const settingsApi = {
  get: () => client.get<unknown, Record<string, unknown>>('/settings'),
  adminGet: () => adminReq<Record<string, unknown>>('get', '/settings/admin'),
  save: (data: Record<string, unknown>) =>
    adminReq<{ saved: string[]; rejected: Array<string | { key: string; reason: string }> }>('put', '/settings', data),
  exportBackup: () => adminReq<Record<string, unknown>>('get', '/settings/export'),
  importBackup: (data: Record<string, unknown>) => adminReq('post', '/settings/import', data),
  testMail: () => adminReq<{ sent: boolean }>('post', '/settings/test-mail'),
};

export const securityApi = {
  overview: () => adminReq<Record<string, unknown>>('get', '/security'),
  audit: () => adminReq<Record<string, unknown>>('get', '/security/audit'),
  ban: (ip: string, minutes: number, reason: string) => adminReq('post', '/security/ban', { ip, minutes, reason }),
  unban: (ip: string) => adminReq('post', '/security/unban', { ip }),
  getConfig: () => adminReq<Record<string, unknown>>('get', '/security/config'),
  saveConfig: (data: Record<string, unknown>) => adminReq('put', '/security/config', data),
};

export const auditApi = {
  list: (params?: Record<string, unknown>) => adminReq<{ items: Array<Record<string, unknown>>; total: number }>('get', '/audit/logs', params),
  clear: () => adminReq('delete', '/audit/logs', { confirm: true }),
};

export const aiApi = {
  status: () => client.get<unknown, { ready: boolean; webSearch?: boolean; moderation?: boolean }>('/ai/status', { silent: true } as ReqCfg),
  ask: (question: string, sessionToken?: string) =>
    client.post<unknown, { answer: string; session_token: string; sources?: Array<{ title: string; slug: string }> }>('/ai/ask', { question, session_token: sessionToken }),
  adminStatus: () => adminReq<{ ready: boolean; model: string; baseUrl: string; moderation?: boolean; llmModeration?: boolean; webSearch?: boolean }>('get', '/ai/status'),
  test: () => adminReq<{ reply: string; model: string; latencyMs?: number }>('post', '/ai/test'),
  testModeration: (data: { content: string; nickname?: string; website?: string }) =>
    adminReq<{ action: 'approved' | 'pending' | 'rejected'; score: number; reason: string }>('post', '/ai/moderation/test', data),
  runPendingModeration: (dryRun = false) =>
    adminReq<{ checked: number; approved: number; pending: number; rejected: number }>('post', '/ai/moderation/run-pending', { dry_run: dryRun }),
  confirmAction: (id: string) => adminReq<Record<string, unknown>>('post', `/ai/actions/${encodeURIComponent(id)}/confirm`),
  cancelAction: (id: string) => adminReq('post', `/ai/actions/${encodeURIComponent(id)}/cancel`),
  sessions: () => adminReq<Array<{ id: number; title: string; message_count: number; last_active_at: string }>>('get', '/ai/sessions'),
  sessionDetail: (id: number) =>
    adminReq<{ session: Record<string, unknown>; messages: Array<{ id: number; role: string; content: string; meta?: string }> }>('get', `/ai/sessions/${id}`),
  renameSession: (id: number, title: string) => adminReq('put', `/ai/sessions/${id}/rename`, { title }),
  deleteSession: (id: number) => adminReq('delete', `/ai/sessions/${id}`),
  usage: (days = 14) => adminReq<Record<string, unknown>>('get', '/ai/usage', { days }),
};

export const uploadApi = {
  upload: (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return adminReq<{ url: string; name: string }>('post', '/upload', fd);
  },
  list: () => adminReq<Array<{ name: string; rel?: string; url: string; size: number; mtime: string; subdir?: string }>>('get', '/uploads/list'),
  remove: (name: string) => adminReq('delete', `/uploads/${name.split('/').map(encodeURIComponent).join('/')}`),
  cleanupOrphans: () => adminReq<{ removed: number }>('post', '/uploads/cleanup-orphans'),
};

export const hitokotoApi = {
  get: () => client.get<unknown, { hitokoto: string; from?: string }>('/hitokoto', { silent: true } as ReqCfg),
};

export { cancelInflightGets };
export default client;
