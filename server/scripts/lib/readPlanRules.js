/**
 * 查询计划判据（纯函数，零 DB、零端口）。
 *
 * 抽到 `scripts/lib/` 是为了让离线测试能直接验证判据本身：
 * 如果判据只写在需要连库的脚本里，`npm test` 就只能读字符串，
 * 「把 filesort 判成绿」这种退化不会被抓到。
 */

'use strict';

/**
 * @param {Array<object>} rows EXPLAIN FORMAT=TRADITIONAL 的行
 * @returns {string[]} 违例描述；空数组 = 合格
 */
function violations(rows) {
  const out = [];
  if (!Array.isArray(rows) || rows.length === 0) {
    out.push('EXPLAIN 没有返回任何计划行');
    return out;
  }
  for (const r of rows) {
    const type = String(r && r.type == null ? '' : r.type);
    const extra = String(r && r.Extra == null ? '' : r.Extra);
    const table = String(r && r.table == null ? '-' : r.table);
    if (type.toUpperCase() === 'ALL') out.push(`${table}: 全表扫描（type=ALL）`);
    if (/Using filesort/i.test(extra)) out.push(`${table}: 额外排序（${extra}）`);
  }
  return out;
}

/** 只保留人需要看的字段，避免把整行 EXPLAIN 塞进日志。 */
function summarize(rows) {
  return (Array.isArray(rows) ? rows : []).map((r) => ({
    table: r.table,
    type: r.type,
    key: r.key,
    rows: r.rows,
    extra: r.Extra || '',
  }));
}

module.exports = { violations, summarize };
