/**
 * WAF 异常评分引擎（纯函数可离线单测，无全局状态）
 */
import {
  HONEYPOT_PATHS,
  PARAM_EXEMPT_GROUPS,
  RULE_GROUPS,
  SCANNER_UA_PATTERNS,
  SEVERITY_SCORE,
  URL_FIELD_RE,
  type WafZone,
} from './wafRules.js';
import type { SecurityConfig } from './securitySettings.js';

export interface WafHit {
  id: string;
  group: string;
  zone: WafZone;
  field?: string;
  score: number;
  note: string;
}

export interface WafVerdict {
  blocked: boolean;
  score: number;
  threshold: number;
  hits: WafHit[];
  reason: string;
}

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s.replace(/\+/g, ' '));
  } catch {
    return s;
  }
}

export function isScannerUa(ua: string): string | null {
  const lower = String(ua || '').toLowerCase();
  if (!lower) return null;
  for (const pat of SCANNER_UA_PATTERNS) {
    if (lower.includes(pat)) return pat;
  }
  return null;
}

export function isHoneypotPath(path: string): boolean {
  const lower = String(path || '').toLowerCase().split('?')[0];
  return HONEYPOT_PATHS.some((hp) => lower === hp || lower.startsWith(`${hp}/`));
}

function scanValue(
  value: string,
  zone: WafZone,
  cfg: SecurityConfig,
  opts: { field?: string; exemptGroups?: Set<string> } = {},
): WafHit[] {
  if (!value) return [];
  const raw = value.slice(0, 8192);
  const candidates = [raw];
  const decoded = safeDecode(raw);
  if (decoded !== raw) candidates.push(decoded);

  const disabled = new Set(cfg.disabledRules);
  const isUrlField = opts.field ? URL_FIELD_RE.test(opts.field) : false;
  const hits: WafHit[] = [];

  if (zone !== 'body' && candidates.some((c) => /[\r\n]/.test(c))) {
    hits.push({
      id: 'MSC-CRLF',
      group: 'MISC',
      zone,
      field: opts.field,
      score: SEVERITY_SCORE.error,
      note: 'CRLF 响应拆分/头部注入',
    });
  }

  for (const [group, rules] of Object.entries(RULE_GROUPS)) {
    if (opts.exemptGroups?.has(group)) continue;
    if (group === 'SSRF' && (zone === 'header' || (zone === 'body' && !isUrlField))) continue;
    for (const rule of rules) {
      if (disabled.has(rule.id)) continue;
      if (rule.pl > cfg.paranoiaLevel) continue;
      if (rule.zones && !rule.zones.includes(zone)) continue;
      if (candidates.some((c) => rule.re.test(c))) {
        hits.push({
          id: rule.id,
          group,
          zone,
          field: opts.field,
          score: SEVERITY_SCORE[rule.sev],
          note: rule.note,
        });
      }
    }
  }
  return hits;
}

function walkBody(
  obj: unknown,
  cfg: SecurityConfig,
  hits: WafHit[],
  depth = 0,
  field = '',
): void {
  if (depth > 4 || obj == null) return;
  if (typeof obj === 'string') {
    const exempt = depth === 1 && PARAM_EXEMPT_GROUPS[field.toLowerCase()]
      ? new Set(PARAM_EXEMPT_GROUPS[field.toLowerCase()])
      : undefined;
    hits.push(...scanValue(obj, 'body', cfg, { field, exemptGroups: exempt }));
    return;
  }
  if (Array.isArray(obj)) {
    for (const item of obj.slice(0, 60)) {
      // 嵌套项不继承外层字段豁免
      walkBody(item, cfg, hits, depth + 1, '');
    }
    return;
  }
  if (typeof obj === 'object') {
    for (const [k, v] of Object.entries(obj as Record<string, unknown>).slice(0, 80)) {
      hits.push(...scanValue(k, 'body', cfg, { field: k }));
      walkBody(v, cfg, hits, depth + 1, typeof v === 'string' ? k : '');
    }
  }
}

export function evaluateRequestWaf(
  input: {
    path: string;
    query?: Record<string, unknown>;
    headers?: Record<string, unknown>;
    body?: unknown;
  },
  cfg: SecurityConfig,
): WafVerdict {
  if (!cfg.wafEnabled) {
    return { blocked: false, score: 0, threshold: cfg.wafThreshold, hits: [], reason: '' };
  }
  const ua = String(input.headers?.['user-agent'] || '');
  const scanner = isScannerUa(ua);
  if (scanner) {
    return {
      blocked: true,
      score: 10,
      threshold: cfg.wafThreshold,
      hits: [{ id: 'UA-SCAN', group: 'UA', zone: 'header', score: 10, note: `扫描器 UA: ${scanner}` }],
      reason: `UA-SCAN:${scanner}`,
    };
  }
  if (isHoneypotPath(input.path)) {
    return {
      blocked: true,
      score: 10,
      threshold: cfg.wafThreshold,
      hits: [{ id: 'HONEYPOT', group: 'PATH', zone: 'path', score: 10, note: '蜜罐探测路径' }],
      reason: `HONEYPOT:${input.path}`,
    };
  }

  const hits: WafHit[] = [];
  hits.push(...scanValue(input.path, 'path', cfg));
  if (input.query) {
    for (const [k, v] of Object.entries(input.query)) {
      hits.push(...scanValue(k, 'query', cfg, { field: k }));
      hits.push(...scanValue(String(v ?? ''), 'query', cfg, { field: k }));
    }
  }
  if (input.headers) {
    for (const h of ['referer', 'x-forwarded-host']) {
      if (input.headers[h]) {
        hits.push(...scanValue(String(input.headers[h]), 'header', cfg, { field: h }));
      }
    }
  }
  if (input.body !== undefined) {
    walkBody(input.body, cfg, hits, 0, '');
  }

  const score = hits.reduce((sum, h) => sum + h.score, 0);
  const blocked = score >= cfg.wafThreshold;
  return {
    blocked,
    score,
    threshold: cfg.wafThreshold,
    hits,
    reason: hits.slice(0, 3).map((h) => `${h.id}(${h.zone})`).join(','),
  };
}
