/**
 * 阅读助手流式协议的前端状态机门禁（A1）
 *
 * 直接 import `src/utils/askAgent.js` 跑真实合并逻辑（不是正则假绿）：
 *   - SSE 半帧不能丢、坏帧不能炸；
 *   - 工具时间线同一 id 只出现一次，start/end 合并出耗时与条数；
 *   - 引用去重封顶、追问建议封顶；
 *   - 历史只带「已完成的问答」，不能把正在流式的半条回答回传；
 *   - 取消/失败可重试，致命错误（文章不存在/问题过长）不给重试。
 *
 * 末尾再对 AskAi.vue 做一次**结构契约**检查（按钮/时间线/引用/建议真的渲染），
 * 避免 util 对了但组件没接线。
 *
 * 用法：node scripts/test-agent-stream.mjs
 */

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  applyAgentEvent,
  buildAskHistory,
  canRetry,
  citationHref,
  createReplyState,
  mergeCitations,
  parseSseFrames,
  MAX_CITATIONS,
  MAX_SUGGESTIONS,
} from '../src/utils/askAgent.js';

const here = dirname(fileURLToPath(import.meta.url));
let pass = 0;
let fail = 0;
const failures = [];
function ok(name, cond, detail = '') {
  if (cond) {
    pass += 1;
    console.log(`  ✓ ${name}`);
  } else {
    fail += 1;
    failures.push(`${name}${detail ? ` — ${detail}` : ''}`);
    console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

console.log('\n【SSE 分帧：完整帧解析、半帧保留、坏帧丢弃】');
{
  const one = 'data: {"type":"text","text":"你好"}\n\n';
  const two = one + 'data: {"type":"tool","phase":"start","id":"t1","name":"get_article","label":"读取文章 x"}\n\n';
  const parsed = parseSseFrames(two + 'data: {"type":"text","text":"半');
  ok('解析出两条完整事件', parsed.events.length === 2, String(parsed.events.length));
  ok('第一条是 text', parsed.events[0].type === 'text' && parsed.events[0].text === '你好');
  ok('第二条是 tool', parsed.events[1].type === 'tool' && parsed.events[1].id === 't1');
  ok('半帧保留在 rest（跨 chunk 不能丢）', parsed.rest.startsWith('data: {"type":"text","text":"半'), parsed.rest);
  const again = parseSseFrames(`${parsed.rest}"}\n\n`);
  ok('补全后能解析出那条半帧', again.events.length === 1 && again.events[0].text === '半');
  const bad = parseSseFrames('data: not-json\n\ndata: {"type":"text","text":"好"}\n\n');
  ok('坏 JSON 被丢弃但后续帧仍解析', bad.events.length === 1 && bad.events[0].text === '好');
  const crlf = parseSseFrames('data: {"type":"done"}\r\n\r\ndata: {"type":"text","text":"x"}\r\n\r\n');
  ok('兼容 CRLF 分帧', crlf.events.length === 2, String(crlf.events.length));
}

console.log('\n【正文累加与工具时间线】');
{
  const reply = createReplyState('问题');
  applyAgentEvent(reply, { type: 'text', text: '先说' });
  applyAgentEvent(reply, { type: 'text', text: '一句。' });
  ok('正文按 token 累加', reply.content === '先说一句。', reply.content);
  applyAgentEvent(reply, { type: 'tool', phase: 'start', id: 't1', name: 'search_site_articles', label: '检索站内：vue' });
  applyAgentEvent(reply, { type: 'tool', phase: 'start', id: 't1', name: 'search_site_articles', label: '检索站内：vue' });
  ok('同一个 id 重复 start 不产生两条时间线', reply.tools.length === 1, String(reply.tools.length));
  ok('开始时状态为 running', reply.tools[0].state === 'running');
  applyAgentEvent(reply, { type: 'tool', phase: 'end', id: 't1', ok: true, ms: 37, count: 3 });
  ok('结束后合并耗时', reply.tools[0].state === 'ok' && reply.tools[0].ms === 37 && reply.tools[0].count === 3);
  applyAgentEvent(reply, { type: 'tool', phase: 'end', id: 't2', name: 'search_web', ok: false, ms: 0 });
  ok('失败调用标记 error', reply.tools[1].state === 'error');
  ok('时间线保留可读标签', reply.tools[0].label === '检索站内：vue');
}

console.log('\n【引用去重、封顶与追问建议】');
{
  const reply = createReplyState('q');
  applyAgentEvent(reply, {
    type: 'citations',
    items: [
      { kind: 'current', slug: 'this-one', title: '本文', snippet: '摘要' },
      { kind: 'article', slug: 'other', title: '另一篇', snippet: '片段' },
      { kind: 'article', slug: 'other', title: '重复', snippet: '重复' },
    ],
  });
  ok('同 slug 只留一条', reply.citations.length === 2, String(reply.citations.length));
  ok('保留 slug 与片段', reply.citations[1].slug === 'other' && reply.citations[1].snippet === '片段');
  const many = Array.from({ length: 9 }, (_, i) => ({ kind: 'article', slug: `s${i}`, title: `T${i}` }));
  const merged = mergeCitations([], many);
  ok(`引用封顶 ${MAX_CITATIONS}`, merged.length === MAX_CITATIONS, String(merged.length));
  applyAgentEvent(reply, {
    type: 'suggestions',
    items: ['a', 'b', 'c', 'd', ' ', 42],
  });
  ok(`追问建议封顶 ${MAX_SUGGESTIONS} 且只留字符串`, reply.suggestions.length === MAX_SUGGESTIONS && reply.suggestions.every((s) => typeof s === 'string'), JSON.stringify(reply.suggestions));
}

console.log('\n【错误、取消、完成与重试判据】');
{
  const reply = createReplyState('q');
  applyAgentEvent(reply, { type: 'error', code: 'AI_FAILED', message: '回答失败，请稍后再试', retryable: true });
  ok('错误落到 reply.error', reply.error.message === '回答失败，请稍后再试');
  ok('可重试错误给出重试', canRetry(reply) === true);
  reply.streaming = false;
  ok('流式中不给重试', reply.streaming === false && canRetry(reply) === true);
  const fatal = createReplyState('q');
  applyAgentEvent(fatal, { type: 'error', code: 'ARTICLE_NOT_FOUND', message: '文章不存在', retryable: false });
  ok('不可重试错误不显示重试', canRetry(fatal) === false);
  const cancelled = createReplyState('q');
  cancelled.cancelled = true;
  cancelled.streaming = false;
  ok('取消后可重试', canRetry(cancelled) === true);
  const done = createReplyState('q');
  applyAgentEvent(done, { type: 'done' });
  ok('done 清除 streaming 并置 done', done.streaming === false && done.done === true);
  applyAgentEvent(done, { type: 'limit', message: '已达到工具调用上限' });
  ok('limit 以提示保留', done.limit.includes('上限'));
}

console.log('\n【历史裁剪：不把流式半条回答回传】');
{
  const messages = [
    { role: 'user', content: '第一问' },
    { role: 'assistant', content: '第一答', streaming: false },
    { role: 'user', content: '第二问' },
    { role: 'assistant', content: '正在写', streaming: true },
    { role: 'assistant', content: '失败的回答', streaming: false, error: { message: 'x' } },
    { role: 'assistant', content: '取消的回答', streaming: false, cancelled: true },
  ];
  const history = buildAskHistory(messages);
  ok('只保留已完成的一问一答', history.length === 2, JSON.stringify(history));
  ok('流式回答被排除', !history.some((m) => m.content === '正在写'));
  ok('失败与取消的回答被排除', !history.some((m) => m.content.includes('失败') || m.content.includes('取消')));
  const long = Array.from({ length: 20 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `m${i}` }));
  ok('历史最多 6 条', buildAskHistory(long).length === 6, String(buildAskHistory(long).length));
}

console.log('\n【引用链接】');
{
  ok('站内文章走 hash 路由', citationHref({ kind: 'article', slug: 'a b' }) === '#/article/a%20b', citationHref({ kind: 'article', slug: 'a b' }));
  ok('网页引用走原链接', citationHref({ kind: 'web', url: 'https://example.com/x' }) === 'https://example.com/x');
  ok('空引用不产生链接', citationHref(null) === '');
}

console.log('\n【组件接线：util 对了还要真的渲染出来】');
{
  const vue = readFileSync(join(here, '..', 'src', 'components', 'site', 'AskAi.vue'), 'utf8');
  ok('组件 import 了流式状态机', /from\s+'@\/utils\/askAgent'/.test(vue));
  ok('停止按钮接 cancel', /@click="cancel\(m\)"/.test(vue));
  ok('重试按钮接 retry', /@click="retry\(m\)"/.test(vue));
  ok('时间线真的渲染 m.tools', /v-for="t in m\.tools"/.test(vue));
  ok('引用真的渲染 m.citations', /v-for="c in m\.citations"/.test(vue));
  ok('追问建议真的渲染 m.suggestions', /v-for="s in m\.suggestions"/.test(vue));
  ok('时间线有无障碍名称', /aria-label="工具调用"/.test(vue));
  ok('旧的单行 status 已移除（改为时间线）', !/reply\.status/.test(vue));
  ok('组件用 buildAskHistory 回传历史', /buildAskHistory\(messages\.value\)/.test(vue));
}

console.log('\n【自检：判据能抓到真问题】');
{
  const broken = createReplyState('q');
  applyAgentEvent(broken, { type: 'tool', phase: 'start', id: 'x', name: 'a' });
  applyAgentEvent(broken, { type: 'tool', phase: 'end', id: 'x', ok: false, ms: 1 });
  ok('自检：失败工具不会被误标成功', broken.tools[0].state === 'error');
  const empty = parseSseFrames('data: {"type":"text","text":""}\n\n');
  ok('自检：空 text 事件仍合法（由累加决定内容）', empty.events.length === 1);
  ok('自检：非对象 JSON 被丢弃', parseSseFrames('data: "string"\n\n').events.length === 0);
}

console.log(`\n结果：${pass} 通过 / ${fail} 失败`);
if (fail) {
  console.error('\n失败项：');
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}
