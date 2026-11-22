/**
 * 冷启动 / 常驻内存 / 慢查询的**纯判据**（零 IO、零 DB）。
 *
 * 为什么单独抽出来：P6 是「服务 ready <2s、常驻内存 <300MB、无慢查询告警」。
 * 这些数字如果只写在一次性的手工命令里，下一轮就没人能复现；写成脚本后，
 * 判据本身必须能被离线测试证明「真的会红」，否则 300MB 写成 3000MB 也照样绿。
 *
 * 输入单位约定：
 *   - readyMs / rssKb / slowQueries* 都是数字；
 *   - 解析失败一律返回 null（**不能**把 null 当成 0 或「通过」）。
 */

'use strict';

const READY_BUDGET_MS = 2000;
const RSS_BUDGET_MB = 300;

/** 从 `/proc/<pid>/status` 文本里取 VmRSS（单位 kB）。 */
function parseVmRssKb(statusText) {
  const m = String(statusText || '').match(/^VmRSS:\s*(\d+)\s*kB$/m);
  return m ? Number(m[1]) : null;
}

/** 从 `systemctl show -p MainPID --value` 输出里取正整数 PID。 */
function parseMainPid(text) {
  const n = Number(String(text || '').trim());
  return Number.isInteger(n) && n > 0 ? n : null;
}

/** 从 `SHOW GLOBAL STATUS LIKE 'Slow_queries'` 的 `-N -B` 输出里取计数。 */
function parseSlowQueries(text) {
  const s = String(text || '').trim();
  if (!/^\d+$/.test(s)) return null;
  const n = Number(s);
  return Number.isInteger(n) && n >= 0 ? n : null;
}

/** 从 `SHOW GLOBAL VARIABLES ... slow_query_log` 的 `-N -B` 输出里取 ON/OFF。 */
function parseSlowLogEnabled(text) {
  const s = String(text || '').trim().toUpperCase();
  if (s === 'ON' || s === '1') return true;
  if (s === 'OFF' || s === '0') return false;
  return null;
}

/** 把 kB 换成 MB（保留一位小数，仅用于报告）。 */
function rssMb(rssKb) {
  return typeof rssKb === 'number' && Number.isFinite(rssKb) ? Math.round((rssKb / 1024) * 10) / 10 : null;
}

/**
 * 判定一次冷启动观测。
 * @param {{readyMs:number|null,rssKb:number|null,slowBefore:number|null,
 *          slowAfter:number|null,active?:boolean|null,slowLogEnabled?:boolean|null}} input
 * @returns {{violations:string[], metrics:object}}
 */
function coldStartVerdict(input) {
  const o = input || {};
  const violations = [];
  const parseMs = typeof o.readyMs === 'number' && Number.isFinite(o.readyMs) ? o.readyMs : null;
  if (parseMs === null) violations.push('ready 时间无法解析');
  else if (parseMs > READY_BUDGET_MS) violations.push(`ready ${parseMs}ms > ${READY_BUDGET_MS}ms`);

  const kb = typeof o.rssKb === 'number' && Number.isFinite(o.rssKb) ? o.rssKb : null;
  if (kb === null) violations.push('RSS 无法解析');
  else if (kb <= 0) violations.push('RSS 非正数');
  else if (kb > RSS_BUDGET_MB * 1024) violations.push(`RSS ${rssMb(kb)}MB > ${RSS_BUDGET_MB}MB`);

  if (o.active !== true) violations.push('systemd 服务不是 active');

  const before = typeof o.slowBefore === 'number' ? o.slowBefore : null;
  const after = typeof o.slowAfter === 'number' ? o.slowAfter : null;
  if (before === null || after === null) violations.push('慢查询计数无法解析');
  else {
    if (after < before) violations.push('慢查询计数回退（读数不可信）');
    if (after !== before) violations.push(`观测窗口新增 ${after - before} 条慢查询`);
    if (after > 0) violations.push(`累计慢查询 ${after} 条（应为 0）`);
  }
  if (o.slowLogEnabled === null || o.slowLogEnabled === undefined) {
    violations.push('slow_query_log 状态无法解析');
  }

  return {
    violations,
    metrics: {
      ready_ms: parseMs,
      ready_budget_ms: READY_BUDGET_MS,
      rss_kb: kb,
      rss_mb: rssMb(kb),
      rss_budget_mb: RSS_BUDGET_MB,
      slow_before: before,
      slow_after: after,
      slow_delta: before === null || after === null ? null : after - before,
      slow_log_enabled: o.slowLogEnabled ?? null,
      active: o.active ?? null,
    },
  };
}

module.exports = {
  READY_BUDGET_MS,
  RSS_BUDGET_MB,
  parseVmRssKb,
  parseMainPid,
  parseSlowQueries,
  parseSlowLogEnabled,
  rssMb,
  coldStartVerdict,
};
