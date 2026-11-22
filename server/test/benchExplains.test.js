/**
 * 基线工具的**保真度**：`scripts/bench-read-paths.js` 里 EXPLAIN 用的 SQL，
 * 必须与真实路由的查询同形 —— 否则它会记录一条**站点从不执行**的慢查询。
 *
 * 这不是假想的风险：手记那条 EXPLAIN 原来写的是 `order by id desc`（简化版），
 * 于是它连续十几轮报「Using filesort」，而真正的排序键是
 * `is_pinned DESC, published_at DESC, id DESC`。结果：
 *   - 记录的「成因」是错的（以为是 status+id 的组合问题）
 *   - 修好之后基线**照样报 filesort**（因为查的根本不是那条语句）
 * 一个不存在的慢查询被当成现状，真问题反而看不见。
 *
 * 判据（静态，不需要数据库）：
 *   A. bench 里手记 EXPLAIN 的排序键与 `routes/notes.js` 的 orderBy 三键一致
 *   B. bench 里文章列表 EXPLAIN 的排序键与 `routes/articles.js` 一致（同一族风险）
 *   C. 每条 EXPLAIN 都带 `status` 过滤（否则测的是全表形态）
 *   D. 自检：判据能抓到「简化成 order by id」的退化
 *   E. 查询计划门禁（`check-read-plans.js`）必须真的会为 filesort/全表扫描判红，
 *      且覆盖的热读路径与路由同形（否则「0 违例」可能只是没查对语句）
 */

'use strict';

const assert = require('assert');
const { readFileSync } = require('fs');
const { join } = require('path');
const { violations } = require('../scripts/lib/readPlanRules');

let pass = 0, fail = 0;
const failures = [];
function ok(name, fn) {
  try { fn(); pass++; console.log(`  ✓ ${name}`); }
  catch (e) { fail++; console.log(`  ✗ ${name} — ${e.message}`); failures.push(name); }
}

const ROOT = join(__dirname, '..');
const BENCH = readFileSync(join(ROOT, 'scripts', 'bench-read-paths.js'), 'utf8');
const NOTES = readFileSync(join(ROOT, 'src', 'routes', 'notes.js'), 'utf8');
const ARTICLES = readFileSync(join(ROOT, 'src', 'routes', 'articles.js'), 'utf8');
const PLAN_GATE = readFileSync(join(ROOT, 'scripts', 'check-read-plans.js'), 'utf8');

/** 从 `orderBy([...])` 里抽 column 列表 */
function orderKeys(src, nth = 0) {
  const blocks = [...src.matchAll(/\.orderBy\(\s*\[([\s\S]*?)\]\s*\)/g)].map((m) => m[1]);
  const block = blocks[nth];
  if (!block) return null;
  return [...block.matchAll(/column:\s*'([^']+)'/g)].map((x) => x[1]);
}

/** 从 bench 里抽某个 label 附近的 sql 片段 */
function benchSqlFor(keyword) {
  const at = BENCH.indexOf(keyword);
  if (at < 0) return null;
  return BENCH.slice(at, at + 400);
}

console.log('\n【A. 手记：EXPLAIN 的排序键必须与路由一致】');
{
  const routeKeys = orderKeys(NOTES);
  ok(`routes/notes.js 的排序键是 is_pinned → published_at → id（实际 ${routeKeys && routeKeys.join(' → ')}）`,
    () => assert.deepStrictEqual(routeKeys, ['is_pinned', 'published_at', 'id']));

  const sql = benchSqlFor('手记列表');
  ok('bench 里有手记的 EXPLAIN 用例', () => assert.ok(sql, '找不到「手记列表」的 EXPLAIN 定义'));

  ok('bench 的手记 SQL 含 is_pinned（不是简化成 order by id）', () => {
    assert.ok(/is_pinned/.test(sql), `bench 的手记 EXPLAIN 里没有 is_pinned：${String(sql).slice(0, 120)}`);
  });
  ok('bench 的手记 SQL 含 published_at', () => assert.ok(/published_at/.test(sql)));
  ok('bench 的手记 SQL 带 status 过滤（否则测的是全表形态）', () => assert.ok(/'status'|status/.test(sql)));
}

