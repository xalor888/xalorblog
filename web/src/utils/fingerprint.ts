/** 浏览器设备指纹（稳定 32 位 hex，写入 localStorage 兼容跨刷新复用） */
const FP_KEY = 'xalor_fp_v1';
let cachedFp = '';

async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function getFingerprint(): Promise<string> {
  if (cachedFp) return cachedFp;
  try {
    const saved = localStorage.getItem(FP_KEY);
    if (saved && /^[a-f0-9]{32,128}$/i.test(saved)) {
      cachedFp = saved;
      return cachedFp;
    }
  } catch { /* ignore */ }

  const raw = [
    navigator.userAgent,
    navigator.language,
    `${screen.width}x${screen.height}x${screen.colorDepth}`,
    Intl.DateTimeFormat().resolvedOptions().timeZone || '',
    String(navigator.hardwareConcurrency || 0),
    crypto.randomUUID ? crypto.randomUUID() : String(Math.random()),
  ].join('|');

  cachedFp = await sha256Hex(raw);
  try {
    localStorage.setItem(FP_KEY, cachedFp);
  } catch { /* ignore */ }
  return cachedFp;
}
