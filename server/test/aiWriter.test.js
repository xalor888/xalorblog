/**
 * 后台写作 Agent 契约（A3，离线零 DB / 零网络）
 *
 * 守的是「写操作只落到草稿、发布必须人工确认」这条边界，以及工具清单/参数/压缩：
 *   - ≥12 个工具，且每个工具都有参数白名单与策略；
 *   - 所有写工具 draftOnly=true；唯一的发布工具是 request_publish 且 requiresConfirmation；
 *   - 畸形参数 / 未知工具 / 多余键都被拒，不猜参数；
 *   - diff 预览只产出前后片段，不把整篇正文塞进事件；
 *   - 压缩失败时仍有确定性纪要，不会把历史整个丢掉。
 *
 * 用法：node test/aiWriter.test.js
 */

'use strict';

process.env.DB_PASSWORD = process.env.DB_PASSWORD || 'unit-test-placeholder-password-32';

const {
  AI_TOOLS,
  writerToolDefsFor,
  TOOL_NAMES,
  TOOL_ARGS,
  TOOL_POLICY,
  WRITE_TOOLS,
  policyFor,
  validateWriterToolCall,
  buildDiff,
  buildValueDiff,
  buildActionPreview,
  buildWriterSystemPrompt,
  compressHistory,
  trimChatMessages,
} = require('../src/utils/aiWriter');

