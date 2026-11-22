#!/usr/bin/env node
/**
 * 热读路径的**查询计划门禁**（P4 的 EXPLAIN 半边）。
 *
 * 为什么单独一个脚本：
 * `bench-read-paths.js` 会把 EXPLAIN 打出来，但它只是**观察**——`--assert` 只看
 * SQL 条数与体积，filesort / 全表扫描照常绿。于是「索引还在不在、排序键有没有
 * 被漏掉」这类退化只能靠人盯日志。本脚本把它们变成退出码。
 *
 * 判据（对每条真实路由查询）：
 *   A. 不允许 `type=ALL`（全表扫描）；
 *   B. 不允许 `Extra` 含 `Using filesort`（排序没有索引可用）；
 *   C. 至少返回一行计划（EXPLAIN 失败/空结果不能算通过）。
 *
 * 只读：只执行 EXPLAIN，不写任何数据，不启 HTTP 服务。
 *
 * 用法：
 *   cd server && node scripts/check-read-plans.js
 *   cd server && node scripts/check-read-plans.js --assert   # 有违例时退出 1
 *
 * 生产只读验证（不打印任何凭据）：
 *   ssh xalor-sv 'sudo -u www-data sh -c "cd /opt/xalorblog/server && \
 *     node scripts/check-read-plans.js --assert"'
 */

'use strict';

require('dotenv').config();

const path = require('path');
const SERVER_DIR = path.join(__dirname, '..');
const db = require(path.join(SERVER_DIR, 'src', 'db'));
const { violations, summarize } = require('./lib/readPlanRules');

/** 与 routes 保持同形的查询；每个 key 都应在真实路由里找得到对应 SQL。 */
function plans(probeSlug = '__plan_probe__') {
  return [
    {
      label: '文章详情（slug + published）',
      route: 'src/routes/articles.js → GET /slug/:slug',
      sql: db('articles as a')
        .leftJoin('categories as c', 'a.category_id', 'c.id')
        .where('a.slug', probeSlug)
        .where('a.status', 'published')
        .select('a.*', 'c.name as category_name', 'c.slug as category_slug', 'c.color as category_color')
        .toString(),
    },
    {
      label: '归档列表（status + published_at,id desc）',
      route: 'src/routes/articles.js → GET /archive',
      sql: db('articles')
        .where('status', 'published')
        .orderBy([{ column: 'published_at', order: 'desc' }, { column: 'id', order: 'desc' }])
        .limit(5000)
        .select('id', 'title', 'slug', 'published_at', 'created_at', 'views')
        .toString(),
    },
    {
      label: '文章列表（status + published_at desc + 分页）',
      route: 'src/routes/articles.js → GET /',
      sql: db('articles')
        .where('status', 'published')
        .orderBy('published_at', 'desc')
        .limit(10)
        .offset(0)
        .select('id', 'title', 'slug', 'summary', 'cover', 'published_at')
        .toString(),
    },
    {
      label: '手记列表（status + is_pinned,published_at,id desc）',
      route: 'src/routes/notes.js → GET /',
      sql: db('notes')
        .where('status', 'published')
        .orderBy([
          { column: 'is_pinned', order: 'desc' },
          { column: 'published_at', order: 'desc' },
          { column: 'id', order: 'desc' },
        ])
        .limit(10)
        .offset(0)
        .select(
          'id', 'images', 'excerpt', 'mood', 'location',
          'likes', 'is_pinned', 'status', 'published_at', 'created_at', 'updated_at',
          db.raw('LEFT(content, ?) AS content', [2000])
        )
        .toString(),
    },
    {
      label: '手记总数（status count）',
      route: 'src/routes/notes.js → GET /（count）',
      sql: db('notes').where('status', 'published').count('* as cnt').toString(),
    },
    {
      label: '主页最近文章（status + published_at desc）',
      route: 'src/routes/home.js → GET /summary',
      sql: db('articles')
        .where('status', 'published')
        .orderBy('published_at', 'desc')
        .limit(5)
        .select('id', 'title', 'slug', 'summary', 'cover', 'published_at')
        .toString(),
    },
  ];
}

/**
 * 空表时 MySQL 会把 slug 查询短路成 "no matching row in const table"，
 * EXPLAIN 里看不到索引选择 —— 判据会「空绿」。所以再查一次索引目录：
 * 计划可以因为数据量变，但**索引本身必须存在**。
 */
