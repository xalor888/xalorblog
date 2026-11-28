/**
 * 列表筛选条件的本地记忆。
 *
 * 为什么需要：后台列表的筛选组合是「工作上下文」—— 审核的人常驻「待审核」，
 * 写文章的人常驻「草稿」。每次进页面都回到「全部」，等于每天替他重置 N 次上下文。
 *
 * 两条硬约束：
 *   1. **白名单校验**：读回来的值必须逐字段过 schema，不在枚举里的直接丢弃。
 *      localStorage 是用户可改的，把 `status` 原样拼进请求等于让 URL 参数绕过枚举校验。
 *   2. **失败静默**：隐私模式/配额满时读写都会抛，偏好丢了不是错误，
 *      不能让一个 `setItem` 把整页取数打断。
 */

/** 从 localStorage 读一组筛选值，非法字段回落到默认值 */
export function readListPrefs(key, schema, defaults = {}) {
  const out = { ...defaults };
  let raw;
  try {
    raw = globalThis.localStorage?.getItem(key);
  } catch (e) {
    return out;
  }
  if (!raw) return out;
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    return out;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return out;
  for (const [field, rule] of Object.entries(schema)) {
    const v = parsed[field];
    if (Array.isArray(rule)) {
      if (rule.includes(v)) out[field] = v;
    } else if (rule === 'number') {
      // 0 是合法值（「未分类」用 0 表示），不能用 `if (v)` 判
      if (Number.isInteger(v) && v >= 0) out[field] = v;
    } else if (rule === 'boolean') {
      if (typeof v === 'boolean') out[field] = v;
    }
  }
  return out;
}

/** 写回筛选值（只写 schema 里的字段，避免把无关状态带进存储） */
export function writeListPrefs(key, values, schema) {
  const out = {};
  for (const field of Object.keys(schema)) {
    if (values[field] !== undefined) out[field] = values[field];
  }
  try {
    globalThis.localStorage?.setItem(key, JSON.stringify(out));
  } catch (e) {
    /* 隐私模式 / 配额满：偏好丢失不影响当前操作 */
  }
}