let passed = 0;
let failed = 0;
const failures = [];
function ok(name, cond, detail = '') {
  if (cond) {
    passed += 1;
    console.log(`  ✓ ${name}`);
  } else {
    failed += 1;
    failures.push(`${name}${detail ? ` — ${detail}` : ''}`);
    console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

(async () => {
  console.log('\n【A. 工具清单：数量、唯一性、参数白名单】');
  {
    ok('工具数 ≥12（验收线）', AI_TOOLS.length >= 12, String(AI_TOOLS.length));
    ok('工具名唯一', new Set(TOOL_NAMES).size === TOOL_NAMES.length);
    ok('每个工具都有参数白名单（含空数组）',
      TOOL_NAMES.every((n) => Array.isArray(TOOL_ARGS[n])),
      TOOL_NAMES.filter((n) => !Array.isArray(TOOL_ARGS[n])).join(','));
    ok('每个工具都有策略', TOOL_NAMES.every((n) => !!TOOL_POLICY[n]),
      TOOL_NAMES.filter((n) => !TOOL_POLICY[n]).join(','));
    const required = [
      'read_article', 'list_articles', 'replace_selection', 'set_content',
      'set_title', 'set_summary', 'set_tags', 'set_category', 'set_cover',
      'search_images', 'search_web', 'list_comments', 'list_messages',
    ];
    ok('覆盖验收要求的工具族（读/改选段/标题/摘要/SEO/找图/站内检索/统计）',
      required.every((n) => TOOL_NAMES.includes(n)),
      required.filter((n) => !TOOL_NAMES.includes(n)).join(','));
    ok('工具定义里的 properties 与参数白名单一致',
      AI_TOOLS.every((t) => {
        const declared = Object.keys(t.function.parameters?.properties || {});
        const allowed = TOOL_ARGS[t.function.name] || [];
        return declared.length === allowed.length && declared.every((k) => allowed.includes(k));
      }));
    ok('未就绪联网搜索时 writerToolDefsFor 隐藏 search_web',
      !writerToolDefsFor({ webSearch: false }).some((t) => t.function.name === 'search_web'));
    ok('就绪联网搜索时 writerToolDefsFor 暴露 search_web',
      writerToolDefsFor({ webSearch: true }).some((t) => t.function.name === 'search_web'));
  }

  console.log('\n【B. 写操作只落草稿；发布必须人工确认】');
  {
    ok('写工具非空', WRITE_TOOLS.length >= 12, String(WRITE_TOOLS.length));
    const badDraft = WRITE_TOOLS.filter((n) => TOOL_POLICY[n].requiresConfirmation !== true && TOOL_POLICY[n].draftOnly !== true);
    ok('除发布外，所有写工具都标记 draftOnly', badDraft.length === 0, badDraft.join(','));
    ok('没有名为 publish 的工具（旧名会绕过确认）', !TOOL_NAMES.includes('publish'));
    ok('发布工具是 request_publish', TOOL_NAMES.includes('request_publish'));
    const pub = policyFor('request_publish');
    ok('request_publish 要求人工确认', pub.requiresConfirmation === true && pub.confirmKind === 'publish');
    ok('request_publish 不属于「只落草稿」的静默写',
      pub.draftOnly === false, JSON.stringify(pub));
    const writesWithoutLabel = WRITE_TOOLS.filter((n) => !TOOL_POLICY[n].label);
    ok('每个写工具都有中文标签（面板/回传用）', writesWithoutLabel.length === 0, writesWithoutLabel.join(','));
    const reads = TOOL_NAMES.filter((n) => TOOL_POLICY[n].read === true);
    ok('读工具 ≥6', reads.length >= 6, reads.join(','));
    ok('读工具都不带写标记', reads.every((n) => !TOOL_POLICY[n].write));
  }

  console.log('\n【C. 参数校验：畸形 / 多余键 / 越界】');
  {
    ok('未知工具被拒',
      validateWriterToolCall({ name: 'rm_rf', args: {} }).code === 'UNKNOWN_TOOL');
    ok('参数不是对象被拒',
      validateWriterToolCall({ name: 'set_title', args: [] }).code === 'INVALID_ARGUMENTS');
    ok('argsError 标记被拒',
      validateWriterToolCall({ name: 'set_title', args: { title: 'x' }, argsError: true }).code === 'INVALID_ARGUMENTS');
    ok('多余键被拒（防止跨工具意图混入）',
      validateWriterToolCall({ name: 'set_title', args: { title: 'x', markdown: 'y' } }).code === 'INVALID_ARGUMENTS');
    ok('空标题被拒', validateWriterToolCall({ name: 'set_title', args: { title: '  ' } }).code === 'INVALID_ARGUMENTS');
    ok('超长标题被拒', validateWriterToolCall({ name: 'set_title', args: { title: 'x'.repeat(201) } }).code === 'INVALID_ARGUMENTS');
    ok('非字符串正文被拒', validateWriterToolCall({ name: 'set_content', args: { markdown: 123 } }).code === 'INVALID_ARGUMENTS');
    ok('空正文被拒', validateWriterToolCall({ name: 'append_content', args: { markdown: '' } }).code === 'INVALID_ARGUMENTS');
    ok('tags 非数组被拒', validateWriterToolCall({ name: 'set_tags', args: { tags: 'a,b' } }).code === 'INVALID_ARGUMENTS');
    ok('tags 含非字符串被拒', validateWriterToolCall({ name: 'set_tags', args: { tags: ['a', 1] } }).code === 'INVALID_ARGUMENTS');
    ok('封面的 http 外链被拒', validateWriterToolCall({ name: 'set_cover', args: { url: 'http://x/y.png' } }).code === 'INVALID_ARGUMENTS');
    ok('封面的本站上传路径放行',
      validateWriterToolCall({ name: 'set_cover', args: { url: '/uploads/ai/a.png' } }).ok === true);
    ok('set_options 的非布尔被拒',
      validateWriterToolCall({ name: 'set_options', args: { is_top: 'yes' } }).code === 'INVALID_ARGUMENTS');
    ok('slug 含空格被拒', validateWriterToolCall({ name: 'set_slug', args: { slug: 'a b' } }).code === 'INVALID_ARGUMENTS');
    ok('合法 set_title 通过且带策略',
      validateWriterToolCall({ name: 'set_title', args: { title: '你好' } }).policy?.draftOnly === true);
    ok('无参工具（save_draft）通过', validateWriterToolCall({ name: 'save_draft', args: {} }).ok === true);
    ok('__proto__ 参数被拒',
      validateWriterToolCall({ name: 'list_articles', args: JSON.parse('{"__proto__":{"x":1}}') }).code === 'INVALID_ARGUMENTS');
  }

  console.log('\n【D. diff 预览：只给前后片段，不塞全文】');
  {
    const before = 'a\nb\nc\nd\ne\nf\ng\nh\ni\nj';
    const after = 'a\nB\nc\nd\ne\nf\ng\nh\ni\nj';
    const d = buildDiff(before, after);
    ok('有差异时返回 diff', !!d && d.kind === 'text');
    ok('统计增删行数', d.added === 1 && d.removed === 1, `${d.added}/${d.removed}`);
    ok('只含改动行（不整篇回传）', d.lines.length === 2 && d.lines.every((l) => l.text.length <= 160));
    ok('相同内容返回 null', buildDiff('same', 'same') === null);
    const big = buildDiff('x\n'.repeat(100), 'y\n'.repeat(100), { maxLines: 6 });
    ok('超长改动被截断标记', big.lines.length === 12 && big.truncated === true, `${big.lines.length}`);
    const v = buildValueDiff(['a', 'b'], ['a', 'c']);
    ok('元数据 diff 给出前后值', v && v.kind === 'value' && v.before === 'a、b' && v.after === 'a、c');
    ok('元数据无变化返回 null', buildValueDiff('a', 'a') === null);
    const inserted = buildDiff('', '新正文');
    ok('空 → 有内容也算 diff', inserted && inserted.removed === 0 && inserted.added === 1);
  }

  console.log('\n【D2. 服务端动作预览（面板 diff 的数据来源）】');
  {
    const ctx = {
      title: '旧标题', summary: '旧摘要', tags: ['a'], category: '技术',
      cover: '', slug: 'old-slug', content: '第一段\n第二段\n', selection: '第二段',
      is_top: false, allow_comment: true, allow_copy: true, published_at: '',
    };
    const setContent = buildActionPreview('set_content', { markdown: '第一段\n改过的第二段\n' }, ctx);
    ok('set_content 产出文本 diff', setContent && setContent.kind === 'text' && setContent.added >= 1);
    const appended = buildActionPreview('append_content', { markdown: '新段落' }, ctx);
    ok('append_content 的 diff 含追加内容', appended && appended.lines.some((l) => l.type === '+' && l.text === '新段落'));
    const sel = buildActionPreview('replace_selection', { markdown: '改写的第二段' }, ctx);
    ok('replace_selection 以选中文本为基准', sel && sel.removed === 1 && sel.added === 1);
    const noSel = buildActionPreview('replace_selection', { markdown: 'x' }, { content: 'abc' });
    ok('无选区时明确标记 missing（不伪造 diff）', noSel && noSel.kind === 'selection' && noSel.missing === true);
    const title = buildActionPreview('set_title', { title: '新标题' }, ctx);
    ok('set_title 给出前后值', title && title.before === '旧标题' && title.after === '新标题');
    ok('值没变则不产生预览', buildActionPreview('set_title', { title: '旧标题' }, ctx) === null);
    const opts = buildActionPreview('set_options', { is_top: true, allow_comment: false }, ctx);
    ok('set_options 逐字段列出改动', opts && opts.kind === 'options' && opts.fields.length === 2,
      opts && String(opts.fields.length));
    ok('set_options 全没变返回 null', buildActionPreview('set_options', { is_top: false }, ctx) === null);
    ok('只读工具没有预览', buildActionPreview('search_web', { query: 'x' }, ctx) === null);
    ok('未知工具没有预览', buildActionPreview('publish', {}, ctx) === null);
  }

  console.log('\n【E. 提示词与历史压缩】');
  {
    const sys = buildWriterSystemPrompt({ title: 'T', content: 'C' }, { categories: ['技术'], tags: ['Vue'] });
    ok('提示词包含工具纪律', sys.includes('request_publish') && sys.includes('save_draft'));
    ok('提示词明确发布必须人工确认', /人工确认|站长点确认/.test(sys));
    ok('提示词不带密钥字段名', !sys.includes('api_key'));
    ok('提示词不再强迫英文搜图或绑定 Wikimedia',
      !/query\s*用英文|Wikimedia/i.test(sys) && /中文/.test(sys));
    const imgTool = AI_TOOLS.find((t) => t.function.name === 'search_images');
    const webTool = AI_TOOLS.find((t) => t.function.name === 'search_web');
    ok('search_images 描述支持中文且明确返回许可/作者/来源页与限制',
      !/Wikimedia|query\s*用英文/i.test(imgTool.function.description)
      && /中文/.test(imgTool.function.description)
      && /许可/.test(imgTool.function.description)
      && /作者/.test(imgTool.function.description)
      && /来源页/.test(imgTool.function.description)
      && /限制/.test(imgTool.function.description));
    ok('search_web 描述明确适用时机、返回结构与限制',
      /标题/.test(webTool.function.description)
      && /链接/.test(webTool.function.description)
      && /限制/.test(webTool.function.description));
    ok('正文超长被截断', buildWriterSystemPrompt({ content: 'x'.repeat(5000) }, {}, '', 100).includes('（已截断）'));

    const history = [];
    for (let i = 0; i < 40; i++) history.push({ role: i % 2 ? 'assistant' : 'user', content: `m${i}` });
    const trimmed = trimChatMessages(history, 10);
    ok('只保留最近 10 条', trimmed.length === 10, String(trimmed.length));
    ok('保留的是最新的', trimmed[trimmed.length - 1].content === 'm39');

    const withOrphan = [
      { role: 'assistant', content: '', tool_calls: [{ id: 't1', type: 'function', function: { name: 'set_title', arguments: '{}' } }] },
      { role: 'tool', tool_call_id: 't1', content: '{"ok":true}' },
      { role: 'tool', tool_call_id: 'ghost', content: '{"ok":false}' },
    ];
    const cleaned = trimChatMessages(withOrphan, 10);
    ok('孤儿 tool 消息被清掉', cleaned.filter((m) => m.role === 'tool').length === 1);

    const summary = await compressHistory(history, 10, {}, {
      chatOnce: async () => '站长要写一篇 Knex 的文章',
    });
    ok('压缩走注入的 chatOnce', summary === '站长要写一篇 Knex 的文章');
    const fallback = await compressHistory(history, 10, {}, { chatOnce: async () => { throw new Error('down'); } });
    ok('压缩失败返回空串（调用方回落确定性纪要）', fallback === '');
  }

  console.log(`\n结果：${passed} 通过 / ${failed} 失败`);
  if (failed) {
    console.error('\n失败项：');
    for (const f of failures) console.error(`  - ${f}`);
    process.exit(1);
  }
})();