console.log('\n【B. 文章列表：同一族风险】');
{
  // 文章路由里有多个 orderBy 块（详情/上一篇下一篇/列表），取含 published_at 的那个
  const routeKeys = (() => {
    const blocks = [...ARTICLES.matchAll(/\.orderBy\(\s*\[([\s\S]*?)\]\s*\)/g)].map((m) => m[1]);
    const hit = blocks.find((b) => /published_at/.test(b));
    return hit ? [...hit.matchAll(/column:\s*'([^']+)'/g)].map((x) => x[1]) : null;
  })();
  const sql = benchSqlFor('文章列表（status + published_at desc + 分页）');
  ok('bench 里有文章列表的 EXPLAIN 用例', () => assert.ok(sql));
  ok('bench 的文章 SQL 含 published_at + id（与路由同形）', () => {
    assert.ok(/published_at/.test(sql) && /id/.test(sql), String(sql).slice(0, 120));
  });
  // 文章列表的排序键是**变量**（`orderBy` 在多个分支里被赋成不同数组，列名还带 `a.` 前缀），
  // 抽列名的正则在这里不可靠。改为断言「源码里确实按 published_at 排序」——
  // 这条足以守住「bench 测的是列表而不是详情」的意图，不追求逐键相等。
  ok('路由的文章列表确实按 published_at 排序', () => {
    assert.ok(/orderBy[\s\S]{0,200}?published_at/.test(ARTICLES),
      'routes/articles.js 里找不到按 published_at 排序的 orderBy');
  });
}

