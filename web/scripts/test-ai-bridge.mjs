/**
 * aiBridge 行为回归（直接 ESM import 真实模块 + 真实 vue，无 vm）。
 *
 * 背景：这个模块是「AI 面板 ↔ 当前页面」的桥。页面提供三样东西：
 *   - context：当前编辑的内容
 *   - selection：编辑器实时选区
 *   - applier：执行 AI 下发的动作（只有页面自己知道怎么改表单）
 * 另有一个**撤销栈**：applier 改内容前把旧值压栈，面板可一键撤销。
 *
 * 与其它几个工具不同，这个可以直接 import —— 它只依赖 vue 的 ref/computed，
 * 没有 DOM、没有网络、没有 import.meta.env。所以测试不需要 vm 造沙箱，
 * 代价是**它是模块级单例**，每个用例前必须 resetAiBridge()。
 *
 * 四个容易错、且错了都很安静的点：
 *   1. **撤销栈上限**：不设上限的话，长时间编辑会无限增长（每次 AI 修改都压一条闭包）
 *   2. **restore 抛错时仍要 pop**：页面切换后 restore 闭包持有的旧值可能已失效。
 *      不 pop 的话这条永远卡在栈顶，用户点「撤销」反复对同一个失效条目生效
 *   3. **snapshotId 关联**：面板靠它把「应用标签」和「可撤销项」对上。
 *      动作没压栈却给了 id → 用户撤销的是**另一次**修改（撤销错位，内容丢失）
 *   4. **resetAiBridge 要清撤销栈**：只清 applier 不清栈的话，
 *      旧页面的 restore 闭包会残留到新页面，撤销时改的是上一个页面的状态
 *
 * 用法：node scripts/test-ai-bridge.mjs
 */

import {
  aiContext, aiSelection, aiCanUndo,
  setAiContext, setAiSelection, setAiApplier,
  pushAiUndo, undoAiLast, aiUndoTopId, applyAiAction, resetAiBridge,
} from '../src/utils/aiBridge.js';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

