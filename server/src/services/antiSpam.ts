/**
 * 反垃圾内容过滤（词边界 + 正则转义 + 动态敏感词/豁免词）
 */

export const SENSITIVE_WORDS = [
  '加微信', '加qq', '加Q', 'vx', '薇信', '威信号', '微信号', 'weixin', 'wechat',
  '私聊我', '私信我', '联系客服',
  '博彩', '赌博', '六合彩', '电竞下注', '开奖', '走势图',
  '套现', '办证', '代开发票',
  '色情', '裸聊', '约炮', '一夜情', '迷药', '催情', '援交', '包养',
  'seo优化', '百度推广', '排名优化',
];

const LATIN_WORD_RE = /^[a-z0-9+]+$/i;

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export interface SpamHookConfig {
  getCustomWords: () => string[];
  isAllowedText: (text: string, word: string) => boolean;
}

const defaultHook: SpamHookConfig = {
  getCustomWords: () => [],
  isAllowedText: () => false,
};

let hook: SpamHookConfig = defaultHook;
export function configureAntiSpam(custom: SpamHookConfig): void {
  hook = custom;
}

export function checkSensitive(text: string): string[] {
  if (typeof text !== 'string' || !text.length) return [];
  const lower = text.toLowerCase();
  const words = SENSITIVE_WORDS.concat(hook.getCustomWords());
  const hits: string[] = [];
  for (const w of words) {
    const word = String(w || '').toLowerCase();
    if (!word) continue;
    const matched = LATIN_WORD_RE.test(word)
      ? new RegExp(`(?<![a-z0-9])${escapeRegExp(word)}(?![a-z0-9])`, 'i').test(lower)
      : lower.includes(word);
    if (matched && !hook.isAllowedText(text, word)) hits.push(w);
  }
  return hits;
}

export function countLinks(text: string): number {
  if (typeof text !== 'string') return 0;
  const matches = text.match(/https?:\/\/[^\s]+|www\.[a-z0-9-]+(\.[a-z0-9-]+)+[^\s]*/gi);
  return matches ? matches.length : 0;
}

export function antiSpam(text: string, maxLinks = 3): { ok: boolean; reason?: string } {
  const hits = checkSensitive(text);
  if (hits.length) {
    return { ok: false, reason: `内容包含不当关键词：${hits[0]}` };
  }
  const links = countLinks(text);
  if (links > maxLinks) {
    return { ok: false, reason: `内容中链接过多（${links} 个，最多 ${maxLinks} 个）` };
  }
  return { ok: true };
}
