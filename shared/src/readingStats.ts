/**
 * 前后端唯一的字数与阅读时长计算公式
 * 口径：中文字符 350 字/分钟 + 英文/数字词 250 词/分钟（至少 1 分钟）
 */

export const CN_CHARS_PER_MIN = 350;
export const EN_WORDS_PER_MIN = 250;

export interface WordStats {
  cn: number;
  en: number;
  total: number;
  readingMinutes: number;
}

/** 剥除代码块、行内代码与常见 Markdown 符号，保留自然阅读文本 */
export function stripMarkdownSyntax(input: string): string {
  if (!input) return '';
  return String(input)
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/~~~[\s\S]*?~~~/g, ' ')
    .replace(/`[^`]*`/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/^[>#\-*+=\s]+/gm, ' ')
    .replace(/[*_~|#]+/g, ' ');
}

export function countWords(input: string): WordStats {
  const plain = stripMarkdownSyntax(input);
  const cjkRe = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g;
  const cnMatches = plain.match(cjkRe);
  const cn = cnMatches ? cnMatches.length : 0;
  const withoutCn = plain.replace(cjkRe, ' ');
  const enMatches = withoutCn.match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g);
  const en = enMatches ? enMatches.length : 0;
  const total = cn + en;
  const rawMin = cn / CN_CHARS_PER_MIN + en / EN_WORDS_PER_MIN;
  const readingMinutes = total === 0 ? 0 : Math.max(1, Math.ceil(rawMin));
  return { cn, en, total, readingMinutes };
}

export function readingMinutes(input: string): number {
  const { readingMinutes: mins } = countWords(input);
  return Math.max(1, mins);
}

export function articleReadingMinutes(article: {
  reading_minutes?: number | null;
  word_count?: number | null;
  content?: string | null;
  summary?: string | null;
}): number {
  if (typeof article.reading_minutes === 'number' && article.reading_minutes > 0) {
    return Math.ceil(article.reading_minutes);
  }
  if (typeof article.word_count === 'number' && article.word_count > 0) {
    return Math.max(1, Math.ceil(article.word_count / CN_CHARS_PER_MIN));
  }
  const source = article.content || article.summary || '';
  return readingMinutes(source);
}
