/**
 * 传输层内容加密：AES-256-GCM
 * 密钥 = HMAC-SHA256(encSalt, passTicket[|articleKey])
 * 格式 = base64( iv(12B) | tag(16B) | ciphertext )
 */
import crypto from 'node:crypto';
import { env } from '../env.js';

const ALGO = 'aes-256-gcm';
const TAG_LEN = 16;
const IV_LEN = 12;

export function keyMaterial(passTicket: string, articleKey?: string | number | null): string {
  const ticket = String(passTicket || '');
  const extra = articleKey == null || articleKey === '' ? '' : `|${articleKey}`;
  return ticket + extra;
}

export function deriveKey(passTicket: string, articleKey?: string | number | null, salt = env.security.encSalt): Buffer {
  return crypto.createHmac('sha256', salt).update(keyMaterial(passTicket, articleKey)).digest();
}

export function encryptPayload(
  plaintext: string,
  passTicket: string,
  articleKey?: string | number | null,
  salt = env.security.encSalt,
): string {
  const key = deriveKey(passTicket, articleKey, salt);
  const iv = crypto.randomBytes(IV_LEN);
  const cipher = crypto.createCipheriv(ALGO, key, iv);
  const enc = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, enc]).toString('base64');
}

export function decryptPayload(
  payload: string,
  passTicket: string,
  articleKey?: string | number | null,
  salt = env.security.encSalt,
): string | null {
  try {
    const buf = Buffer.from(payload, 'base64');
    if (buf.length < IV_LEN + TAG_LEN) return null;
    const iv = buf.subarray(0, IV_LEN);
    const tag = buf.subarray(IV_LEN, IV_LEN + TAG_LEN);
    const data = buf.subarray(IV_LEN + TAG_LEN);
    const key = deriveKey(passTicket, articleKey, salt);
    const decipher = crypto.createDecipheriv(ALGO, key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

export function signRequestHmac(secret: string, data: string): string {
  return crypto.createHmac('sha256', secret).update(data).digest('hex');
}

export function timingSafeEqualStr(a: string, b: string): boolean {
  const bufA = Buffer.from(String(a), 'utf8');
  const bufB = Buffer.from(String(b), 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}
