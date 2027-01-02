function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function localDateStr(date = new Date()): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function localDateTimeStr(date = new Date()): string {
  return `${localDateStr(date)} ${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
}

export function parseNullableDateTime(raw: unknown): { valid: boolean; value: string | null } {
  if (raw === null || raw === '') return { valid: true, value: null };
  if (typeof raw !== 'string') return { valid: false, value: null };
  const s = raw.trim();
  if (!s) return { valid: true, value: null };
  const d = new Date(s.includes('T') || /[zZ]|[+-]\d{2}:\d{2}$/.test(s) ? s : s.replace(' ', 'T'));
  if (Number.isNaN(d.getTime())) return { valid: false, value: null };
  return { valid: true, value: localDateTimeStr(d) };
}

export function clampDays(raw: unknown, fallback = 14, min = 1, max = 90): number {
  const n = Math.floor(Number(raw));
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.min(max, Math.max(min, n));
}

export function calcRunningDays(sinceDate: unknown): number {
  const raw = /^\d{4}-\d{2}-\d{2}$/.test(String(sinceDate || '').trim())
    ? String(sinceDate).trim()
    : '2024-01-01';
  const start = new Date(`${raw}T00:00:00`).getTime();
  if (!Number.isFinite(start)) return 1;
  const diff = Math.floor((Date.now() - start) / 86_400_000);
  return diff > 0 ? diff : 1;
}
