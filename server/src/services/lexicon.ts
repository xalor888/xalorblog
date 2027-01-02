/**
 * 基于 mint-filter (Aho-Corasick 自动机，MIT) 的统一开源敏感词匹配引擎
 * 词源：konsheng/Sensitive-lexicon (MIT)，已针对技术博客剔除易误伤短词与日常词汇
 * 支持后台动态配置自定义屏蔽词（ai_custom_blocklist）与豁免白名单（ai_custom_allowlist）
 */
import { Mint } from 'mint-filter';
import rawLexicon from '../data/lexicon.json' with { type: 'json' };

export const LEXICON_SOURCE = String(rawLexicon.source || 'konsheng/Sensitive-lexicon');
const adsMatcher = new Mint(rawLexicon.ads.map((w) => w.toLowerCase()));
const pornMatcher = new Mint(rawLexicon.porn.map((w) => w.toLowerCase()));
const terrorMatcher = new Mint(rawLexicon.terror.map((w) => w.toLowerCase()));

export const LEXICON_COUNTS = {
  ads: rawLexicon.ads.length,
  porn: rawLexicon.porn.length,
  terror: rawLexicon.terror.length,
  total: rawLexicon.ads.length + rawLexicon.porn.length + rawLexicon.terror.length,
};

export function parseWordList(raw: unknown): string[] {
  if (typeof raw !== 'string') return [];
  return [...new Set(raw.split(/[\n,，;；]+/).map((s) => s.trim().toLowerCase()).filter((s) => s.length >= 2))];
}

const customCache = new Map<string, Mint>();
function getCustomMatcher(raw: string): Mint | null {
  if (!raw.trim()) return null;
  let m = customCache.get(raw);
  if (m) return m;
  const words = parseWordList(raw);
  if (!words.length) return null;
  if (customCache.size > 20) customCache.clear();
  m = new Mint(words);
  customCache.set(raw, m);
  return m;
}

export interface LexiconHits {
  ads: string[];
  porn: string[];
  terror: string[];
  custom: string[];
}

export function matchLexicon(
  normalizedText: string,
  opts: { customBlocklist?: string; customAllowlist?: string } = {},
): LexiconHits {
  const allow = new Set(parseWordList(opts.customAllowlist || ''));
  const filterAllow = (words: string[]) => {
    const uniq = [...new Set(words)];
    return allow.size ? uniq.filter((w) => !allow.has(w)) : uniq;
  };

  const ads = filterAllow(adsMatcher.filter(normalizedText, { replace: false }).words);
  const porn = filterAllow(pornMatcher.filter(normalizedText, { replace: false }).words);
  const terror = filterAllow(terrorMatcher.filter(normalizedText, { replace: false }).words);
  const customMatcher = getCustomMatcher(opts.customBlocklist || '');
  const custom = customMatcher ? filterAllow(customMatcher.filter(normalizedText, { replace: false }).words) : [];

  return { ads, porn, terror, custom };
}
