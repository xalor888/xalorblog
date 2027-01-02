import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import jwt from 'jsonwebtoken';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import * as dbClient from '../../src/db/client.js';
import { env } from '../../src/env.js';
import { AUDIENCE, ISSUER } from '../../src/services/authService.js';
import { clampDays } from '../../src/services/datetime.js';
import { isPrivateIp, isPrivateUrl } from '../../src/services/netGuard.js';
import { digestHasLeadingZeros } from '../../src/services/pass.js';
import { cleanMarkdown } from '../../src/services/sanitize.js';
import { detectImageMime, saveUploadedImage } from '../../src/services/uploads.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_API_INDEX = path.resolve(__dirname, '../../../web/src/api/index.ts');

let app: FastifyInstance;
let ticket = '';
const UA = 'XalorContractTest/1.0';
const FP = crypto.createHash('sha256').update('contract-test-device').digest('hex');

interface ParsedEndpoint {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  url: string;
  admin: boolean;
}

function normalizeContractPath(raw: string, isAdmin: boolean): string {
  const prefix = isAdmin ? `${env.apiPrefix}/${env.adminPath}` : env.apiPrefix;
  if (raw.includes("${name.split('/')")) return `${prefix}/uploads/*`;
  const normalized = raw
    .replace(/\$\{encodeURIComponent\([^)]+\)\}/g, ':param')
    .replace(/\$\{[^}]+\}/g, ':param');
  return `${prefix}${normalized.startsWith('/') ? normalized : `/${normalized}`}`;
}

