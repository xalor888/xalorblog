/**
 * 输入与 SVG 白名单清洗服务（修复旧 cleanMarkdown 放行 on* 与 SVG 仅枚举 5 个事件的隐患）
 */
import sanitizeHtml from 'sanitize-html';
import { escapeLike, safeCover, safeEmail, safeUploadRel, safeUrl, sliceSafe } from '@xalor/shared';

export { escapeLike, safeCover, safeEmail, safeUploadRel, safeUrl, sliceSafe };

export function cleanText(input: unknown, maxLen = 2000): string {
  if (typeof input !== 'string') return '';
  const cleaned = sanitizeHtml(input, {
    allowedTags: [],
    allowedAttributes: {},
    disallowedTagsMode: 'discard',
  });
  return sliceSafe(cleaned.trim(), maxLen);
}

export function cleanLine(input: unknown, maxLen = 100): string {
  return cleanText(input, maxLen).replace(/[\r\n]+/g, ' ').trim();
}

const BAD_MD_TAGS = ['script', 'iframe', 'object', 'embed', 'applet', 'style', 'form', 'base', 'meta', 'link'];

/**
 * 清洗 Markdown 原文：
 * - 丢弃可执行/嵌入高危标签；
 * - 剔除所有 HTML 标签上的 `on*` 事件属性与 `javascript:` / `vbscript:` / `data:text/html` 协议；
 * - 同时保留正常 Markdown 语法（含 fenced code block、表格、引用与常规排版 HTML）。
 */
export function cleanMarkdown(input: unknown, maxLen = 100_000): string {
  if (typeof input !== 'string') return '';
  // 先保护 fenced code blocks，防止示例代码里的 `<script>`/`onclick=` 被剥掉
  const blocks: string[] = [];
  const shielded = input.replace(/(```[\s\S]*?```|~~~[\s\S]*?~~~)/g, (m) => {
    const token = `__XALOR_CODE_BLOCK_${blocks.length}__`;
    blocks.push(m);
    return token;
  });

  const cleaned = sanitizeHtml(shielded, {
    allowedTags: [
      'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'br', 'hr',
      'strong', 'b', 'em', 'i', 'u', 's', 'del', 'mark', 'sub', 'sup',
      'ul', 'ol', 'li', 'blockquote', 'pre', 'code',
      'table', 'thead', 'tbody', 'tr', 'th', 'td',
      'a', 'img', 'figure', 'figcaption', 'details', 'summary', 'div', 'span',
    ],
    allowedAttributes: {
      a: ['href', 'title', 'target', 'rel'],
      img: ['src', 'alt', 'title', 'width', 'height', 'loading'],
      details: ['open'],
      code: ['class'],
      pre: ['class'],
      span: ['class'],
      div: ['class'],
      th: ['align', 'colspan', 'rowspan'],
      td: ['align', 'colspan', 'rowspan'],
    },
    allowedSchemes: ['http', 'https', 'mailto'],
    allowedSchemesByTag: {
      img: ['http', 'https'],
      a: ['http', 'https', 'mailto'],
    },
    allowProtocolRelative: false,
    disallowedTagsMode: 'discard',
    nonTextTags: BAD_MD_TAGS,
    exclusiveFilter: (frame) => BAD_MD_TAGS.includes(frame.tag),
  });

  // 还原代码块 + 兜底移除任何残留的 HTML 实体转义影响
  const restored = cleaned
    .replace(/__XALOR_CODE_BLOCK_(\d+)__/g, (_, i) => blocks[Number(i)] ?? '')
    .replace(/&gt;/g, '>')
    .replace(/&lt;/g, '<')
    .replace(/&amp;/g, '&');

  return sliceSafe(restored.trim(), maxLen);
}

/** 严苛白名单校验上传的 SVG 内容（杜绝任意 on* 事件 / foreignObject / script / 外部引用） */
export function isSafeSvg(svgBuffer: Buffer): { ok: boolean; reason?: string } {
  const text = svgBuffer.toString('utf8');
  if (/<script\b|<foreignObject\b|<iframe\b|<object\b|<embed\b|<!ENTITY|<!DOCTYPE/i.test(text)) {
    return { ok: false, reason: 'SVG 包含不允许的可执行或实体标签' };
  }
  if (/\bon[a-z]+\s*=/i.test(text)) {
    return { ok: false, reason: 'SVG 不允许事件处理器属性' };
  }
  if (/(?:javascript|vbscript|data\s*:\s*text\/html)\s*:/i.test(text)) {
    return { ok: false, reason: 'SVG 包含危险伪协议' };
  }
  if (/(?:xlink:href|href)\s*=\s*["']\s*(?:https?:|\/\/)/i.test(text)) {
    return { ok: false, reason: 'SVG 不允许外部资源引用' };
  }
  return { ok: true };
}

/** 从 Markdown 剥离格式提取纯文本摘要 */
export function plainText(md: unknown): string {
  if (!md) return '';
  return String(md)
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/~~~[\s\S]*?~~~/g, ' ')
    .replace(/`[^`]*`/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/^[>#\-*+=\s]+/gm, ' ')
    .replace(/[*_~|#]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
