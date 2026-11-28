/**
 * AI 保留期清理（A4/A5 收尾，离线零 DB）
 *
 * 这张表的风险是「删错」：后台会话是站长自己的写作上下文，只能由站长显式删除；
 * 清理任务只该删**过期访客会话**与**超出保留期的用量**。
 * 用可断言的 knex 替身把 where 条件原样记下来，逐条锁住。
 */

'use strict';

process.env.DB_PASSWORD = process.env.DB_PASSWORD || 'unit-test-placeholder-password-32';

const assert = require('assert');
const {
  AI_USAGE_RETENTION_DAYS,
  cleanupAiData,
} = require('../src/utils/aiMaintenance');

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

/**
 * 最小 knex 替身：链式调用全部返回自身，`del()` 时把 table + 条件记录到 calls。
 * cond 用 {op, col, val} 数组表示，避免依赖 knex 内部结构。
 */
function fakeDb({ failOn = '', sessions = 3, usage = 7 } = {}) {
  const calls = [];
  let current = null;
  const builder = () => {
    const cond = [];
    const api = {
      where(...args) {
        if (args.length === 1 && typeof args[0] === 'object') {
          for (const [col, val] of Object.entries(args[0])) cond.push({ op: '=', col, val });
        } else if (args.length === 2) {
          cond.push({ op: '=', col: args[0], val: args[1] });
        } else if (args.length === 3) {
          cond.push({ op: args[1], col: args[0], val: args[2] });
        }
        return api;
      },
      whereNotNull(col) { cond.push({ op: 'NOT NULL', col, val: null }); return api; },
      async del() {
        calls.push({ table: current, cond: cond.slice() });
        if (current === failOn) throw new Error('table broken');
        return current === 'ai_sessions' ? sessions : usage;
      },
    };
    return api;
  };
  const db = (table) => { current = table; return builder(); };
  db.calls = calls;
  return db;
}

(async () => {
  console.log('\n【A. 只删过期访客会话】');
  {
    const now = new Date('2026-11-29T12:00:00Z');
    const db = fakeDb();
    const out = await cleanupAiData(db, now);
    const s = db.calls.find((c) => c.table === 'ai_sessions');
    ok('清理了 ai_sessions', !!s);
    ok('kind=visitor 限定', s.cond.some((c) => c.col === 'kind' && c.val === 'visitor'));
    ok('要求 expires_at 非空', s.cond.some((c) => c.col === 'expires_at' && c.op === 'NOT NULL'));
    ok('按当前时间删过期', s.cond.some((c) => c.col === 'expires_at' && c.op === '<' && c.val === now));
    ok('不按 created_at 删（否则会误删长期后台会话）', !s.cond.some((c) => c.col === 'created_at'));
    ok('返回删除行数', out.sessions === 3 && out.usage === 7);
    ok('无错误', out.errors.length === 0);
  }

  console.log('\n【B. 用量保留期】');
  {
    const now = new Date('2026-11-29T12:00:00Z');
    const db = fakeDb();
    await cleanupAiData(db, now);
    const u = db.calls.find((c) => c.table === 'ai_usage');
    const expected = new Date(now.getTime() - AI_USAGE_RETENTION_DAYS * 86400e3);
    ok('默认保留 180 天', AI_USAGE_RETENTION_DAYS === 180);
    ok('按 created_at < 180 天前删', u.cond.some((c) => c.col === 'created_at' && c.op === '<'
      && Math.abs(c.val.getTime() - expected.getTime()) < 1000));
  }

  console.log('\n【C. 失败隔离】');
  {
    const db = fakeDb({ failOn: 'ai_sessions' });
    const out = await cleanupAiData(db, new Date());
    ok('会话表失败不抛错', out.sessions === 0);
    ok('仍清理用量表', out.usage === 7);
    ok('记录错误但不含 SQL/正文', out.errors.includes('AI_SESSIONS') && out.errors.length === 1);

    const db2 = fakeDb({ failOn: 'ai_usage' });
    const out2 = await cleanupAiData(db2, new Date());
    ok('用量表失败不连累会话清理', out2.sessions === 3 && out2.usage === 0);
  }

  console.log('\n【D. 边界】');
  {
    const out = await cleanupAiData(null);
    ok('非函数 db 返回 DB_UNAVAILABLE 不抛错', out.errors.includes('DB_UNAVAILABLE'));
    ok('空结果结构稳定', out.sessions === 0 && out.usage === 0);
    const db = fakeDb();
    const o = await cleanupAiData(db);
    assert.ok(o.sessions === 3);
    ok('不传 now 时用当前时间', db.calls[0].cond.some((c) => c.col === 'expires_at' && c.op === '<' && c.val instanceof Date));
  }

  console.log(`\n结果：${passed} 通过 / ${failed} 失败`);
  if (failed) {
    console.error('\n失败项：');
    for (const f of failures) console.error(`  - ${f}`);
    process.exit(1);
  }
})();
