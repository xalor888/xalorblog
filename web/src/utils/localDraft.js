/** 本地草稿工具（评论/留言共用）：防抖由调用方负责，本模块只管读写与过期 */

const TTL = 24 * 3600 * 1000; // 24 小时过期，避免恢复陈旧内容

/**
 * 保存草稿（内容为空时清除）
 * @param {string} key localStorage 键
 * @param {string} content 内容
 */
export function saveDraft(key, content) {
  try {
    if (String(content || '').trim()) {
      localStorage.setItem(key, JSON.stringify({ content: String(content), at: Date.now() }));
    } else {
      localStorage.removeItem(key);
    }
    return true;
  } catch (e) {
    /* 隐私模式/配额满返回 false，让调用方不再显示「已自动保存」 */
    return false;
  }
}

/**
 * 读取草稿：24 小时内且内容非空才返回，否则清理过期键
 * @param {string} key localStorage 键
 * @returns {string} 草稿内容（无/过期返回空串）
 */
export function loadDraft(key) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return '';
    const saved = JSON.parse(raw);
    const fresh = saved && saved.at && Date.now() - Number(saved.at) < TTL;
    if (fresh && typeof saved.content === 'string' && saved.content.trim()) {
      return saved.content;
    }
    localStorage.removeItem(key); // 过期/损坏草稿直接清理
    return '';
  } catch (e) {
    // JSON.parse 抛异常时会直接跳到这里 —— 上面那行「过期/损坏草稿直接清理」
    // 永远走不到，损坏的键就留在 localStorage 里烂着
    // （实测：写入 "not json{{{" 后 loadDraft 返回空串，但键仍在）。
    // 注释承诺了要清理，就把清理补在真正能覆盖损坏场景的分支里。
    try { localStorage.removeItem(key); } catch (_) { /* 隐私模式忽略 */ }
    return '';
  }
}

/** 清除草稿 */
export function clearDraft(key) {
  try {
    localStorage.removeItem(key);
  } catch (e) { /* 忽略 */ }
}
