/**
 * AI 表的保留期清理（A4/A5 的收尾）
 *
 * 访客会话 2 小时滑动过期，但过期行不会自己消失；`ai_usage` 每次调用写一行，
 * 不设上限就是一张只增不减的表。两者都由 server.js 的 6 小时清理任务调用。
 *
 * 后台（admin）会话不在这里删：那是站长自己保存的写作上下文，
 * 只能由站长在面板里显式删除。这里只清理访客会话与过期用量。
 */

'use strict';

/** 用量明细保留期：180 天足够看季度趋势，也避免观测表无限增长 */
const AI_USAGE_RETENTION_DAYS = 180;

/**
 * 删除过期访客会话与超出保留期的用量明细。
 * 每张表独立 try：一张表失败不应连累另一张（观测/清理都不能反过来打断服务）。
 *
 * @param {Function} db knex 实例
 * @param {Date} [now] 便于测试注入时间
 * @returns {Promise<{sessions:number, usage:number, errors:string[]}>}
 */
async function cleanupAiData(db, now = new Date()) {
  const out = { sessions: 0, usage: 0, errors: [] };
  if (typeof db !== 'function') {
    out.errors.push('DB_UNAVAILABLE');
    return out;
  }
  const usageCutoff = new Date(now.getTime() - AI_USAGE_RETENTION_DAYS * 86400e3);

  try {
    out.sessions = Number(await db('ai_sessions')
      .where('kind', 'visitor')
      .whereNotNull('expires_at')
      .where('expires_at', '<', now)
      .del()) || 0;
  } catch (e) {
    out.errors.push('AI_SESSIONS');
  }

  try {
    out.usage = Number(await db('ai_usage')
      .where('created_at', '<', usageCutoff)
      .del()) || 0;
  } catch (e) {
    out.errors.push('AI_USAGE');
  }

  return out;
}

module.exports = {
  AI_USAGE_RETENTION_DAYS,
  cleanupAiData,
};
