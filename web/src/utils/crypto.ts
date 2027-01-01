/** 客户端 AES-256-GCM 解密（与 server/src/services/crypto.ts 对齐） */
import { getTicket } from './pass';
import { getEncSalt } from './encSalt';

async function deriveKey(ticket: string, articleKey = ''): Promise<CryptoKey> {
  const material = articleKey ? `${ticket}|${articleKey}` : ticket;
  const hmacKey = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(getEncSalt()),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const raw = await crypto.subtle.sign('HMAC', hmacKey, new TextEncoder().encode(material));
  return crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['decrypt']);
}

export async function decryptContent(payload: string, ticket?: string, articleKey = ''): Promise<string> {
  try {
    const useTicket = ticket || getTicket();
    if (!useTicket || !payload) return '';
    const raw = Uint8Array.from(atob(payload), (c) => c.charCodeAt(0));
    if (raw.length < 28) return '';
    const iv = raw.subarray(0, 12);
    const tag = raw.subarray(12, 28);
    const data = raw.subarray(28);
    const key = await deriveKey(useTicket, articleKey);
    const input = new Uint8Array(data.length + tag.length);
    input.set(data, 0);
    input.set(tag, data.length);
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv, tagLength: 128 }, key, input);
    return new TextDecoder().decode(plain);
  } catch {
    return '';
  }
}