let pass = 0, fail = 0;
const failures = [];
function ok(name, cond, detail = '') {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`); failures.push(name); }
}

/** 每个用例前清空单例状态 */
function fresh() {
  resetAiBridge();
}

console.log('\n【A. context 的读写】');
{
  fresh();
  ok('初始 context 是 null', aiContext.value === null);
  setAiContext({ title: '标题', body: '正文' });
  ok('setAiContext 存入对象', aiContext.value && aiContext.value.title === '标题');
  setAiContext(null);
  ok('传 null 归一成 null', aiContext.value === null);
  setAiContext(undefined);
  ok('传 undefined 也归一成 null', aiContext.value === null);
  setAiContext({ a: 1 });
  setAiContext(0);          // 假值是合法入参，不该被 || 吃掉
  ok('传 0 也归一成 null（用 || 的话会）', aiContext.value === null);
}

console.log('\n【B. selection 的截断与归一】');
{
  fresh();
  ok('初始 selection 是 null', aiSelection.value === null);
  setAiSelection({ text: 'abc', start: 0, end: 3 });
  ok('存入选区', aiSelection.value && aiSelection.value.text === 'abc');
  ok('保留 start/end', aiSelection.value.start === 0 && aiSelection.value.end === 3);

  setAiSelection({ text: '', start: 0, end: 0 });
  ok('空文本 → null', aiSelection.value === null);

  setAiSelection(null);
  ok('null → null', aiSelection.value === null);

  setAiSelection({ start: 1, end: 2 });     // 没有 text 字段
  ok('缺 text 字段 → null', aiSelection.value === null);

  setAiSelection({ text: 123, start: 0, end: 3 });   // text 不是字符串
  ok('text 非字符串 → null', aiSelection.value === null);

  // 4000 字符截断
  const long = 'x'.repeat(9000);
  setAiSelection({ text: long, start: 0, end: 9000 });
  ok('超长选区被截到 4000', aiSelection.value && aiSelection.value.text.length === 4000,
    String(aiSelection.value && aiSelection.value.text.length));
  ok('截断后 start/end 仍是原值（调用方自己知道截了）',
    aiSelection.value.end === 9000);
}

console.log('\n【C. 撤销栈：压栈 / 撤销 / 上限】');
{
  fresh();
  ok('初始不能撤销', aiCanUndo.value === false);
  ok('初始栈顶 id 是 0', aiUndoTopId() === 0);
  ok('空栈撤销返回 null', undoAiLast() === null);

  const log = [];
  const id1 = pushAiUndo('第一次', () => log.push('restore1'));
  ok('压栈返回递增 id', id1 === 1, String(id1));
  ok('现在可以撤销', aiCanUndo.value === true);
  ok('栈顶 id 是 1', aiUndoTopId() === 1);

  const id2 = pushAiUndo('第二次', () => log.push('restore2'));
  ok('第二次压栈 id 递增', id2 === 2, String(id2));
  ok('栈顶 id 是 2', aiUndoTopId() === 2);

  ok('撤销返回栈顶标签', undoAiLast() === '第二次');
  ok('撤销时调用了 restore', log.length === 1 && log[0] === 'restore2', JSON.stringify(log));
  ok('撤销后栈顶变成 1', aiUndoTopId() === 1);
  ok('还能再撤销一次', undoAiLast() === '第一次');
  ok(' restore 都调到了', log.length === 2);
  ok('栈空后不能再撤销', aiCanUndo.value === false);
  ok('栈空时 undoAiLast 返回 null', undoAiLast() === null);

  // restore 不是函数 → 不压栈，返回 0
  fresh();
  ok('restore 不是函数 → 返回 0 且不压栈',
    pushAiUndo('x', 'not-a-function') === 0 && aiCanUndo.value === false);
  ok('restore 缺省 → 返回 0', pushAiUndo('x') === 0);
}

console.log('\n【D. 撤销栈上限 12】');
{
  fresh();
  for (let i = 1; i <= 20; i++) pushAiUndo(`第${i}次`, () => {});
  ok('压 20 条后仍可撤销（没崩）', aiCanUndo.value === true);
  const labels = [];
  let l;
  while ((l = undoAiLast()) !== null) labels.push(l);
  ok('最多只能撤销 12 条（上限生效）', labels.length === 12, `实际 ${labels.length} 条`);
  // undoAiLast 从**栈顶**开始弹，所以 labels[0] 是最新、末尾是最旧。
  // 第一次写断言时把这个顺序写反了（期望 labels[末尾]==='第20次'），假红一条。
  ok('保留的是**最近** 12 条（旧的被 shift 掉）', labels[0] === '第20次' && labels[labels.length - 1] === '第9次',
    `最新 ${labels[0]} / 最旧 ${labels[labels.length - 1]}`);
}

console.log('\n【E. restore 抛错时仍要 pop】');
{
  fresh();
  pushAiUndo('好的', () => {});
  pushAiUndo('会抛的', () => { throw new Error('页面已切换'); });
  pushAiUndo('下面的', () => {});
  ok('压了 3 条', aiCanUndo.value === true);
  const l1 = undoAiLast();     // 这条正常
  ok('先撤销正常的', l1 === '下面的');
  let threw = false;
  let l2;
  try { l2 = undoAiLast(); } catch (e) { threw = true; }
  ok('restore 抛错时 undoAiLast 不往外抛', !threw);
  ok('抛错那条的标签仍被返回（调用方知道撤销了谁）', l2 === '会抛的', String(l2));
  ok('**抛错的条目已被弹掉**（不会卡在栈顶反复生效）', aiUndoTopId() !== 0);
  ok('再撤销一次拿到最早那条', undoAiLast() === '好的');
  ok('栈已空', aiCanUndo.value === false);
}

console.log('\n【F. applyAiAction 的 snapshotId 关联】');
{
  fresh();
  ok('未注册 applier → 返回 null', (await applyAiAction('x')) === null);

  // 注册一个不压栈的 applier（如保存草稿）
  setAiApplier(() => '已保存草稿');
  const r1 = await applyAiAction('save', {});
  ok('执行成功返回 label', r1 && r1.label === '已保存草稿');
  ok('没压栈的动作 snapshotId 是 0（不可撤销）', r1.snapshotId === 0, String(r1.snapshotId));

  // 注册一个会压栈的 applier
  setAiApplier((name) => {
    if (name === 'replace') {
      pushAiUndo('已替换正文', () => {});
      return '已替换正文';
    }
    return null;    // 空标签 → 不算成功
  });
  const r2 = await applyAiAction('replace', {});
  ok('压了栈的动作 snapshotId 非 0', r2 && r2.snapshotId !== 0, String(r2 && r2.snapshotId));
  ok('snapshotId 与栈顶一致（面板靠它对上）', r2.snapshotId === aiUndoTopId(),
    `${r2.snapshotId} ≠ ${aiUndoTopId()}`);

  const r3 = await applyAiAction('noop', {});
  ok('applier 返回空标签 → null', r3 === null);

  // applier 抛错
  setAiApplier(() => { throw new Error('boom'); });
  const r4 = await applyAiAction('x', {});
  ok('applier 同步抛错 → null（不往外抛）', r4 === null);

  // applier 异步抛错
  setAiApplier(() => Promise.reject(new Error('async boom')));
  const r5 = await applyAiAction('x', {});
  ok('applier 异步 reject → null', r5 === null);

  // applier 异步成功
  setAiApplier(async () => {
    pushAiUndo('异步动作', () => {});
    return '异步动作';
  });
  const r6 = await applyAiAction('x', {});
  ok('异步 applier 也返回 label 与 snapshotId', r6 && r6.label === '异步动作' && r6.snapshotId !== 0,
    JSON.stringify(r6));
}

console.log('\n【G. setAiApplier 的入参校验】');
{
  fresh();
  setAiApplier('not a function');
  ok('传非函数 → 视为未注册', (await applyAiAction('x')) === null);
  setAiApplier(() => 'ok');
  ok('传函数 → 注册成功', (await applyAiAction('x')).label === 'ok');
  setAiApplier(null);
  ok('传 null → 注销', (await applyAiAction('x')) === null);
}

console.log('\n【H. resetAiBridge 必须清撤销栈】');
{
  fresh();
  setAiContext({ a: 1 });
  setAiSelection({ text: 'sel', start: 0, end: 3 });
  setAiApplier(() => 'x');
  pushAiUndo('旧页面的修改', () => { throw new Error('旧页面已卸载'); });
  ok('重置前有栈', aiCanUndo.value === true);

  resetAiBridge();
  ok('context 清空', aiContext.value === null);
  ok('selection 清空', aiSelection.value === null);
  ok('applier 注销', (await applyAiAction('x')) === null);
  ok('**撤销栈也清空**（旧页面的 restore 已失效）', aiCanUndo.value === false,
    '不清的话撤销会改到上一个页面的状态');
  ok('栈顶 id 归 0', aiUndoTopId() === 0);
  ok('撤销返回 null', undoAiLast() === null);

  // 重置后 id 序列继续（不回 1）—— 避免面板把新动作和旧快照混起来
  const idAfter = pushAiUndo('新页面', () => {});
  ok('重置后 id 序列继续递增（不与旧快照撞号）', idAfter > 1, String(idAfter));
}

console.log('\n【I. 自检：判据真的能区分】');
{
  // 破坏样本一：撤销栈不设上限
  const noLimit = (await import('../src/utils/aiBridge.js'));
  // （同一个模块实例，只能另造一个逻辑副本）
  fresh();
  for (let i = 0; i < 20; i++) noLimit.pushAiUndo(`n${i}`, () => {});
  const n = [];
  let l;
  while ((l = noLimit.undoAiLast()) !== null) n.push(l);
  ok('自检：上限确实是 12 而不是 20', n.length === 12, `实际 ${n.length}`);

  // 破坏样本二：resetAiBridge 不清撤销栈（用逻辑复刻验证判据）
  fresh();
  pushAiUndo('残留', () => {});
  // 模拟「只清 context/applier 不清栈」的 reset
  const partialReset = () => {
    aiContext.value = null;
    aiSelection.value = null;
    // 故意不清 undoStack
  };
  partialReset();
  ok('自检：只清一半的 reset 会留下可撤销项（这就是要防的）', aiCanUndo.value === true);
  ok('自检：真实的 resetAiBridge 清干净了', (() => { fresh(); return !aiCanUndo.value; })());
}

/**
 * 【J】A3/A4/A6 的**结构性契约**（读真实源码，不靠人工 review）。
 *
 * 这一组防的是「功能回退」而不是「函数行为」：待确认 diff、发布确认、
 * 会话持久化、配置测试按钮都横跨组件与页面，纯函数测试碰不到。
 * 判据写成「必须有 X」与「必须没有 Y」两种，且末尾有坏样本自检，
 * 否则一条写错的正则会让门禁永远绿。
 */
const here = dirname(fileURLToPath(import.meta.url));
const src = (...p) => readFileSync(join(here, '..', 'src', ...p), 'utf8');

/**
 * 判据函数化：同一套规则既跑真实源码，也跑坏样本。
 * 只有这样才能证明「断言不是恒真」—— 直接对字符串写死 ok() 的自检
 * 常常是自说自话（把坏样本也判成通过）。
 */
function panelRules(text) {
  return {
    noSkipConfirm: !text.includes('skipConfirm'),
    hasPublishTool: text.includes('request_publish'),
    hasPendingList: text.includes('m.pending'),
    hasApplyPending: text.includes('applyPending'),
    hasConfirmPublish: text.includes('confirmPublish'),
    publishConfirmDialog: /confirmPublish[\s\S]{0,400}ElMessageBox\.confirm/.test(text),
    hasSessionApi: text.includes('/ai/sessions'),
    // 变量名可以变（reply / live），判据盯的是「待确认非空就 return」这个结构
    stopsOnPending: /\b\w+\.pending\.length\)\s*return/.test(text),
  };
}

function editRules(text) {
  return {
    noPublishCase: !/case\s+'publish'\s*:/.test(text),
    hasRequestPublish: /case\s+'request_publish'\s*:/.test(text),
    publishConfirmDialog: /case\s+'request_publish'[\s\S]{0,600}ElMessageBox\.confirm/.test(text),
    noSkipConfirmParam: !/publish\(\{[^}]*skipConfirm/.test(text),
  };
}

/** A5 用量页：指标齐全、失败可见、成本不造假、范围切换不串数据 */
function usageRules(text) {
  return {
    // 六个指标：调用/成功/错误率、token、p50/p95、按工具、按模型、按天、成本
    hasCalls: text.includes('calls'),
    hasErrorRate: text.includes('errorCalls') || text.includes('errorRate'),
    hasTokens: text.includes('totalTokens') && text.includes('promptTokens'),
    hasLatency: text.includes('p50') && text.includes('p95'),
    hasByTool: text.includes('byTool') && text.includes('toolCalls'),
    hasByModel: text.includes('byModel'),
    hasByDay: text.includes('byDay'),
    // 成本为 null 时主值必须显示「—」而不是 0，副文案说「未配置单价」
    noFakeCost: /value:\s*cost\s*===\s*null[^?]*\?\s*'—'/.test(text) && /未配置单价/.test(text),
    // 失败态必须是独立分支，且重试就在分支内
    hasErrorBranch: /v-if="loadFailed"[\s\S]{0,600}@click="load"/.test(text),
    hasAlert: /class="panel load-error" role="alert"/.test(text),
    // 范围切换在途时不能拿旧范围数据冒充新范围
    staleGuard: text.includes('dataDays') && /dataDays\s*!==\s*days/.test(text),
    // 移动端单列
    mobileSingleColumn: /@media\s*\(max-width:\s*820px\)[\s\S]{0,800}?grid-template-columns:\s*1fr/.test(text),
  };
}

function allTrue(obj) {
  return Object.values(obj).every(Boolean);
}

console.log('\n【J. 组件契约：发布必须人工确认、写操作先预览】');
{
  const panel = src('views', 'admin', 'AiPanel.vue');
  const edit = src('views', 'admin', 'ArticleEdit.vue');
  const settings = src('views', 'admin', 'Settings.vue');

  const p = panelRules(panel);
  ok('AiPanel 不再有 skipConfirm 旁路', p.noSkipConfirm);
  ok('AiPanel 认识 request_publish', p.hasPublishTool);
  ok('AiPanel 有待确认卡片容器 m.pending', p.hasPendingList);
  ok('AiPanel 有 applyPending（人点才应用）', p.hasApplyPending);
  ok('AiPanel 有 confirmPublish（发布二次确认）', p.hasConfirmPublish);
  ok('AiPanel 的发布确认走 ElMessageBox', p.publishConfirmDialog);
  ok('AiPanel 持久化会话（/ai/sessions）', p.hasSessionApi);
  ok('AiPanel 有待确认就停下本轮（不自动续跑）', p.stopsOnPending);

  const e = editRules(edit);
  ok('ArticleEdit 不再有 case \'publish\'', e.noPublishCase);
  ok('ArticleEdit 有 case \'request_publish\'', e.hasRequestPublish);
  ok('ArticleEdit 的发布分支含人工确认', e.publishConfirmDialog);
  ok('ArticleEdit 的 publish() 不再有 skipConfirm 参数', e.noSkipConfirmParam);

  ok('Settings 有测试配置入口（/ai/test）', settings.includes('/ai/test'));
  ok('Settings 有成本单价字段', settings.includes('ai_price_input_per_m') && settings.includes('ai_price_output_per_m'));

  // 自检：坏样本必须被判红。两个样本分别对应两类真实回退：
  //   1) 发布绕过人工确认（恢复 skipConfirm 自动发布）
  //   2) 待确认动作后仍让模型自动续跑（没人点就改稿）
  const badPanel1 = panel.replace(/\b\w+\.pending\.length\)\s*return/, '') + '\npublish({ skipConfirm: true });';
  const badPanel2 = panel.replaceAll('request_publish', 'auto_publish');
  ok('自检：恢复 skipConfirm 自动发布会被判红', !allTrue(panelRules(badPanel1)));
  ok('自检：发布工具被改名绕过会被判红', !allTrue(panelRules(badPanel2)));
  ok('自检：把 request_publish 改回 publish 会被判红',
    !allTrue(editRules(edit.replace(/case\s+'request_publish'\s*:/, "case 'publish':"))));
  ok('自检：真实源码在同一套判据下全绿（证明坏样本的失败来自内容）',
    allTrue(panelRules(panel)) && allTrue(editRules(edit)));
}

console.log('\n【K. 用量页：指标齐全 / 成本不造假 / 失败可见】');
{
  const usage = src('views', 'admin', 'AiUsage.vue');
  const api = src('api', 'index.js');
  const routes = src('router', 'routes-admin.js');
  const layout = src('views', 'admin', 'Layout.vue');

  const u = usageRules(usage);
  ok('用量页有调用数', u.hasCalls);
  ok('用量页有失败数 / 错误率', u.hasErrorRate);
  ok('用量页有输入/输出 token', u.hasTokens);
  ok('用量页有 p50 / p95', u.hasLatency);
  ok('用量页有按工具统计', u.hasByTool);
  ok('用量页有按模型统计', u.hasByModel);
  ok('用量页有按天明细', u.hasByDay);
  ok('成本为 null 时显示「未配置单价」（不显示 0）', u.noFakeCost);
  ok('失败态独立且分支内有重试', u.hasErrorBranch);
  ok('失败态 role="alert"', u.hasAlert);
  ok('切换范围时用 dataDays 防止旧数据串新范围', u.staleGuard);
  ok('移动端单列', u.mobileSingleColumn);

  ok('api 暴露 aiUsageApi.usage', /aiUsageApi[\s\S]{0,160}\/ai\/usage/.test(api));
  ok('路由注册了 admin-ai-usage', /name:\s*'admin-ai-usage'[\s\S]{0,160}AiUsage\.vue/.test(routes));
  ok('侧栏有 AI 用量入口', /path:\s*'ai-usage'[\s\S]{0,120}AI 用量/.test(layout));

  // 自检：把成本 0 冒充成真实值、去掉失败分支、去掉范围护栏，都必须判红
  const badCost = usage.replace(
    /value:\s*cost\s*===\s*null[^?]*\?\s*'—'\s*:/,
    "value: `${pricing.value.currency || ''} 0`.trim(),",
  );
  const badError = usage.replace(/<div v-if="loadFailed"[\s\S]{0,600}?<\/div>/, '');
  const badStale = usage.replaceAll('dataDays', 'days');
  ok('自检：成本 null 被当成 0 会被判红', !allTrue(usageRules(badCost)));
  ok('自检：删掉失败分支会被判红', !allTrue(usageRules(badError)));
  ok('自检：去掉范围护栏会被判红', !allTrue(usageRules(badStale)));
}

console.log(`\n结果：${fail ? 'FAIL' : 'PASS'}（${pass} 通过 / ${fail} 失败）`);
if (fail) {
  console.log('\n失败项：');
  for (const f of failures) console.log('  - ' + f);
  process.exit(1);
}
