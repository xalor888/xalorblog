/** PoW 工作量证明求解器（MessageChannel 让步 + 自适应批大小） */
const ENCODER = new TextEncoder();
const BATCH_TARGET_MS = 4;
const MIN_BATCH = 64;
const MAX_BATCH = 8192;

let yieldChannel: MessageChannel | null = null;
function yieldToLoop(): Promise<void> {
  if (typeof MessageChannel === 'function') {
    if (!yieldChannel) yieldChannel = new MessageChannel();
    const ch = yieldChannel;
    return new Promise((resolve) => {
      ch.port1.onmessage = () => resolve();
      ch.port2.postMessage(null);
    });
  }
  return new Promise((r) => setTimeout(r, 0));
}

async function sha256LeadingZeros(text: string, difficulty: number): Promise<boolean> {
  const buf = await crypto.subtle.digest('SHA-256', ENCODER.encode(text));
  const bytes = new Uint8Array(buf);
  const full = Math.floor(difficulty / 8);
  for (let i = 0; i < full; i++) {
    if (bytes[i] !== 0) return false;
  }
  const remain = difficulty % 8;
  if (remain > 0 && (bytes[full] >> (8 - remain)) !== 0) return false;
  return true;
}

export async function solvePow(
  prefix: string,
  difficulty: number,
  onProgress?: (attempts: number) => void,
): Promise<string> {
  let nonce = 0;
  let batchSize = 512;
  let hps = 0;
  const clock = typeof performance !== 'undefined' && performance.now ? () => performance.now() : () => Date.now();

  while (true) {
    onProgress?.(nonce);
    const batch: number[] = [];
    for (let i = 0; i < batchSize; i++) batch.push(nonce + i);

    const started = clock();
    const results = await Promise.all(batch.map((n) => sha256LeadingZeros(`${prefix}:${n}`, difficulty)));
    const idx = results.findIndex(Boolean);
    if (idx !== -1) return String(nonce + idx);

    nonce += batchSize;
    const elapsed = Math.max(clock() - started, 0.05);
    const measured = batchSize / elapsed;
    hps = hps ? hps * 0.7 + measured * 0.3 : measured;
    batchSize = Math.max(MIN_BATCH, Math.min(MAX_BATCH, Math.round(hps * BATCH_TARGET_MS)));
    await yieldToLoop();
    if (nonce > 0xffffffff) throw new Error('PoW 求解失败');
  }
}
