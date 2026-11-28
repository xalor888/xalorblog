/**
 * AI 用量与成本估算（A5 数据层，离线零 DB）
 *
 * 观测最怕两件事：字段口径不一致（同一模型有的给 input_tokens 有的给 prompt_tokens），
 * 以及把正文/密钥写进观测表。这里锁住归一化、错误码白名单与「写失败不影响对话」。
 */

'use strict';

process.env.DB_PASSWORD = process.env.DB_PASSWORD || 'unit-test-placeholder-password-32';

const {
  normalizeUsage,
  estimateCost,
  safeErrorCode,
  recordAiUsage,
  normalizeToolCounts,
  parseToolCounts,
  summarizeUsage,
  usageByDay,
  usagePricing,
} = require('../src/utils/aiUsage');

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
  console.log('\n【A. usage 归一化】');
  {
    const a = normalizeUsage({ prompt_tokens: 100, completion_tokens: 50 });
    ok('prompt/completion 归一', a.prompt === 100 && a.completion === 50);
    ok('total 缺失时相加', a.total === 150);
    const b = normalizeUsage({ input_tokens: 10, output_tokens: 5, total_tokens: 15 });
    ok('兼容 input/output_tokens', b.prompt === 10 && b.completion === 5 && b.total === 15);
    const c = normalizeUsage({ prompt_tokens: -5, completion_tokens: 'x' });
    ok('负数/非数字归零', c.prompt === 0 && c.completion === 0);
    ok('null 不崩', normalizeUsage(null).total === 0);
  }

  console.log('\n【B. 成本估算】');
  {
    const cost = estimateCost({ prompt_tokens: 1_000_000, completion_tokens: 500_000 }, { inputPerM: 2, outputPerM: 8 });
    ok('按每百万 token 计价', cost === 6, String(cost));
    ok('未配置价格返回 null', estimateCost({ total_tokens: 10 }, {}) === null);
    ok('非法价格返回 null', estimateCost({ total_tokens: 10 }, { inputPerM: 'x', outputPerM: 1 }) === null);
  }

  console.log('\n【C. 错误码白名单】');
  {
    ok('标准 code 保留', safeErrorCode({ code: 'AI_UPSTREAM' }) === 'AI_UPSTREAM');
    ok('AbortError 归一', safeErrorCode({ name: 'AbortError' }) === 'ABORTED');
    ok('带 URL 的 message 不会落库', safeErrorCode({ code: 'bad code with https://x?key=1' }) === 'AI_FAILED');
    ok('空错误归一', safeErrorCode(null) === 'AI_FAILED');
  }

  console.log('\n【D. 写入失败不影响对话】');
  {
    const rows = [];
    const fakeDb = () => ({ insert: async (r) => { rows.push(r); } });
    const okWrite = await recordAiUsage(fakeDb, {
      kind: 'admin', sessionId: 3, model: 'm', usage: { prompt_tokens: 1, completion_tokens: 2 },
      toolCalls: 2, durationMs: 120, ok: true,
    });
    ok('成功写入返回 true', okWrite === true);
    ok('只写计量字段（无正文/密钥键）',
      rows[0] && !Object.keys(rows[0]).some((k) => /^(content|key|api_key|message|text)$/i.test(k)),
      Object.keys(rows[0] || {}).join(','));
    ok('token 已归一', rows[0].total_tokens === 3);
    const failDb = () => ({ insert: async () => { throw new Error('db down'); } });
    ok('写库失败返回 false 而不是抛错', (await recordAiUsage(failDb, { ok: true })) === false);
    ok('非函数 db 直接 false', (await recordAiUsage(null, {})) === false);
    const failRow = [];
    await recordAiUsage(() => ({ insert: async (r) => failRow.push(r) }), {
      ok: false, error: { code: 'AI_UPSTREAM' }, usage: {},
    });
    ok('失败调用记录错误码', failRow[0].ok === false && failRow[0].error_code === 'AI_UPSTREAM');
  }

  console.log('\n【E. 按工具统计：只存名字与次数】');
  {
    const fromArr = normalizeToolCounts([{ name: 'set_title' }, { name: 'set_title' }, 'search_web']);
    ok('数组形式聚合成计数', fromArr.set_title === 2 && fromArr.search_web === 1, JSON.stringify(fromArr));
    ok('非法工具名被丢弃', Object.keys(normalizeToolCounts([{ name: 'bad name!' }])).length === 0);
    const fromMap = normalizeToolCounts({ search_web: 3, 'x y': 2, set_tags: -1 });
    ok('对象形式只留合法正数', fromMap.search_web === 3 && !('x y' in fromMap) && !('set_tags' in fromMap),
      JSON.stringify(fromMap));
    ok('空输入返回空对象', Object.keys(normalizeToolCounts(null)).length === 0);
    ok('坏 JSON 解析为空', Object.keys(parseToolCounts('{bad json')).length === 0);
    ok('合法 JSON 解析', parseToolCounts('{"set_title":2}').set_title === 2);

    const rows = [];
    const fakeDb = () => ({ insert: async (r) => { rows.push(r); } });
    await recordAiUsage(fakeDb, { ok: true, tools: { set_title: 2, search_web: 1 } });
    ok('tools 列写成 JSON', rows[0] && rows[0].tools === '{"set_title":2,"search_web":1}', rows[0] && rows[0].tools);
    ok('tool_calls 由 tools 求和', rows[0] && rows[0].tool_calls === 3, rows[0] && String(rows[0].tool_calls));
    const rows2 = [];
    await recordAiUsage(() => ({ insert: async (r) => rows2.push(r) }), { ok: true, toolCalls: 5 });
    ok('没有 tools 时回落 toolCalls', rows2[0].tool_calls === 5 && rows2[0].tools === '');
  }

  console.log('\n【F. 汇总：调用数 / 错误率 / token / 分位数 / 按工具】');
  {
    const rows = [
      { ok: true, prompt_tokens: 100, completion_tokens: 50, total_tokens: 150, duration_ms: 100, tools: '{"set_title":1}', model: 'm1' },
      { ok: true, prompt_tokens: 200, completion_tokens: 100, total_tokens: 300, duration_ms: 300, tools: '{"search_web":2}', model: 'm1' },
      { ok: false, prompt_tokens: 0, completion_tokens: 0, total_tokens: 0, duration_ms: 200, tools: '', model: 'm2' },
      { ok: true, prompt_tokens: 50, completion_tokens: 50, total_tokens: 100, duration_ms: 400, tools: '{"set_title":1,"search_web":1}', model: 'm1' },
    ];
    const s = summarizeUsage(rows);
    ok('调用数', s.calls === 4, String(s.calls));
    ok('成功/失败计数', s.okCalls === 3 && s.errorCalls === 1);
    ok('错误率 0.25', s.errorRate === 0.25, String(s.errorRate));
    ok('token 求和', s.promptTokens === 350 && s.completionTokens === 200 && s.totalTokens === 550);
    ok('p50 为中位数', s.p50 === 250, String(s.p50));
    ok('p95 接近最大值', s.p95 >= 380 && s.p95 <= 400, String(s.p95));
    ok('按工具求和', s.byTool.find((t) => t.name === 'set_title').count === 2
      && s.byTool.find((t) => t.name === 'search_web').count === 3, JSON.stringify(s.byTool));
    ok('按工具排序（多的在前）', s.byTool[0].name === 'search_web');
    ok('toolCalls 为总次数', s.toolCalls === 5, String(s.toolCalls));
    ok('空输入不崩', summarizeUsage(null).calls === 0 && summarizeUsage([]).p95 === 0);
  }

  console.log('\n【G. 按天聚合（补零）】');
  {
    const now = new Date('2026-11-29T04:00:00Z'); // 上海 12:00
    const rows = [
      { created_at: '2026-11-29T02:00:00Z', ok: true, total_tokens: 10 },
      { created_at: '2026-11-29T03:00:00Z', ok: false, total_tokens: 0 },
      { created_at: '2026-11-27T02:00:00Z', ok: true, total_tokens: 5 },
      { created_at: 'not-a-date', ok: true },
    ];
    const days = usageByDay(rows, 3, now);
    ok('返回 3 天', days.length === 3, String(days.length));
    ok('按时间正序', days[2].date === '2026-11-29' && days[0].date === '2026-11-27', days.map((d) => d.date).join(','));
    ok('当天聚合两条', days[2].calls === 2 && days[2].errors === 1 && days[2].tokens === 10);
    ok('无数据的那天补零', days[1].calls === 0 && days[1].tokens === 0);
    ok('坏日期被忽略', days[2].calls === 2);
    ok('天数被钳制到 ≤90', usageByDay([], 999, now).length === 90);
  }

  console.log('\n【H. 价格配置】');
  {
    const none = usagePricing({});
    ok('未填价格 → 未配置', none.configured === false && none.inputPerM === null);
    const set = usagePricing({ ai_price_input_per_m: '2', ai_price_output_per_m: '8', ai_price_currency: 'CNY' });
    ok('两端都填 → 已配置', set.configured === true && set.inputPerM === 2 && set.outputPerM === 8);
    ok('币种透传', set.currency === 'CNY');
    ok('非法价格视为未配置', usagePricing({ ai_price_input_per_m: 'x', ai_price_output_per_m: '1' }).configured === false);
    ok('只填一端不算配置', usagePricing({ ai_price_input_per_m: '2' }).configured === false);
  }

  console.log(`\n结果：${passed} 通过 / ${failed} 失败`);
  if (failed) {
    console.error('\n失败项：');
    for (const f of failures) console.error(`  - ${f}`);
    process.exit(1);
  }
})();
