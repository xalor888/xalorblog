import client from '@/api/client';

const TOKEN_MAX_AGE = 5 * 60 * 1000;
const MIN_SUBMIT_AGE = 2100;

interface TokenEntry {
  token: string;
  hpField: string;
  ts: number;
}

const cachedByPath = new Map<string, TokenEntry>();
const inflightByPath = new Map<string, Promise<TokenEntry>>();

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

async function waitReady(entry: TokenEntry): Promise<TokenEntry> {
  const issued = Number(entry.token.split('.')[0]) || entry.ts;
  const wait = MIN_SUBMIT_AGE - (Date.now() - issued);
  if (wait > 0) await sleep(wait);
  return entry;
}

export async function getFormTokenInfo(forPath = '/comments', opts: { silent?: boolean } = {}): Promise<TokenEntry> {
  const hit = cachedByPath.get(forPath);
  if (hit && Date.now() - hit.ts < TOKEN_MAX_AGE) return waitReady(hit);
  const running = inflightByPath.get(forPath);
  if (running) return running.then(waitReady);

  const task = client
    .get<unknown, { token: string; hp_field?: string }>('/anti/seed', {
      params: { for: forPath },
      silent: opts.silent === true,
    } as never)
    .then((data) => {
      const entry: TokenEntry = {
        token: data.token,
        hpField: data.hp_field || 'hp_contact_note',
        ts: Date.now(),
      };
      cachedByPath.set(forPath, entry);
      return entry;
    })
    .finally(() => {
      inflightByPath.delete(forPath);
    });
  inflightByPath.set(forPath, task);
  return task.then(waitReady);
}

export function refreshFormToken(forPath?: string): void {
  if (forPath) cachedByPath.delete(forPath);
  else cachedByPath.clear();
}
