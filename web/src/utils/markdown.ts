/**
 * 安全 Markdown 渲染引擎：动态按需导入 marked / highlight.js / DOMPurify，
 * 首屏不打包进 entry chunk；带 LRU 缓存、TOC 提取、代码复制工具栏。
 */
export interface TocItem {
  id: string;
  text: string;
  level: number;
}

export interface RenderedMarkdown {
  html: string;
  toc: TocItem[];
}

const CACHE_MAX = 60;
const cache = new Map<string, RenderedMarkdown>();

let depsPromise: Promise<{
  Marked: typeof import('marked').Marked;
  hljs: typeof import('highlight.js').default;
  DOMPurify: typeof import('dompurify').default;
}> | null = null;

async function loadDeps() {
  if (!depsPromise) {
    depsPromise = Promise.all([
      import('marked'),
      import('highlight.js/lib/core'),
      import('dompurify'),
      import('highlight.js/lib/languages/javascript'),
      import('highlight.js/lib/languages/typescript'),
      import('highlight.js/lib/languages/python'),
      import('highlight.js/lib/languages/bash'),
      import('highlight.js/lib/languages/json'),
      import('highlight.js/lib/languages/css'),
      import('highlight.js/lib/languages/xml'),
      import('highlight.js/lib/languages/sql'),
      import('highlight.js/lib/languages/go'),
      import('highlight.js/lib/languages/rust'),
      import('highlight.js/lib/languages/yaml'),
    ]).then(([markedMod, hljsMod, domPurifyMod, js, ts, py, bash, json, css, xml, sql, go, rust, yaml]) => {
      const hljs = hljsMod.default;
      hljs.registerLanguage('javascript', js.default);
      hljs.registerLanguage('js', js.default);
      hljs.registerLanguage('typescript', ts.default);
      hljs.registerLanguage('ts', ts.default);
      hljs.registerLanguage('python', py.default);
      hljs.registerLanguage('py', py.default);
      hljs.registerLanguage('bash', bash.default);
      hljs.registerLanguage('sh', bash.default);
      hljs.registerLanguage('shell', bash.default);
      hljs.registerLanguage('json', json.default);
      hljs.registerLanguage('css', css.default);
      hljs.registerLanguage('html', xml.default);
      hljs.registerLanguage('xml', xml.default);
      hljs.registerLanguage('sql', sql.default);
      hljs.registerLanguage('go', go.default);
      hljs.registerLanguage('rust', rust.default);
      hljs.registerLanguage('yaml', yaml.default);
      hljs.registerLanguage('yml', yaml.default);
      const DOMPurify = domPurifyMod.default;
      DOMPurify.addHook('afterSanitizeAttributes', (node) => {
        if (node.tagName === 'A') {
          const href = node.getAttribute('href') || '';
          if (/^\/\//.test(href)) {
            node.setAttribute('href', '#');
          }
          if (node.getAttribute('target') === '_blank') {
            node.setAttribute('rel', 'noopener noreferrer');
          }
        }
      });
      return {
        Marked: markedMod.Marked,
        hljs,
        DOMPurify,
      };
    });
  }
  return depsPromise;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function slugifyHeading(text: string, used: Map<string, number>): string {
  const base = text
    .toLowerCase()
    .replace(/<[^>]+>/g, '')
    .trim()
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .replace(/\s+/g, '-')
    .slice(0, 64) || 'section';
  const count = used.get(base) || 0;
  used.set(base, count + 1);
  return count ? `${base}-${count}` : base;
}

export async function renderMarkdown(source: string): Promise<RenderedMarkdown> {
  const raw = String(source || '');
  if (!raw.trim()) return { html: '', toc: [] };
  const hit = cache.get(raw);
  if (hit) {
    cache.delete(raw);
    cache.set(raw, hit);
    return hit;
  }

  const { Marked, hljs, DOMPurify } = await loadDeps();
  const toc: TocItem[] = [];
  const usedIds = new Map<string, number>();

  const instance = new Marked({ gfm: true, breaks: false });
  instance.use({
    renderer: {
      heading({ tokens, depth }) {
        const inner = this.parser.parseInline(tokens);
        const plain = inner.replace(/<[^>]+>/g, '').trim();
        const id = slugifyHeading(plain, usedIds);
        if (depth >= 2 && depth <= 3) toc.push({ id, text: plain, level: depth });
        return `<h${depth} id="${escapeHtml(id)}">${inner}</h${depth}>`;
      },
      code({ text, lang }) {
        const safeLang = (lang || '').trim().toLowerCase().replace(/[^a-z0-9_+-]/g, '');
        const highlighted = safeLang && hljs.getLanguage(safeLang)
          ? hljs.highlight(text, { language: safeLang }).value
          : escapeHtml(text);
        const label = safeLang || 'text';
        return `<pre><div class="code-toolbar"><span>${escapeHtml(label)}</span><button type="button" class="code-copy-btn" data-copy-code>复制</button></div><code class="hljs language-${escapeHtml(label)}">${highlighted}</code></pre>`;
      },
      link({ href, title, tokens }) {
        const inner = this.parser.parseInline(tokens);
        const rawHref = String(href || '').trim();
        const safe = /^(?:https?:\/\/|mailto:|\/(?!\/)|#)/i.test(rawHref) ? rawHref : '#';
        const isExt = /^https?:\/\//i.test(safe);
        const attrs = isExt ? ' target="_blank" rel="noopener noreferrer"' : '';
        const titleAttr = title ? ` title="${escapeHtml(title)}"` : '';
        return `<a href="${escapeHtml(safe)}"${titleAttr}${attrs}>${inner}</a>`;
      },
    },
  });

  const unsafeHtml = (await instance.parse(raw)) as string;
  const html = DOMPurify.sanitize(unsafeHtml, {
    ADD_ATTR: ['target', 'rel', 'data-copy-code'],
    FORBID_TAGS: ['script', 'style', 'iframe', 'object', 'embed', 'form', 'svg', 'math', 'base', 'meta', 'link'],
  });

  const result = { html, toc };
  if (cache.size >= CACHE_MAX) {
    const first = cache.keys().next().value;
    if (first !== undefined) cache.delete(first);
  }
  cache.set(raw, result);
  return result;
}
