/**
 * 请求签名唯一实现（与 server/src/services/pass.ts verifyRequestSignature 严格一致）：
 * HMAC-SHA256(ticket, `${METHOD}|${fullApiPath}|${ts}|${nonce}`)
 */
const API_PREFIX = ((import.meta.env && import.meta.env.VITE_API_PREFIX) || '/api').replace(/\/+$/, '');

function randomNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function normalizeSignPath(url: string, hasPrefix = false): string {
  const pathOnly = String(url || '').split('?')[0];
  if (hasPrefix) return pathOnly.startsWith('/') ? pathOnly : `/${pathOnly}`;
  const rel = pathOnly.startsWith('/') ? pathOnly : `/${pathOnly}`;
  return `${API_PREFIX}${rel}`;
}

export async function buildRequestSignature(opts: {
  ticket: string;
  method: string;
  url: string;
  hasPrefix?: boolean;
}): Promise<{ ts: string; sig: string; nonce: string }> {
  if (!opts.ticket) throw new Error('尚未取得访问票据，无法签名请求');
  const ts = String(Date.now());
  const nonce = randomNonce();
  const fullPath = normalizeSignPath(opts.url, opts.hasPrefix);
  const msg = `${opts.method.toUpperCase()}|${fullPath}|${ts}|${nonce}`;
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(opts.ticket),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sigBuf = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(msg));
  const sig = Array.from(new Uint8Array(sigBuf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return { ts, sig, nonce };
}
