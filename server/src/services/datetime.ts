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
