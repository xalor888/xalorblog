/**
 * RFC 6238 TOTP 两步验证（纯 Node crypto 实现，含防重放）
 */
import crypto from 'node:crypto';

const STEP = 30;
const DIGITS = 6;
const WINDOW = 1;
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function generateSecret(length = 32): string {
  const bytes = crypto.randomBytes(Math.ceil((length * 5) / 8));
  let secret = '';
  for (let i = 0; i < length; i++) {
    const bitIndex = i * 5;
    const byteIndex = Math.floor(bitIndex / 8);
    const offset = bitIndex % 8;
    const value =
      offset <= 3
        ? (bytes[byteIndex] >> (3 - offset)) & 0x1f
        : ((bytes[byteIndex] << (offset - 3)) | (bytes[byteIndex + 1] >> (11 - offset))) & 0x1f;
    secret += ALPHABET[value];
  }
  return secret;
}

function base32Decode(input: string): Buffer {
  const clean = String(input).toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function hotp(secretBuffer: Buffer, counter: number): string {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const hmac = crypto.createHmac('sha1', secretBuffer).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(code % 10 ** DIGITS).padStart(DIGITS, '0');
}

export function currentStep(now = Date.now()): number {
  return Math.floor(now / 1000 / STEP);
}

export function otpauthUri(secret: string, account: string, issuer = 'Xalor Blog'): string {
  const params = new URLSearchParams({
    secret,
    issuer,
    algorithm: 'SHA1',
    digits: String(DIGITS),
    period: String(STEP),
  });
  return `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(account)}?${params.toString()}`;
}

export function verifyCode(
  secret: string,
  code: string,
  replayGuard?: Map<string, number>,
  guardKey?: string,
  now = Date.now(),
): boolean {
  if (typeof code !== 'string' || !/^\d{6}$/.test(code.trim())) return false;
  const trimmed = code.trim();
  const secretBuffer = base32Decode(secret);
  if (secretBuffer.length === 0) return false;
  const step = currentStep(now);
  for (let offset = -WINDOW; offset <= WINDOW; offset++) {
    const candidateStep = step + offset;
    if (candidateStep < 0) continue;
    const expected = hotp(secretBuffer, candidateStep);
    const a = Buffer.from(trimmed, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      if (replayGuard && guardKey) {
        const last = replayGuard.get(guardKey) ?? -1;
        if (candidateStep <= last) return false;
        replayGuard.set(guardKey, candidateStep);
      }
      return true;
    }
  }
  return false;
}
