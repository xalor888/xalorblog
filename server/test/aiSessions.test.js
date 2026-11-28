/**
 * AI 会话纯函数（A4，离线零 DB）
 *
 * 后台会话持久化与访客会话共用一张表，最容易错的是三件事：
 *   - 访客令牌校验/哈希写错 → 要么任何人都能续别人的会话，要么永远续不上；
 *   - 消息清洗漏掉 tool 配对 → 上游 400；
 *   - 截断只按条数、不清孤儿 tool → 同样 400。
 */

'use strict';

process.env.DB_PASSWORD = process.env.DB_PASSWORD || 'unit-test-placeholder-password-32';

const {
  VISITOR_TTL_MS,
  VISITOR_MAX_MESSAGES,
  validVisitorToken,
  visitorKey,
  sessionTitleFrom,
  normalizeSessionMessages,
  capMessages,
  visitorHistory,
  deterministicSummary,
  visitorExpiry,
} = require('../src/utils/aiSessions');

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

console.log('\n【A. 访客令牌】');
{
  ok('合法令牌通过', validVisitorToken('AbCdEfGh12345678'));
  ok('太短被拒', !validVisitorToken('short'));
  ok('含非法字符被拒', !validVisitorToken('abc def ghi jkl mno'));
  ok('非字符串被拒', !validVisitorToken(null) && !validVisitorToken(1234567890123456));
  const k1 = visitorKey('AbCdEfGh12345678', 's1');
  const k2 = visitorKey('AbCdEfGh12345678', 's2');
  ok('同一令牌同 secret 哈希稳定', k1 === visitorKey('AbCdEfGh12345678', 's1'));
  ok('不同 secret 哈希不同（库泄露也无法跨站复用）', k1 !== k2);
  ok('哈希是 64 位 hex', /^[a-f0-9]{64}$/.test(k1));
  ok('非法令牌哈希为空串（调用方必须拒绝）', visitorKey('bad', 's1') === '');
  ok('TTL 是 2 小时', VISITOR_TTL_MS === 2 * 60 * 60 * 1000);
  const exp = visitorExpiry(1000).getTime();
  ok('过期时间 = now + TTL', exp === 1000 + VISITOR_TTL_MS, String(exp));
}

console.log('\n【B. 标题与消息清洗】');
{
  ok('标题取第一条用户消息', sessionTitleFrom([{ role: 'assistant', content: 'hi' }, { role: 'user', content: '帮我写标题' }]) === '帮我写标题');
  ok('标题折叠空白', sessionTitleFrom([{ role: 'user', content: '  a\n\n b  ' }]) === 'a b');
  ok('标题截到 40 字', sessionTitleFrom([{ role: 'user', content: 'x'.repeat(100) }]).length === 40);
  ok('没有用户消息用兜底', sessionTitleFrom([], '新会话') === '新会话');

  const msgs = normalizeSessionMessages([
    { role: 'user', content: 'hi' },
    { role: 'assistant', content: '', tool_calls: [{ id: 't1', function: { name: 'set_title', arguments: '{"title":"x"}' } }] },
    { role: 'tool', tool_call_id: 't1', content: '{"ok":true}' },
    { role: 'system', content: 'ignored' },
    { role: 'user', content: '   ' },
    { role: 'tool', content: 'no id' },
  ]);
  ok('非法角色被丢弃', msgs.length === 3, String(msgs.length));
  ok('空用户消息被丢弃', !msgs.some((m) => m.role === 'user' && !m.content.trim()));
  ok('assistant tool_calls 保留', msgs[1].tool_calls?.[0]?.id === 't1');
  ok('tool 消息保留配对 id', msgs[2].tool_call_id === 't1');
  const huge = normalizeSessionMessages([{ role: 'user', content: 'x'.repeat(30000) }]);
  ok('单条正文被截断', huge[0].content.length === 20000, String(huge[0].content.length));
}

console.log('\n【C. 截断与孤儿清理】');
{
  const rows = [];
  for (let i = 0; i < 30; i++) rows.push({ role: i % 2 ? 'assistant' : 'user', content: `m${i}` });
  const capped = capMessages(rows, VISITOR_MAX_MESSAGES);
  ok('访客会话最多 20 条', capped.length === 20, String(capped.length));
  ok('保留最新消息', capped[capped.length - 1].content === 'm29');

  const orphan = capMessages([
    { role: 'assistant', content: '', tool_calls: [{ id: 't1', function: { name: 'set_title' } }] },
    { role: 'tool', tool_call_id: 't1', content: '{}' },
    { role: 'tool', tool_call_id: 'ghost', content: '{}' },
  ], 10);
  ok('截断后仍清孤儿 tool', orphan.filter((r) => r.role === 'tool').length === 1);
  ok('无配对 assistant 的 tool 被删', !orphan.some((r) => r.tool_call_id === 'ghost'));
}

console.log('\n【D. 访客历史回填与确定性纪要】');
{
  const stored = [
    { role: 'user', content: 'q1' },
    { role: 'assistant', content: 'a1' },
    { role: 'tool', tool_call_id: 'x', content: '{}' },
    { role: 'user', content: 'q2' },
    { role: 'assistant', content: 'a2' },
  ];
  const h = visitorHistory(stored, 1);
  ok('按轮数截取（1 轮 = 2 条）', h.length === 2, String(h.length));
  ok('不回放 tool 结果', h.every((m) => m.role !== 'tool'));
  ok('保留最后一轮问答', h[0].content === 'q2' && h[1].content === 'a2');
  ok('空历史返回空数组', visitorHistory(null).length === 0);

  const sum = deterministicSummary(stored, 100);
  ok('纪要只取用户诉求', sum.includes('q1') && sum.includes('q2') && !sum.includes('a1'));
  ok('纪要受长度上限', deterministicSummary([{ role: 'user', content: 'x'.repeat(500) }], 50).length === 50);
}

console.log(`\n结果：${passed} 通过 / ${failed} 失败`);
if (failed) {
  console.error('\n失败项：');
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}
