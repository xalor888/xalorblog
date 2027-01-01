let cached = '';
let pending: Promise<string> | null = null;

function sanitizePath(p: unknown): string {
  return String(p || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 16);
}

try {
  cached = sanitizePath(localStorage.getItem('xalor_admin_path') || '');
} catch { /* ignore */ }

export function getCachedAdminPath(): string {
  return cached;
}

export function getAdminPath(): Promise<string> {
  if (cached) return Promise.resolve(cached);
  if (pending) return pending;
  pending = (async () => {
    try {
      const { default: client } = await import('@/api/client');
      const data = await client.get<unknown, { path?: string }>('/anti/admin-path');
      const path = sanitizePath(data?.path);
      if (path) {
        cached = path;
        try {
          localStorage.setItem('xalor_admin_path', path);
        } catch { /* ignore */ }
      }
      return path;
    } catch {
      return '';
    } finally {
      pending = null;
    }
  })();
  return pending;
}

export function refreshAdminPath(): Promise<string> {
  cached = '';
  try {
    localStorage.removeItem('xalor_admin_path');
  } catch { /* ignore */ }
  return getAdminPath();
}

export function adminHref(seg = ''): string {
  if (!cached) return seg ? `/_/${seg}` : '/_';
  return seg ? `/${cached}/${seg}` : `/${cached}`;
}
