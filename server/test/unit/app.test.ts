import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { digestHasLeadingZeros } from '../../src/services/pass.js';

let app: FastifyInstance;
const UA = 'XalorVitest/1.0';
const FP = crypto.createHash('sha256').update('vitest-device').digest('hex');

beforeAll(async () => {
  app = await buildApp();
  await app.ready();
});

afterAll(async () => {
  await app.close();
});

function solve(prefix: string, difficulty: number): number {
  for (let n = 0; n < 5_000_000; n++) {
    const hex = crypto.createHash('sha256').update(`${prefix}:${n}`).digest('hex');
    if (digestHasLeadingZeros(hex, difficulty)) return n;
  }
  throw new Error('Could not solve PoW');
}

describe('Fastify HTTP security & trust chain', () => {
  it('exposes /health/live without ticket', async () => {
    const res = await app.inject({ method: 'GET', url: '/health/live' });
    expect(res.statusCode).toBe(200);
    expect(res.json().code).toBe(0);
  });

  it('blocks unsigned /api/articles request', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/articles',
      headers: { 'user-agent': UA },
    });
    expect(res.statusCode).toBe(403);
  });

  it('completes full PoW -> ticket -> admin-path -> HMAC signature chain', async () => {
    const puzzleRes = await app.inject({
      method: 'GET',
      url: '/api/anti/puzzle',
      headers: { 'user-agent': UA, 'x-fp': FP },
    });
    expect(puzzleRes.statusCode).toBe(200);
    const puzzle = puzzleRes.json().data;
    const nonce = solve(puzzle.prefix, puzzle.difficulty);

    const ticketRes = await app.inject({
      method: 'POST',
      url: '/api/anti/ticket',
      headers: { 'user-agent': UA, 'x-fp': FP },
      payload: { id: puzzle.id, nonce },
    });
    expect(ticketRes.statusCode).toBe(200);
    const { token } = ticketRes.json().data;
    expect(token).toContain('.');

    // Replaying same puzzle must fail
    const replayRes = await app.inject({
      method: 'POST',
      url: '/api/anti/ticket',
      headers: { 'user-agent': UA, 'x-fp': FP },
      payload: { id: puzzle.id, nonce },
    });
    expect(replayRes.statusCode).toBe(403);

    // Fetching admin-path with ticket succeeds
    const adminPathRes = await app.inject({
      method: 'GET',
      url: '/api/anti/admin-path',
      headers: { 'user-agent': UA, 'x-fp': FP, 'x-pass': token },
    });
    expect(adminPathRes.statusCode).toBe(200);
    expect(adminPathRes.json().data.path).toBeTruthy();

    // Form token seed works
    const seedRes = await app.inject({
      method: 'GET',
      url: '/api/anti/seed?for=/comments',
      headers: { 'user-agent': UA, 'x-fp': FP },
    });
    expect(seedRes.statusCode).toBe(200);
    expect(seedRes.json().data.token).toContain('.');
  });
});