const REQUIRED_INDEXES = [
  { table: 'articles', name: 'articles_slug_unique', columns: ['slug'] },
  { table: 'articles', name: 'idx_articles_status_published_at', columns: ['status', 'published_at'] },
  { table: 'notes', name: 'idx_notes_public_sort', columns: ['status', 'is_pinned', 'published_at', 'id'] },
];

async function indexViolations() {
  const out = [];
  for (const req of REQUIRED_INDEXES) {
    let rows;
    try {
      const r = await db.raw(`SHOW INDEX FROM \`${req.table}\``);
      rows = Array.isArray(r[0]) ? r[0] : r;
    } catch (e) {
      out.push(`${req.table}.${req.name}: 无法读取索引（${e && e.message}）`);
      continue;
    }
    const cols = rows
      .filter((x) => x.Key_name === req.name)
      .sort((a, b) => Number(a.Seq_in_index) - Number(b.Seq_in_index))
      .map((x) => x.Column_name);
    if (!cols.length) out.push(`${req.table}.${req.name}: 索引不存在`);
    else if (JSON.stringify(cols) !== JSON.stringify(req.columns)) {
      out.push(`${req.table}.${req.name}: 列序 ${cols.join(' → ')} ≠ 期望 ${req.columns.join(' → ')}`);
    }
  }
  return out;
}

async function explain(sql) {
  const res = await db.raw(`EXPLAIN FORMAT=TRADITIONAL ${sql}`);
  return Array.isArray(res[0]) ? res[0] : res;
}

async function main() {
  const assertMode = process.argv.includes('--assert');
  const bad = [];
  let checked = 0;

  // 用真实 slug 去 EXPLAIN（不存在会短路，见 REQUIRED_INDEXES 的注释）
  let probeSlug = '__plan_probe__';
  try {
    const row = await db('articles').orderBy('id', 'asc').first('slug');
    if (row && row.slug) probeSlug = row.slug;
  } catch (e) { /* 空表/缺表时仍跑探针 */ }

  console.log('\n索引目录（防「空表导致计划空绿」）');
  console.log('='.repeat(78));
  const idxBad = await indexViolations();
  for (const req of REQUIRED_INDEXES) {
    const hit = idxBad.filter((x) => x.startsWith(`${req.table}.${req.name}`));
    console.log(`  ${hit.length ? '✗' : '✓'} ${req.table}.${req.name} (${req.columns.join(', ')})`);
    for (const b of hit) { console.log(`      ✗ ${b}`); bad.push(b); }
  }

  console.log('\n热读查询计划（EXPLAIN FORMAT=TRADITIONAL）');
  console.log('='.repeat(78));

  for (const p of plans(probeSlug)) {
    let rows;
    try {
      rows = await explain(p.sql);
    } catch (e) {
      bad.push(`${p.label}: EXPLAIN 失败（${e && e.message}）`);
      console.log(`  ✗ ${p.label}\n      EXPLAIN 失败：${e && e.message}`);
      continue;
    }
    checked++;
    const v = violations(rows);
    const head = `  ${v.length ? '✗' : '✓'} ${p.label}`;
    console.log(head);
    console.log(`      ${p.route}`);
    for (const s of summarize(rows)) {
      console.log(`      table=${s.table} type=${s.type} key=${s.key == null ? '(NULL)' : s.key}`
        + ` rows=${s.rows == null ? '-' : s.rows}${s.extra ? ` Extra=${s.extra}` : ''}`);
    }
    for (const item of v) {
      console.log(`      ✗ ${item}`);
      bad.push(`${p.label}: ${item}`);
    }
  }

  console.log('-'.repeat(78));
  console.log(`检查 ${checked}/${plans(probeSlug).length} 条；违例 ${bad.length} 条`);
  if (bad.length) {
    console.log('违例：');
    for (const b of bad) console.log('  - ' + b);
    console.log('修法：加覆盖排序键的索引（status, 排序列, id）或改写查询，别只改预算。');
  }

  await db.destroy();
  if (assertMode && bad.length) process.exit(1);
}

if (require.main === module) {
  main().catch(async (e) => {
    console.error('查询计划门禁失败：', e && e.message);
    try { await db.destroy(); } catch (_) { /* ignore */ }
    process.exit(1);
  });
}

module.exports = { plans, violations, summarize };
