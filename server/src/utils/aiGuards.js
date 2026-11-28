/**
 * AI 链路上的两道「可测闸门」（纯函数 / 纯状态，无 DB、无网络）
 *
 * 1. `riskyImageSource`：后台「外链图转存」的第一跳校验（SSRF）。
 *    原来它内联在 `routes/admin.js` 里，只能靠人工点击验证；抽出来后
 *    每一类绕过写法都能离线断言（A7 要求 SSRF 覆盖）。
 *
 * 2. `createInflightGate`：同一 IP 的并发闸门。
 *    原来是一对裸 `Map` 的 get/set，泄漏一次（异常路径没 release）就会让
 *    那个 IP 永久「上一个问题还没答完」。这里把获取/释放做成对称的闭包，
 *    并给出 `size()` 供测试断言「全部释放后不残留」。
 */

'use strict';

const { isPrivateUrl } = require('./netGuard');

/**
 * 外链图片地址是否危险（true = 拒绝）。
 *
 * 规则：
 *   - 只允许 https（明文 http 会让图片与 Referer 走明文）
 *   - 拒绝 userinfo（`https://user:pass@host/` 常被用来混淆真实 host）
 *   - 拒绝 localhost / *.localhost / *.local / *.internal
 *   - 拒绝 IP 字面量（IPv4 与 IPv6），含 netGuard 覆盖的全部私有/保留段
 *
 * ⚠ 这里只管**第一跳**。真正的请求必须 `redirect: 'manual'`，
 *    否则一个公网域名 302 到 169.254.169.254 就能绕过本函数。
 */
function riskyImageSource(raw) {
  let u;
  try {
    u = new URL(String(raw || ''));
  } catch (e) {
    return true;
  }
  if (u.protocol !== 'https:') return true;
  if (u.username || u.password) return true;
  const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!h) return true;
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return true;
  // IPv6 字面量：URL 解析后 hostname 带方括号（上面已剥），含冒号即可判定
  if (h.includes(':')) return true;
  // IPv4 字面量：含十进制/八进制/十六进制等非常规写法时 URL 会归一化，
  // 因此按「四段数字」与 netGuard 的私有段双重判断
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(h)) return true;
  if (isPrivateUrl(`https://${h}/`)) return true;
  return false;
}

/**
 * 同一 key 的并发计数闸门。
 * @param {number} max 每个 key 允许的并发数
 * @returns {{tryAcquire:(key:string)=>boolean, release:(key:string)=>void, size:()=>number, count:(key:string)=>number, clear:()=>void}}
 */
function createInflightGate(max = 1) {
  const limit = Math.max(1, Number(max) || 1);
  const counts = new Map();

  function count(key) {
    return counts.get(String(key)) || 0;
  }

  function tryAcquire(key) {
    const k = String(key);
    const n = count(k);
    if (n >= limit) return false;
    counts.set(k, n + 1);
    return true;
  }

  function release(key) {
    const k = String(key);
    const n = count(k);
    // 多释放一次不能变成 -1（否则下一次 acquire 会被永久放行）
    if (n <= 1) counts.delete(k);
    else counts.set(k, n - 1);
  }

  return {
    tryAcquire,
    release,
    count,
    size: () => counts.size,
    clear: () => counts.clear(),
  };
}

module.exports = { riskyImageSource, createInflightGate };
