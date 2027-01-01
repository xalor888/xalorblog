const TOKEN_KEY = 'xalor_token';
const USER_KEY = 'xalor_user';

let memoryToken = '';
let memoryUser: Record<string, unknown> | null = null;

function readSession(key: string): string {
  try {
    return sessionStorage.getItem(key) || '';
  } catch {
    return '';
  }
}

function writeSession(key: string, val: string): void {
  try {
    if (val) sessionStorage.setItem(key, val);
    else sessionStorage.removeItem(key);
  } catch { /* ignore */ }
}

export function getAuthToken(): string {
  if (!memoryToken) memoryToken = readSession(TOKEN_KEY);
  return memoryToken;
}

export function getCachedAuthUser<T = Record<string, unknown>>(): T | null {
  if (memoryUser) return memoryUser as T;
  const raw = readSession(USER_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object') {
      memoryUser = parsed as Record<string, unknown>;
      return memoryUser as T;
    }
  } catch {
    writeSession(USER_KEY, '');
  }
  return null;
}

export function setAuthSession(token: string, user: Record<string, unknown> | null): void {
  memoryToken = String(token || '');
  memoryUser = user && typeof user === 'object' ? user : null;
  writeSession(TOKEN_KEY, memoryToken);
  writeSession(USER_KEY, memoryUser ? JSON.stringify(memoryUser) : '');
}

export function setCachedAuthUser(user: Record<string, unknown> | null): void {
  memoryUser = user && typeof user === 'object' ? user : null;
  writeSession(USER_KEY, memoryUser ? JSON.stringify(memoryUser) : '');
}

export function clearAuthSession(): void {
  memoryToken = '';
  memoryUser = null;
  writeSession(TOKEN_KEY, '');
  writeSession(USER_KEY, '');
}

export function clearAdminDrafts(): void {
  try {
    const keys: string[] = [];
    for (let i = 0; i < sessionStorage.length; i++) {
      const k = sessionStorage.key(i);
      if (k && k.startsWith('xalor_draft_')) keys.push(k);
    }
    for (const k of keys) sessionStorage.removeItem(k);
  } catch { /* ignore */ }
}
