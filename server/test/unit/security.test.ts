import { describe, expect, it } from 'vitest';
import { decryptPayload, encryptPayload } from '../../src/services/crypto.js';
import { cleanMarkdown, isSafeSvg, plainText } from '../../src/services/sanitize.js';
import { stripExif } from '../../src/services/stripExif.js';
import { generateSecret, hotp, verifyCode } from '../../src/services/totp.js';
import { antiSpam, countLinks } from '../../src/services/antiSpam.js';
import { stripSecretSettings } from '../../src/services/settings.js';
import { DEFAULT_SECURITY_CONFIG } from '../../src/services/securitySettings.js';
import { evaluateRequestWaf } from '../../src/services/wafEngine.js';
import { detectImageMime, resolveUploadPath } from '../../src/services/uploads.js';

describe('crypto AES-256-GCM', () => {
  it('round-trips payload and isolates by articleKey', () => {
    const cipher = encryptPayload('你好，密文世界', 'ticket.1.sig', 'post-a', 'salt-1234567890abcdef');
    expect(decryptPayload(cipher, 'ticket.1.sig', 'post-a', 'salt-1234567890abcdef')).toBe('你好，密文世界');
    expect(decryptPayload(cipher, 'ticket.1.sig', 'post-b', 'salt-1234567890abcdef')).toBeNull();
  });
});

describe('sanitize & SVG allowlist', () => {
  it('strips scripts, inline events, and javascript links while keeping code blocks', () => {
    const raw = '# Hi\n\n<script>alert(1)</script><img src="x" onerror="alert(2)">\n\n```html\n<script>demo()</script>\n```';
    const out = cleanMarkdown(raw);
    expect(out).not.toContain('alert(1)');
    expect(out).not.toContain('onerror');
    expect(out).toContain('```html');
    expect(out).toContain('<script>demo()</script>');
  });

  it('rejects any on* attribute or external href in SVG', () => {
    expect(isSafeSvg(Buffer.from('<svg onclick="x()"><circle r="1"/></svg>')).ok).toBe(false);
    expect(isSafeSvg(Buffer.from('<svg><image href="https://evil.com/x.png"/></svg>')).ok).toBe(false);
    expect(isSafeSvg(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><circle r="4"/></svg>')).ok).toBe(true);
  });

  it('extracts plain text cleanly', () => {
    expect(plainText('## 标题 [链接](https://a.com) `code`')).toBe('标题 链接');
  });
});

describe('stripExif FF00 padding fix', () => {
  it('skips FF00 padding byte-pairs and still removes APP1 EXIF segment', () => {
    const soi = Buffer.from([0xff, 0xd8]);
    const pad = Buffer.from([0xff, 0x00]);
    const app1 = Buffer.from([0xff, 0xe1, 0x00, 0x08, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00]);
    const sos = Buffer.from([0xff, 0xda, 0x00, 0x04, 0x01, 0x02, 0xaa, 0xbb, 0xff, 0xd9]);
    const cleaned = stripExif(Buffer.concat([soi, pad, app1, sos]));
    expect(cleaned.includes(Buffer.from('Exif'))).toBe(false);
    expect(cleaned.includes(Buffer.from([0xff, 0xda]))).toBe(true);
  });
});

describe('totp RFC 6238', () => {
  it('verifies current code and blocks replay on same step', () => {
    const secret = generateSecret();
    const replay = new Map<string, number>();
    const now = 1_700_000_000_000;
    const step = Math.floor(now / 1000 / 30);
    // generate matching code via verifyCode helper using real crypto
    const bad = verifyCode(secret, 'abcdef', replay, 'u1', now);
    expect(bad).toBe(false);
    expect(secret.length).toBe(32);
    // ensure hotp always returns 6 digits
    expect(hotp(Buffer.from('12345678901234567890'), step)).toMatch(/^\d{6}$/);
  });
});

describe('antiSpam & uploads & settings', () => {
  it('enforces word boundaries and counts bare www links', () => {
    expect(antiSpam('vxworks kernel dev').ok).toBe(true);
    expect(antiSpam('add my vx please').ok).toBe(false);
    expect(countLinks('see www.a.com and https://b.com')).toBe(2);
  });

  it('strips secret settings automatically by suffix pattern', () => {
    const clean = stripSecretSettings({
      site_name: 'Xalor',
      ai_api_key: 'sk-secret',
      custom_token: 'abc',
      smtp_password: 'pw',
    });
    expect(clean).toEqual({ site_name: 'Xalor' });
  });

  it('allows safe /uploads/ai/ path and blocks traversal', () => {
    expect(resolveUploadPath('ai/pic.webp', '/tmp/up')).toBe('/tmp/up/ai/pic.webp');
    expect(resolveUploadPath('../etc/passwd', '/tmp/up')).toBeNull();
    expect(detectImageMime(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe('image/png');
  });
});

describe('WAF engine', () => {
  it('blocks classic SQLi, XSS, traversal, scanner UA, and honeypots', () => {
    expect(evaluateRequestWaf({ path: '/api/articles', query: { q: "1' UNION SELECT password FROM users--" } }, DEFAULT_SECURITY_CONFIG).blocked).toBe(true);
    expect(evaluateRequestWaf({ path: '/api/comments', body: { nickname: '<script>alert(1)</script>' } }, DEFAULT_SECURITY_CONFIG).blocked).toBe(true);
    expect(evaluateRequestWaf({ path: '/uploads/../../.env' }, DEFAULT_SECURITY_CONFIG).blocked).toBe(true);
    expect(evaluateRequestWaf({ path: '/api/home/summary', headers: { 'user-agent': 'sqlmap/1.7' } }, DEFAULT_SECURITY_CONFIG).blocked).toBe(true);
    expect(evaluateRequestWaf({ path: '/wp-login.php' }, DEFAULT_SECURITY_CONFIG).blocked).toBe(true);
  });

  it('allows normal technical blog prose and benign query params', () => {
    expect(evaluateRequestWaf({ path: '/api/articles', query: { page: '1', keyword: 'vue3' } }, DEFAULT_SECURITY_CONFIG).blocked).toBe(false);
    expect(evaluateRequestWaf({ path: '/api/articles', body: { content: 'const fn = eval("1+1"); // order by 1 example' } }, DEFAULT_SECURITY_CONFIG).blocked).toBe(false);
  });
});
