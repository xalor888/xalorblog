/**
 * 轻量 SSE 流式读取器（与 client.ts 请求头契约严格一致：X-Fp / X-Pass / X-Timestamp / X-Sig / X-Nonce / Bearer）
 */
import { ensurePass, getTicket } from '@/utils/pass';
import { getFingerprint } from '@/utils/fingerprint';
import { getAuthToken } from '@/utils/authSession';
import { buildRequestSignature } from '@/utils/requestSignature';

const API_PREFIX = ((import.meta.env && import.meta.env.VITE_API_PREFIX) || '/api').replace(/\/+$/, '');

export interface AiSseEvent {
  type: string;
  [key: string]: unknown;
}

export async function readAiSse(
  apiRelativePath: string,
  body: Record<string, unknown>,
  opts: {
    auth?: boolean;
    signal?: AbortSignal;
    onEvent: (ev: AiSseEvent) => void;
  },
): Promise<void> {
  const relPath = apiRelativePath.startsWith('/') ? apiRelativePath : `/${apiRelativePath}`;
  const fullUrl = `${API_PREFIX}${relPath}`;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'text/event-stream',
  };

  try {
    await ensurePass();
    const ticket = getTicket();
    const fp = await getFingerprint();
    if (fp) headers['X-Fp'] = fp;
    if (ticket) {
      headers['X-Pass'] = ticket;
      const { ts, sig, nonce } = await buildRequestSignature({
        ticket,
        method: 'POST',
        url: relPath,
      });
      headers['X-Timestamp'] = ts;
      headers['X-Sig'] = sig;
      headers['X-Nonce'] = nonce;
    }
  } catch { /* 本地无 PoW 环境平滑放行 */ }

  if (opts.auth) {
    const token = getAuthToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(fullUrl, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: opts.signal,
  });

  if (!res.ok) {
    let msg = `请求失败 (${res.status})`;
    try {
      const json = (await res.json()) as { message?: string };
      if (json?.message) msg = json.message;
    } catch { /* ignore */ }
    throw new Error(msg);
  }

  const ct = res.headers.get('content-type') || '';
  if (ct.includes('application/json')) {
    const json = (await res.json()) as { code?: number; message?: string; data?: Record<string, unknown> };
    if (json.code && json.code !== 0) {
      throw new Error(json.message || 'AI 请求失败');
    }
    const d = json.data || {};
    if (d.session_token) opts.onEvent({ type: 'session', token: d.session_token });
    if (Array.isArray(d.sources)) opts.onEvent({ type: 'citations', items: d.sources });
    if (typeof d.answer === 'string') opts.onEvent({ type: 'text', delta: d.answer });
    opts.onEvent({ type: 'done' });
    return;
  }

  if (!res.body) throw new Error('浏览器不支持流式响应');
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data:')) continue;
      const raw = trimmed.slice(5).trim();
      if (!raw || raw === '[DONE]') continue;
      try {
        const parsed = JSON.parse(raw) as AiSseEvent;
        if (parsed && typeof parsed.type === 'string') opts.onEvent(parsed);
      } catch {
        continue;
      }
    }
  }
}
