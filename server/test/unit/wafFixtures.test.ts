import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { evaluateRequestWaf } from '../../src/services/wafEngine.js';
import { RULE_INDEX } from '../../src/services/wafRules.js';
import { DEFAULT_SECURITY_CONFIG, type SecurityConfig } from '../../src/services/securitySettings.js';

interface AttackCase {
  id: string;
  name?: string;
  scope?: 'query' | 'path' | 'header' | 'body';
  value?: string;
  body?: unknown;
  pl2?: boolean;
}

interface BenignCase {
  name: string;
  scope?: 'query' | 'path' | 'header' | 'body';
  key?: string;
  value?: string;
  body?: unknown;
  verdict: 'clean' | 'monitor';
}

const attack = JSON.parse(
  readFileSync(resolve(import.meta.dirname, '../waf/fixtures/attack.json'), 'utf8'),
) as { cases: AttackCase[] };

const benign = JSON.parse(
  readFileSync(resolve(import.meta.dirname, '../waf/fixtures/benign.json'), 'utf8'),
) as { cases: BenignCase[] };

function runCase(c: { scope?: string; key?: string; value?: string; body?: unknown }, cfg: SecurityConfig) {
  if (c.body !== undefined) {
    return evaluateRequestWaf({ path: '/api/test', body: c.body }, cfg);
  }
  if (c.key !== undefined) {
    return evaluateRequestWaf({ path: '/api/test', body: { [c.key]: c.value ?? '' } }, cfg);
  }
  const val = String(c.value ?? '');
  if (c.scope === 'path') return evaluateRequestWaf({ path: val }, cfg);
  if (c.scope === 'header') return evaluateRequestWaf({ path: '/api/test', headers: { referer: val } }, cfg);
  return evaluateRequestWaf({ path: '/api/test', query: { q: val } }, cfg);
}

describe('WAF fixtures regression', () => {
  it('detects every attack fixture rule and covers RULE_INDEX', () => {
    const seen = new Set<string>();
    const misses: string[] = [];
    for (const c of attack.cases) {
      const cfg: SecurityConfig = {
        ...DEFAULT_SECURITY_CONFIG,
        paranoiaLevel: c.pl2 ? 2 : 1,
      };
      const verdict = runCase(c, cfg);
      seen.add(c.id);
      const hitIds = verdict.hits.map((h) => h.id);
      if (!hitIds.includes(c.id)) {
        misses.push(`${c.id} (${c.value ?? ''}) -> [${hitIds.join(',')}]`);
      }
    }
    const uncovered = Object.keys(RULE_INDEX).filter((id) => !seen.has(id));
    expect(uncovered, `Uncovered rules: ${uncovered.join(',')}`).toEqual([]);
    expect(misses, `Missed attack cases:\n${misses.join('\n')}`).toEqual([]);
  });

  it('allows benign fixtures without false-positive blocks', () => {
    const bad: string[] = [];
    for (const c of benign.cases) {
      const verdict = runCase(c, DEFAULT_SECURITY_CONFIG);
      if (c.verdict === 'clean' && verdict.hits.length > 0) {
        bad.push(`clean failed: ${c.name} -> [${verdict.hits.map((h) => h.id).join(',')}]`);
      } else if (c.verdict === 'monitor' && verdict.blocked) {
        bad.push(`monitor blocked: ${c.name} -> score=${verdict.score}`);
      }
    }
    expect(bad, `Benign regressions:\n${bad.join('\n')}`).toEqual([]);
  });

  it('enforces anomaly score threshold semantics', () => {
    const sqli = evaluateRequestWaf({ path: '/api/articles', query: { q: "1' OR '1'='1" } }, DEFAULT_SECURITY_CONFIG);
    expect(sqli.blocked).toBe(true);
    expect(sqli.score).toBeGreaterThanOrEqual(sqli.threshold);

    const normal = evaluateRequestWaf({ path: '/api/articles', query: { q: '完全是正常的一句话' } }, DEFAULT_SECURITY_CONFIG);
    expect(normal.blocked).toBe(false);
    expect(normal.score).toBe(0);
  });
});