function parseWebApiEndpoints(source: string): ParsedEndpoint[] {
  const endpoints: ParsedEndpoint[] = [];
  const clientRe = /client\.(get|post|put|delete)(?:<[^>]+>)?\(\s*(['"`])([^'"`]+)\2/g;
  for (const m of source.matchAll(clientRe)) {
    endpoints.push({
      method: m[1].toUpperCase() as ParsedEndpoint['method'],
      url: normalizeContractPath(m[3], false),
      admin: false,
    });
  }
  const adminRe = /adminReq(?:<[^>]+>)?\(\s*'(get|post|put|delete)'\s*,\s*(['"`])([^'"`]+)\2/g;
  for (const m of source.matchAll(adminRe)) {
    endpoints.push({
      method: m[1].toUpperCase() as ParsedEndpoint['method'],
      url: normalizeContractPath(m[3], true),
      admin: true,
    });
  }
  return endpoints;
}

function solve(prefix: string, difficulty: number): number {
  for (let n = 0; n < 5_000_000; n++) {
    const hex = crypto.createHash('sha256').update(`${prefix}:${n}`).digest('hex');
    if (digestHasLeadingZeros(hex, difficulty)) return n;
  }
  throw new Error('Could not solve PoW');
}

function signedHeaders(method: string, urlPath: string, extra: Record<string, string> = {}) {
  const cleanPath = urlPath.split('?')[0];
  const ts = String(Date.now());
  const nonce = crypto.randomBytes(12).toString('hex');
  const sig = crypto
    .createHmac('sha256', ticket)
    .update(`${method.toUpperCase()}|${cleanPath}|${ts}|${nonce}`)
    .digest('hex');
  return {
    'user-agent': UA,
    'x-fp': FP,
    'x-pass': ticket,
    'x-timestamp': ts,
    'x-nonce': nonce,
    'x-sig': sig,
    ...extra,
  };
}

function signAdminJwt(jti = 'a1b2c3d4e5f6a7b8c9d0e1f2') {
  return jwt.sign(
    {
      sub: '1',
      jti,
      iss: ISSUER,
      aud: AUDIENCE,
      fp: FP,
      username: 'admin',
      role: 'admin',
      nickname: 'Xalor',
    },
    env.jwt.secret,
    { algorithm: 'HS256', expiresIn: '1h' },
  );
}

/** 极简 Drizzle query builder mock：仅用于 DB-less 路由响应形状与校验分支测试 */
function createFakeDb(tableRows: Record<string, unknown[]> = {}, opts: { onDelete?: (tbl: unknown) => void } = {}) {
  const tblName = (tbl: unknown): string => {
    const rec = tbl as Record<symbol | string, unknown>;
    for (const sym of Object.getOwnPropertySymbols(tbl as object)) {
      if (String(sym).includes('drizzle:Name')) return String(rec[sym]);
    }
    return '';
  };

  const makeThenable = (rows: unknown[]) => {
    const chain: Record<string, unknown> = {
      from: (tbl: unknown) => makeThenable(tableRows[tblName(tbl)] ?? rows),
      leftJoin: () => chain,
      innerJoin: () => chain,
      where: () => chain,
      groupBy: () => chain,
      orderBy: () => chain,
      limit: () => chain,
      offset: () => chain,
      then: (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) =>
        Promise.resolve(rows).then(resolve, reject),
    };
    return chain;
  };

  return {
    select: () => makeThenable([]),
    insert: () => ({
      values: () => ({
        ignore: () => ({ values: () => Promise.resolve([{ insertId: 1, affectedRows: 1 }]) }),
        onDuplicateKeyUpdate: () => Promise.resolve([{ insertId: 1, affectedRows: 1 }]),
        then: (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) =>
          Promise.resolve([{ insertId: 1, affectedRows: 1 }]).then(resolve, reject),
      }),
    }),
    update: () => ({
      set: () => ({
        where: () => Promise.resolve([{ affectedRows: 1 }]),
      }),
    }),
    delete: (tbl: unknown) => ({
      where: () => {
        opts.onDelete?.(tblName(tbl));
        return Promise.resolve([{ affectedRows: 1 }]);
      },
      then: (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) => {
        opts.onDelete?.(tblName(tbl));
        return Promise.resolve([{ affectedRows: 1 }]).then(resolve, reject);
      },
    }),
  };
}

beforeAll(async () => {
  app = await buildApp();
  await app.ready();

  const puzzleRes = await app.inject({
    method: 'GET',
    url: '/api/anti/puzzle',
    headers: { 'user-agent': UA, 'x-fp': FP },
  });
  const puzzle = puzzleRes.json().data;
  const nonce = solve(puzzle.prefix, puzzle.difficulty);
  const ticketRes = await app.inject({
    method: 'POST',
    url: '/api/anti/ticket',
    headers: { 'user-agent': UA, 'x-fp': FP },
    payload: { id: puzzle.id, nonce },
  });
  ticket = ticketRes.json().data.token;
});

afterAll(async () => {
  vi.restoreAllMocks();
  await app.close();
});

describe('Frontend API contract parity (web/src/api/index.ts -> buildApp)', () => {
  it('registers every single endpoint declared in web/src/api/index.ts', async () => {
    const src = await fs.readFile(WEB_API_INDEX, 'utf8');
    const endpoints = parseWebApiEndpoints(src);
    expect(endpoints.length).toBeGreaterThanOrEqual(60);

    const printed = app.printRoutes({ commonPrefix: false });
    const missing: string[] = [];
    for (const ep of endpoints) {
      const candidateUrl = ep.url.replace(/:param/g, 'sample').replace(/\*/g, 'file.png');
      const matched = app.findRoute({ method: ep.method, url: candidateUrl });
      if (!matched) missing.push(`${ep.method} ${ep.url}`);
    }
    expect(missing, `Missing routes:\n${missing.join('\n')}\n\nRegistered:\n${printed}`).toEqual([]);
  });

  it('keeps GATE_SKIP exact/slash-delimited (rejects /api/anti-evil and /api/healthy)', async () => {
    const probeApp = await buildApp();
    probeApp.get('/api/anti-evil', async () => ({ ok: true }));
    probeApp.get('/api/healthy', async () => ({ ok: true }));
    await probeApp.ready();
    try {
      for (const url of ['/api/anti-evil', '/api/healthy']) {
        const res = await probeApp.inject({
          method: 'GET',
          url,
          headers: { 'user-agent': UA },
        });
        expect(res.statusCode, url).toBe(403);
        expect(res.json().errorCode).toBe('TICKET_INVALID');
      }
      // Valid /health/live still exempt
      const live = await probeApp.inject({ method: 'GET', url: '/api/health/live' });
      expect(live.statusCode).toBe(200);
    } finally {
      await probeApp.close();
    }
  });

  it('rejects missing X-Fp on PoW verification', async () => {
    const puzzleRes = await app.inject({
      method: 'GET',
      url: '/api/anti/puzzle',
      headers: { 'user-agent': UA },
    });
    const puzzle = puzzleRes.json().data;
    const nonce = solve(puzzle.prefix, puzzle.difficulty);
    const ticketRes = await app.inject({
      method: 'POST',
      url: '/api/anti/ticket',
      headers: { 'user-agent': UA },
      payload: { id: puzzle.id, nonce },
    });
    expect(ticketRes.statusCode).toBe(403);
  });
});

describe('Auth, dashboard, audit, ai/usage, and archive validation edge cases', () => {
  it('validates unauthenticated auth/2fa endpoints and empty /ai/ask', async () => {
    const checks: Array<{ method: 'GET' | 'POST' | 'PUT' | 'DELETE'; url: string; payload?: unknown; expected: number }> = [
      { method: 'PUT', url: '/api/auth/password', payload: { oldPassword: 'a', newPassword: 'b' }, expected: 401 },
      { method: 'POST', url: '/api/auth/logout-all', expected: 401 },
      { method: 'DELETE', url: '/api/auth/sessions/a1b2c3d4e5f6a7b8c9d0e1f2', expected: 401 },
      { method: 'GET', url: '/api/auth/2fa/status', expected: 401 },
      { method: 'POST', url: '/api/auth/2fa/setup', payload: { password: 'x' }, expected: 401 },
      { method: 'POST', url: '/api/auth/2fa/verify', payload: { code: '123456' }, expected: 401 },
      { method: 'POST', url: '/api/auth/2fa/disable', payload: { code: '123456' }, expected: 401 },
      { method: 'POST', url: '/api/ai/ask', payload: { question: '   ' }, expected: 400 },
    ];
    for (const c of checks) {
      const res = await app.inject({
        method: c.method,
        url: c.url,
        headers: signedHeaders(c.method, c.url),
        ...(c.payload !== undefined ? { payload: c.payload } : {}),
      });
      expect(res.statusCode, `${c.method} ${c.url}`).toBe(c.expected);
    }
  });

  it('clamps dashboard days and returns dual Dashboard.vue + legacy shape', async () => {
    expect(clampDays('7')).toBe(7);
    expect(clampDays('0')).toBe(14);
    expect(clampDays('999')).toBe(90);

    const spy = vi.spyOn(dbClient, 'getDb').mockReturnValue(
      createFakeDb({
        sessions: [{ jti: 'a1b2c3d4e5f6a7b8c9d0e1f2', user_id: 1, revoked: false, expires_at: new Date(Date.now() + 60_000) }],
        users: [{ id: 1, username: 'admin', nickname: 'Xalor', role: 'admin', totp_enabled: false }],
        articles: [{ cnt: 5 }],
        notes: [{ cnt: 3 }],
        projects: [{ cnt: 2 }],
        comments: [{ cnt: 1 }],
        messages: [{ cnt: 4 }],
        links: [{ cnt: 0 }],
        visits: [{ total_pv: 120, total_uv: 45, day: '2027-01-01', pv: 10, uv: 6 }],
      }) as never,
    );
    const token = signAdminJwt();
    try {
      const authHdr = (method: string, urlPath: string) =>
        signedHeaders(method, urlPath, { authorization: `Bearer ${token}` });

      const dashUrl = `/api/${env.adminPath}/stats/dashboard`;
      const dashRes = await app.inject({
        method: 'GET',
        url: `${dashUrl}?days=999`,
        headers: authHdr('GET', dashUrl),
      });
      expect(dashRes.statusCode).toBe(200);
      const dash = dashRes.json().data;
      expect(dash.days).toBe(90);
      expect(dash.totals).toEqual({ articles: 5, notes: 3, projects: 2 });
      expect(dash.articles).toBe(5);
      expect(Array.isArray(dash.visits)).toBe(true);
      expect(dash.visits).toEqual(dash.trend);
      expect(dash).toHaveProperty('active_bans');
      expect(dash).toHaveProperty('smtp_ready');
    } finally {
      spy.mockRestore();
    }
  });

  it('enforces confirm:true on DELETE /audit/logs and returns { items, total, list, pagination }', async () => {
    let deletedTable = '';
    const spy = vi.spyOn(dbClient, 'getDb').mockReturnValue(
      createFakeDb(
        {
          sessions: [{ jti: 'a1b2c3d4e5f6a7b8c9d0e1f2', user_id: 1, revoked: false, expires_at: new Date(Date.now() + 60_000) }],
          users: [{ id: 1, username: 'admin', nickname: 'Xalor', role: 'admin', totp_enabled: false }],
          audit_logs: [{ id: 1, action: 'AUTH LOGIN_OK', username: 'admin', cnt: 1 }],
        },
        { onDelete: (tbl) => { deletedTable = String(tbl); } },
      ) as never,
    );
    const token = signAdminJwt();
    try {
      const url = `/api/${env.adminPath}/audit/logs`;
      const listRes = await app.inject({
        method: 'GET',
        url,
        headers: signedHeaders('GET', url, { authorization: `Bearer ${token}` }),
      });
      expect(listRes.statusCode).toBe(200);
      const listData = listRes.json().data;
      expect(Array.isArray(listData.items)).toBe(true);
      expect(listData.items).toEqual(listData.list);
      expect(listData.total).toBe(1);
      expect(listData.pagination.total).toBe(1);

      const badDel = await app.inject({
        method: 'DELETE',
        url,
        headers: signedHeaders('DELETE', url, { authorization: `Bearer ${token}` }),
        payload: {},
      });
      expect(badDel.statusCode).toBe(400);
      expect(deletedTable).toBe('');

      const okDel = await app.inject({
        method: 'DELETE',
        url,
        headers: signedHeaders('DELETE', url, { authorization: `Bearer ${token}` }),
        payload: { confirm: true },
      });
      expect(okDel.statusCode).toBe(200);
      expect(deletedTable).toBe('audit_logs');
    } finally {
      spy.mockRestore();
    }
  });

  it('returns { totals, total_calls, total_tokens, list } on GET /ai/usage?days=N and flat array on GET /articles/archive', async () => {
    const spy = vi.spyOn(dbClient, 'getDb').mockReturnValue(
      createFakeDb({
        sessions: [{ jti: 'a1b2c3d4e5f6a7b8c9d0e1f2', user_id: 1, revoked: false, expires_at: new Date(Date.now() + 60_000) }],
        users: [{ id: 1, username: 'admin', nickname: 'Xalor', role: 'admin', totp_enabled: false }],
        ai_usage: [{ id: 1, calls: 2, total_tokens: 300, ok_calls: 2, avg_ms: 145 }],
        articles: [{ id: 10, title: 'Hello', slug: 'hello', published_at: '2026-10-01 12:00:00', created_at: '2026-10-01 12:00:00', category_name: 'Tech', category_color: '#b84426' }],
      }) as never,
    );
    const token = signAdminJwt();
    try {
      const usageUrl = `/api/${env.adminPath}/ai/usage`;
      const usageRes = await app.inject({
        method: 'GET',
        url: `${usageUrl}?days=7`,
        headers: signedHeaders('GET', usageUrl, { authorization: `Bearer ${token}` }),
      });
      expect(usageRes.statusCode).toBe(200);
      const u = usageRes.json().data;
      expect(u.days).toBe(7);
      expect(u.totals).toEqual({ calls: 2, total_tokens: 300, ok_calls: 2, avg_ms: 145 });
      expect(u.total_calls).toBe(2);
      expect(u.total_tokens).toBe(300);
      expect(Array.isArray(u.list)).toBe(true);

      const archRes = await app.inject({
        method: 'GET',
        url: '/api/articles/archive',
        headers: signedHeaders('GET', '/api/articles/archive'),
      });
      expect(archRes.statusCode).toBe(200);
      expect(Array.isArray(archRes.json().data)).toBe(true);
      expect(archRes.json().data[0].slug).toBe('hello');

      // /home/summary is exempt from ticket and returns aligned HomeSummaryData fields
      const homeRes = await app.inject({ method: 'GET', url: '/api/home/summary' });
      expect(homeRes.statusCode).toBe(200);
      const home = homeRes.json().data;
      expect(home).toHaveProperty('profile.site_name');
      expect(home).toHaveProperty('stats.articles');
      expect(home).toHaveProperty('stats.days');
      expect(Array.isArray(home.recent_articles)).toBe(true);
      expect(Array.isArray(home.recent_posts)).toBe(true);
    } finally {
      spy.mockRestore();
    }
  });
});

describe('Security regression tests (auditor #7/#8)', () => {
  it('blocks IPv4-mapped IPv6 hex-pair SSRF addresses', () => {
    expect(isPrivateIp('::ffff:7f00:1')).toBe(true);
    expect(isPrivateIp('::ffff:127.0.0.1')).toBe(true);
    expect(isPrivateIp('::ffff:a9fe:a9fe')).toBe(true);
    expect(isPrivateIp('0:0:0:0:0:ffff:7f00:1')).toBe(true);
    expect(isPrivateIp('::ffff:0808:0808')).toBe(false);
    expect(isPrivateUrl('http://[::ffff:127.0.0.1]/admin')).toBe(true);
    expect(isPrivateUrl('http://[::ffff:169.254.169.254]/latest/meta-data/')).toBe(true);
    expect(isPrivateUrl('https://api.openai.com/v1')).toBe(false);
  });

  it('never unescapes &lt;/&gt; back into raw HTML tags after sanitizeHtml', () => {
    const out = cleanMarkdown('text &lt;script&gt;alert(1)&lt;/script&gt; end');
    expect(out).not.toContain('<script>');
    expect(out).toContain('&lt;script&gt;');
  });

  it('rejects SVG uploads and checks AVIF major brands', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'xalor-upload-'));
    try {
      await expect(
        saveUploadedImage(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><circle r="2"/></svg>'), { baseDir: tmpDir }),
      ).rejects.toThrow(/SVG/);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
    expect(detectImageMime(Buffer.from([0, 0, 0, 24, ...Buffer.from('ftypavif')]))).toBe('image/avif');
    expect(detectImageMime(Buffer.from([0, 0, 0, 24, ...Buffer.from('ftypmp42')]))).toBeNull();
  });

  it('loads deployDrift.js cleanly as ESM', async () => {
    const drift = await import('../../scripts/lib/deployDrift.js');
    expect(typeof drift.assetsFromHtml).toBe('function');
    expect(typeof drift.cspCovers).toBe('function');
  });
});