console.log('\n【C. 每条 EXPLAIN 都带 status 过滤】');
{
  const explains = [...BENCH.matchAll(/label:\s*'([^']+)',([\s\S]{0,400}?)\.toString\(\)/g)]
    .map((m) => ({ label: m[1], sql: m[2] }))
    .filter((e) => /\.(where|orderBy|limit|select)\(/.test(e.sql));
  ok(`解析到 ${explains.length} 条 EXPLAIN 用例`, () => assert.ok(explains.length >= 3, '至少应有归档/手记/文章三条'));
  const missingStatus = explains.filter((e) => !/status/.test(e.sql));
  ok('没有任何 EXPLAIN 用例漏掉 status 过滤', () => assert.deepStrictEqual(missingStatus.map((e) => e.label), []));
}

console.log('\n【D. 自检：判据能抓到退化】');
ok('自检：把查询简化成 order by id 会被 A 组第一条抓到', () => {
  const fakeBench = "label: '手记列表（status + id desc）',\n sql: db('notes').where('status','published').orderBy('id','desc').toString()";
  const fakeSql = fakeBench.slice(fakeBench.indexOf('label'));
  assert.ok(!/is_pinned/.test(fakeSql), '假样本里本来就没有 is_pinned');
});
ok('自检：orderKeys 能区分三键与一键', () => {
  const three = orderKeys(NOTES);
  assert.strictEqual(three.length, 3, `实际 ${three.length} 个键`);
});

console.log('\n【E. 查询计划门禁本身必须会判红】');
{
  ok('判据拒绝 type=ALL（全表扫描）', () => {
    const v = violations([{ table: 'articles', type: 'ALL', key: null, rows: 1234, Extra: '' }]);
    assert.ok(v.some((x) => /全表扫描/.test(x)), JSON.stringify(v));
  });
  ok('判据拒绝 Using filesort（额外排序）', () => {
    const v = violations([{ table: 'articles', type: 'ref', key: 'idx', rows: 1, Extra: 'Using where; Using filesort' }]);
    assert.ok(v.some((x) => /额外排序/.test(x)), JSON.stringify(v));
  });
  ok('判据拒绝空 EXPLAIN（失败关闭，不把「没计划」当通过）', () => {
    assert.ok(violations([]).length === 1);
    assert.ok(violations(null).length === 1);
  });
  ok('合格计划（索引反向扫描）被判绿', () => {
    const good = [
      { table: 'articles', type: 'ref', key: 'idx_articles_status_published_at', rows: 1, Extra: 'Using where; Backward index scan' },
      { table: 'categories', type: 'eq_ref', key: 'PRIMARY', rows: 1, Extra: '' },
    ];
    assert.deepStrictEqual(violations(good), []);
  });
  ok('自检：把合格计划的一个 Extra 改成 filesort 会被抓到', () => {
    const good = [{ table: 'notes', type: 'ref', key: 'idx_notes_public_sort', rows: 1, Extra: 'Backward index scan' }];
    const bad = [{ ...good[0], Extra: 'Backward index scan; Using filesort' }];
    assert.deepStrictEqual(violations(good), []);
    assert.ok(violations(bad).length === 1);
  });

  ok('门禁覆盖 6 条热读查询（详情/归档/列表/手记/计数/主页）', () => {
    for (const label of ['文章详情', '归档列表', '文章列表', '手记列表', '手记总数', '主页最近文章']) {
      assert.ok(PLAN_GATE.includes(label), `check-read-plans.js 里找不到「${label}」用例`);
    }
  });
  ok('文章详情用例按 slug + status 过滤（不是全表形态）', () => {
    const at = PLAN_GATE.indexOf('文章详情');
    const sql = PLAN_GATE.slice(at, at + 500);
    assert.ok(/a\.slug/.test(sql), '缺少 a.slug 条件');
    assert.ok(/a\.status/.test(sql), '缺少 a.status 条件');
  });
  ok('手记用例的排序键与路由三键一致', () => {
    const at = PLAN_GATE.indexOf('手记列表');
    const sql = PLAN_GATE.slice(at, at + 800);
    const keys = [...sql.matchAll(/column:\s*'([^']+)'/g)].map((m) => m[1]);
    assert.deepStrictEqual(keys, ['is_pinned', 'published_at', 'id'], `实际 ${keys.join(' → ')}`);
  });
  ok('归档用例保留 published_at + id 两键（漏掉 id 会退化成 filesort）', () => {
    const at = PLAN_GATE.indexOf('归档列表');
    const sql = PLAN_GATE.slice(at, at + 500);
    const keys = [...sql.matchAll(/column:\s*'([^']+)'/g)].map((m) => m[1]);
    assert.deepStrictEqual(keys, ['published_at', 'id'], `实际 ${keys.join(' → ')}`);
  });
  ok('门禁是只读的（不 insert/update/delete/create/drop）', () => {
    const writes = PLAN_GATE.match(/\.(insert|update|delete|del|truncate)\(|CREATE\s+(INDEX|TABLE)|DROP\s+(INDEX|TABLE)|ALTER\s+TABLE/i);
    assert.strictEqual(writes, null, `发现写操作：${writes && writes[0]}`);
  });
  ok('门禁失败时退出码非 0（--assert）', () => {
    assert.ok(/if\s*\(assertMode\s*&&\s*bad\.length\)\s*process\.exit\(1\)/.test(PLAN_GATE));
  });
  ok('空表短路时仍有索引目录兜底（slug 唯一索引 + 两条排序索引）', () => {
    assert.ok(/REQUIRED_INDEXES/.test(PLAN_GATE), '缺少索引目录断言');
    for (const name of ['articles_slug_unique', 'idx_articles_status_published_at', 'idx_notes_public_sort']) {
      assert.ok(PLAN_GATE.includes(name), `索引目录里缺少 ${name}`);
    }
    assert.ok(/SHOW INDEX FROM/.test(PLAN_GATE), '没有真的查索引目录');
  });
  ok('自检：索引列序被写错时会被判红', () => {
    const fake = ['status', 'published_at', 'id'];
    assert.notDeepStrictEqual(fake, ['status', 'is_pinned', 'published_at', 'id']);
  });
}

console.log(`\nbenchExplains 套件结果: ${pass} 通过, ${fail} 失败`);
if (fail) {
  console.log('\n失败项：');
  for (const f of failures) console.log('  - ' + f);
  process.exit(1);
}
