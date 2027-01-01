/**
 * 通行证票据会话管理（与 Fastify server/src/routes/anti.ts 对齐）
 * 换票请求体使用 { id, nonce }。
 */
import { getFingerprint } from './fingerprint';
import { solvePow } from './pow';
import { applyEncSalt, getEncSalt } from './encSalt';

const BASE = (import.meta.env.VITE_API_PREFIX || '/api').replace(/\/+$/, '');
const DEFAULT_TTL = 60 * 60 * 1000;
const DEFAULT_RENEW_AT = 55 * 60 * 1000;
const STORE_KEY = 'xalor_pass_v2';
const PERSIST_KEY = 'xalor_pass_keep_v2';

let ticket: string | null = null;
let ticketTime = 0;
let ticketTtl = DEFAULT_TTL;
let renewAt = DEFAULT_RENEW_AT;
let inFlight: Promise<string> | null = null;
let renewTimer: ReturnType<typeof setTimeout> | null = null;

interface PassRecord {
  t: string;
  ts: number;
  s?: string;
  ttl: number;
  ra: number;
}

function readRaw(storage: Storage | undefined, key: string): string {
  try {
    return storage?.getItem(key) || '';
  } catch {
    return '';
  }
}

function writeRaw(storage: Storage | undefined, key: string, val: string): void {
  try {
    storage?.setItem(key, val);
  } catch { /* ignore */ }
}

function dropRaw(storage: Storage | undefined, key: string): void {
  try {
    storage?.removeItem(key);
  } catch { /* ignore */ }
}

function persist(): void {
  if (!ticket) return;
  const rec = JSON.stringify({ t: ticket, ts: ticketTime, s: getEncSalt(), ttl: ticketTtl, ra: renewAt });
  writeRaw(globalThis.sessionStorage, STORE_KEY, rec);
  writeRaw(globalThis.localStorage, PERSIST_KEY, rec);
}

function clearPersisted(): void {
  dropRaw(globalThis.sessionStorage, STORE_KEY);
  dropRaw(globalThis.localStorage, PERSIST_KEY);
}

function parseRecord(raw: string): PassRecord | null {
  if (!raw) return null;
  try {
    const rec = JSON.parse(raw) as Partial<PassRecord>;
    if (!rec || typeof rec.t !== 'string' || rec.t.split('.').length !== 3) return null;
    const ttl = Number.isFinite(rec.ttl) && (rec.ttl as number) > 0 ? (rec.ttl as number) : DEFAULT_TTL;
    if (!Number.isFinite(rec.ts) || Date.now() - (rec.ts as number) >= ttl) return null;
    const ra = Number.isFinite(rec.ra) && (rec.ra as number) > 0 ? (rec.ra as number) : Math.floor(ttl * 0.9);
    return { t: rec.t, ts: rec.ts as number, s: rec.s, ttl, ra };
  } catch {
    return null;
  }
}

function applyTiming(issued: { ttl?: number; renew_at?: number }): void {
  if (typeof issued.ttl === 'number' && issued.ttl > 0) ticketTtl = issued.ttl;
  if (typeof issued.renew_at === 'number' && issued.renew_at > 0) {
    renewAt = Math.min(issued.renew_at, ticketTtl);
  } else {
    renewAt = Math.floor(ticketTtl * 0.9);
  }
}

function clearRenewTimer(): void {
  if (renewTimer) {
    clearTimeout(renewTimer);
    renewTimer = null;
  }
}

async function rawFetch<T>(path: string, opts: { method?: string; headers?: Record<string, string>; json?: unknown } = {}): Promise<T> {
  const fp = await getFingerprint();
  const headers: Record<string, string> = { 'X-Fp': fp, ...(opts.headers || {}) };
  if (ticket) headers['X-Pass'] = ticket;
  if (opts.json !== undefined) headers['Content-Type'] = 'application/json';

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10_000);
  try {
    const res = await fetch(`${BASE}${path}`, {
      method: opts.method || 'GET',
      headers,
      body: opts.json !== undefined ? JSON.stringify(opts.json) : undefined,
      credentials: 'same-origin',
      signal: ctrl.signal,
    });
    const json = (await res.json().catch(() => ({}))) as { code?: number; message?: string; data?: T };
    if (!res.ok || json.code !== 0) {
      throw Object.assign(new Error(json.message || '安全通道建立失败'), { status: res.status });
    }
    return json.data as T;
  } finally {
    clearTimeout(timer);
  }
}

function scheduleRenew(): void {
  clearRenewTimer();
  const remain = renewAt - (Date.now() - ticketTime);
  const delay = remain > 0 ? remain : 3000;
  renewTimer = setTimeout(() => {
    void renew();
  }, delay);
}

async function acquire(): Promise<string> {
  const puzzle = await rawFetch<{ id: string; prefix: string; difficulty: number; enc_salt?: string }>('/anti/puzzle');
  if (puzzle.enc_salt) applyEncSalt(puzzle.enc_salt);
  const nonce = await solvePow(puzzle.prefix, puzzle.difficulty);
  const issued = await rawFetch<{ token: string; ttl?: number; renew_at?: number; enc_salt?: string }>('/anti/ticket', {
    method: 'POST',
    json: { id: puzzle.id, nonce },
  });
  if (issued.enc_salt) applyEncSalt(issued.enc_salt);
  applyTiming(issued);
  ticket = issued.token;
  ticketTime = Date.now();
  persist();
  scheduleRenew();
  return ticket;
}

async function renew(): Promise<string> {
  if (!ticket) return ensurePass();
  try {
    const issued = await rawFetch<{ token: string; ttl?: number; renew_at?: number; enc_salt?: string }>('/anti/renew', {
      method: 'POST',
      json: {},
    });
    if (issued.enc_salt) applyEncSalt(issued.enc_salt);
    applyTiming(issued);
    ticket = issued.token;
    ticketTime = Date.now();
    persist();
    scheduleRenew();
    return ticket;
  } catch {
    return forceRefresh();
  }
}

export function ensurePass(): Promise<string> {
  if (ticket && Date.now() - ticketTime < ticketTtl) return Promise.resolve(ticket);
  if (inFlight) return inFlight;
  inFlight = acquire().finally(() => {
    inFlight = null;
  });
  return inFlight;
}

export function getTicket(): string {
  return ticket || '';
}

export async function forceRefresh(): Promise<string> {
  clearRenewTimer();
  ticket = null;
  ticketTime = 0;
  clearPersisted();
  return ensurePass();
}

const restored = parseRecord(readRaw(globalThis.sessionStorage, STORE_KEY))
  || parseRecord(readRaw(globalThis.localStorage, PERSIST_KEY));
if (restored) {
  ticket = restored.t;
  ticketTime = restored.ts;
  ticketTtl = restored.ttl;
  renewAt = restored.ra;
  if (restored.s) applyEncSalt(restored.s);
  writeRaw(globalThis.sessionStorage, STORE_KEY, JSON.stringify(restored));
  scheduleRenew();
}
