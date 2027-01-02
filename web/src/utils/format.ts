import { countWords, formatCompactNumber, formatDate, safeCover, safeUrl, timeAgo } from '@xalor/shared';

export { formatDate, timeAgo, formatCompactNumber, safeCover };

export function safeHttpUrl(input: unknown): string {
  return safeUrl(input, 500);
}

export function estimateReadingStats(input: string): { words: number; minutes: number } {
  const stats = countWords(input);
  return { words: stats.total, minutes: Math.max(1, stats.readingMinutes) };
}

export function formatShortDate(input?: string | Date | null): string {
  if (!input) return '';
  let d: Date;
  let hasExplicitTz = false;
  if (input instanceof Date) {
    d = input;
    hasExplicitTz = true;
  } else {
    const raw = String(input).trim();
    hasExplicitTz = /(?:GMT|UTC|[zZ]|[+-]\d{2}:?\d{2})/.test(raw);
    // 兼容 MySQL "YYYY-MM-DD HH:mm:ss" 与 JS Date.toString() ("Sun Nov 29 2026 ...")
    const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(raw) ? raw.replace(' ', 'T') : raw;
    d = new Date(normalized);
  }
  if (Number.isNaN(d.getTime())) return String(input).slice(0, 10);
  if (hasExplicitTz) {
    try {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Shanghai',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).formatToParts(d);
      const y = parts.find((p) => p.type === 'year')?.value;
      const m = parts.find((p) => p.type === 'month')?.value;
      const day = parts.find((p) => p.type === 'day')?.value;
      if (y && m && day) return `${y}-${m}-${day}`;
    } catch { /* fallback to local */ }
  }
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

export function splitBrandName(input: string): { script: string; rest: string } {
  const m = input.match(/^([A-Za-z0-9._-]+)(.*)$/);
  if (m) return { script: m[1], rest: m[2] };
  return { script: '', rest: input };
}

export function isCanceledError(err: unknown): boolean {
  return Boolean(err && typeof err === 'object' && (err as { canceled?: boolean }).canceled);
}

export function formatRejectedSettings(rejected: unknown): string {
  if (!Array.isArray(rejected) || !rejected.length) return '';
  return rejected
    .map((item) => {
      if (typeof item === 'string') return item;
      if (item && typeof item === 'object') {
        const rec = item as { key?: unknown; reason?: unknown };
        const key = String(rec.key || '').trim();
        const reason = String(rec.reason || '').trim();
        return reason ? `${key}（${reason}）` : key;
      }
      return '';
    })
    .filter(Boolean)
    .join('、');
}

export function cleanSummary(raw: unknown): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (/[。！？.!?…]$/.test(s)) return s;
  const lastStop = Math.max(s.lastIndexOf('。'), s.lastIndexOf('！'), s.lastIndexOf('？'), s.lastIndexOf('. '));
  if (lastStop >= s.length * 0.65) return s.slice(0, lastStop + 1);
  return `${s.replace(/\s+\S?$/, '')}…`;
}

export function setPageMeta(title: string, description?: string): void {
  if (typeof document === 'undefined') return;
  document.title = title;
  if (description) {
    let meta = document.querySelector('meta[name="description"]');
    if (!meta) {
      meta = document.createElement('meta');
      meta.setAttribute('name', 'description');
      document.head.appendChild(meta);
    }
    meta.setAttribute('content', description.slice(0, 160));
  }
}
