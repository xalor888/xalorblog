/**
 * 运维状态探测：备份新鲜度 + 证书到期（D1「今日待办」的数据面）
 *
 * 为什么必须探测而不是写死：
 * 仪表盘上「备份正常 / 证书有效」两个绿灯最容易变成谎话 —— 备份脚本某天失败、
 * 证书被换成 30 天有效期的临时证书，界面仍然一片绿。这类「绿灯是常量」的
 * 仪表盘比没有仪表盘更糟：它让人停止检查。
 *
 * 三条设计约束：
 *   1. **只读**：这里不触发备份、不读证书私钥，只 `stat` 目录与解析证书公钥部分。
 *   2. **失败即未知**：读不到就给 `unknown` + 原因，绝不回退成「正常」。
 *   3. **零依赖**：证书到期时间用最小 DER 解析，不引入 x509 库；
 *      解析失败也归为 `unknown`，不猜。
 */

'use strict';

const fs = require('fs');
const path = require('path');

const DAY_MS = 24 * 3600 * 1000;

/** 备份超过这个小时数就算「过期」（每日 02:00 跑，留 1.5 个周期的余量） */
const BACKUP_STALE_HOURS = 36;
/** 证书剩余天数低于该值要提醒续期 */
const CERT_WARN_DAYS = 21;

/**
 * 目录里最新的备份文件。
 *
 * 只看普通文件；目录项读不了（权限/不存在）时返回 null，由调用方转成 unknown。
 * 按 mtime 而不是文件名排序：备份脚本的文件名带时间戳，但人工补跑/改名后
 * 文件名不再可信，mtime 才是「这份文件什么时候写下的」。
 */
function latestFileIn(dir, fsImpl = fs) {
  let entries;
  try {
    entries = fsImpl.readdirSync(dir, { withFileTypes: true });
  } catch (e) {
    return { error: e };
  }
  let best = null;
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const full = path.join(dir, entry.name);
    let st;
    try {
      st = fsImpl.statSync(full);
    } catch (e) {
      continue;
    }
    const mtime = st.mtime instanceof Date ? st.mtime.getTime() : Number(st.mtime);
    if (!Number.isFinite(mtime)) continue;
    if (!best || mtime > best.mtime) best = { name: entry.name, mtime, size: Number(st.size) || 0 };
  }
  return { latest: best };
}

/**
 * 备份状态。
 * @returns {{state:'ok'|'stale'|'missing'|'unknown', hours:number|null, latest:string|null, size:number|null, dir:string, reason?:string}}
 */
function backupStatus(dir, { now = Date.now(), fsImpl = fs, staleHours = BACKUP_STALE_HOURS } = {}) {
  const base = { dir: String(dir || ''), latest: null, size: null, hours: null };
  if (!dir) return { ...base, state: 'unknown', reason: '未配置备份目录' };
  let st;
  try {
    st = fsImpl.statSync(dir);
  } catch (e) {
    // ENOENT 才是「没有备份」；EACCES/EPERM 是「我们不知道」——
    // 把权限问题报成 missing，会让人以为备份从未生成过，去重跑一个其实存在的备份。
    if (e && e.code === 'ENOENT') return { ...base, state: 'missing', reason: '备份目录不存在' };
    return { ...base, state: 'unknown', reason: '备份目录不可读（权限或 IO 错误）' };
  }
  if (!st.isDirectory()) return { ...base, state: 'unknown', reason: '备份路径不是目录' };
  const scanned = latestFileIn(dir, fsImpl);
  if (scanned.error) {
    if (scanned.error.code === 'ENOENT') return { ...base, state: 'missing', reason: '备份目录不存在' };
    return { ...base, state: 'unknown', reason: '备份目录不可读（权限或 IO 错误）' };
  }
  const latest = scanned.latest;
  if (!latest) return { ...base, state: 'missing', reason: '备份目录里没有文件' };
  const hours = Math.max(0, Math.round(((now - latest.mtime) / 3600000) * 10) / 10);
  return {
    ...base,
    latest: latest.name,
    size: latest.size,
    hours,
    state: hours > staleHours ? 'stale' : 'ok',
  };
}

/**
 * 从 PEM 文本里取出 DER 字节。
 * 只接受 CERTIFICATE 块：私钥、CSR 一律不解析（也不该出现在这个位置）。
 */
function pemToDer(pem) {
  const m = String(pem || '').match(/-----BEGIN CERTIFICATE-----([\s\S]*?)-----END CERTIFICATE-----/);
  if (!m) return null;
  const b64 = m[1].replace(/\s+/g, '');
  if (!b64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) return null;
  try {
    return Buffer.from(b64, 'base64');
  } catch (e) {
    return null;
  }
}

/** 读 DER 的 TLV 头：返回 {tag, start, len, next}；长度非法返回 null */
function readTlv(buf, offset) {
  if (!Buffer.isBuffer(buf) || offset + 2 > buf.length) return null;
  const tag = buf[offset];
  let i = offset + 1;
  let len = buf[i++];
  if (len & 0x80) {
    const n = len & 0x7f;
    // 0x80 是不定长（DER 不允许）；>4 字节长度在证书里不存在，直接判坏
    if (n === 0 || n > 4 || i + n > buf.length) return null;
    len = 0;
    for (let k = 0; k < n; k++) len = len * 256 + buf[i++];
  }
  if (len < 0 || i + len > buf.length) return null;
  return { tag, start: i, len, next: i + len };
}

/**
 * 解析 X.509 的 notAfter（UTCTime / GeneralizedTime）。
 *
 * 证书结构：Certificate ::= SEQUENCE { tbsCertificate, signatureAlgorithm, signatureValue }
 * tbsCertificate 里的 validity 是第 5 个元素（version 可选，存在时是 [0] 显式标签）。
 * 这里只做「定位到 validity 的第二个时间」，不校验签名 —— 目的是显示到期日，
 * 不是信任判断；信任由浏览器/系统证书链负责。
 */
function parseCertNotAfter(der) {
  const cert = readTlv(der, 0);
  if (!cert || cert.tag !== 0x30) return null;
  const tbs = readTlv(der, cert.start);
  if (!tbs || tbs.tag !== 0x30) return null;
  let p = tbs.start;
  let first = readTlv(der, p);
  if (!first) return null;
  // 可选 version：[0] EXPLICIT (0xA0) 作为 tbs 的第一个元素
  if (first.tag === 0xa0) {
    p = first.next;
    first = readTlv(der, p);
    if (!first) return null;
  }
  // serialNumber(INTEGER) → signature(SEQUENCE) → issuer(SEQUENCE) → validity(SEQUENCE)
  let cur = first;
  for (let i = 0; i < 3; i++) {
    if (!cur) return null;
    cur = readTlv(der, cur.next);
  }
  if (!cur || cur.tag !== 0x30) return null;
  const notBefore = readTlv(der, cur.start);
  if (!notBefore) return null;
  const notAfter = readTlv(der, notBefore.next);
  if (!notAfter || (notAfter.tag !== 0x17 && notAfter.tag !== 0x18)) return null;
  const text = der.slice(notAfter.start, notAfter.start + notAfter.len).toString('ascii');
  return parseAsn1Time(text, notAfter.tag);
}

/** UTCTime: YYMMDDHHMMSSZ（YY<50 → 20YY，否则 19YY）；GeneralizedTime: YYYYMMDDHHMMSSZ */
function parseAsn1Time(text, tag) {
  const s = String(text || '').replace(/Z$/, '');
  let year;
  let rest;
  if (tag === 0x17) {
    if (!/^\d{12}$/.test(s)) return null;
    const yy = Number(s.slice(0, 2));
    year = yy < 50 ? 2000 + yy : 1900 + yy;
    rest = s.slice(2);
  } else {
    if (!/^\d{14}$/.test(s)) return null;
    year = Number(s.slice(0, 4));
    rest = s.slice(4);
  }
  const month = Number(rest.slice(0, 2));
  const day = Number(rest.slice(2, 4));
  const hour = Number(rest.slice(4, 6));
  const minute = Number(rest.slice(6, 8));
  const second = Number(rest.slice(8, 10));
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  if (hour > 23 || minute > 59 || second > 60) return null;
  const ts = Date.UTC(year, month - 1, day, hour, minute, Math.min(second, 59));
  return Number.isFinite(ts) ? ts : null;
}

/**
 * 证书状态。
 * @param {string} file 证书 PEM 路径（公钥部分即可）
 * @returns {{state:'ok'|'warn'|'expired'|'unknown', days:number|null, expiresAt:string|null, file:string, reason?:string}}
 */
function certStatus(file, { now = Date.now(), fsImpl = fs, warnDays = CERT_WARN_DAYS } = {}) {
  const base = { file: String(file || ''), days: null, expiresAt: null };
  if (!file) return { ...base, state: 'unknown', reason: '未配置证书路径' };
  let pem;
  try {
    pem = fsImpl.readFileSync(file, 'utf8');
  } catch (e) {
    return { ...base, state: 'unknown', reason: '证书文件不存在或不可读' };
  }
  const der = pemToDer(pem);
  if (!der) return { ...base, state: 'unknown', reason: '不是 PEM 证书' };
  const notAfter = parseCertNotAfter(der);
  if (!notAfter) return { ...base, state: 'unknown', reason: '证书到期时间解析失败' };
  // 用 ceil：剩 0.4 天时显示「1 天」比「0 天」更接近事实
  const days = Math.ceil((notAfter - now) / DAY_MS);
  const expiresAt = new Date(notAfter).toISOString();
  if (days < 0) return { ...base, days, expiresAt, state: 'expired' };
  return { ...base, days, expiresAt, state: days <= warnDays ? 'warn' : 'ok' };
}

/**
 * 汇总成仪表盘「今日待办」的一项。
 *
 * 状态到文案的映射集中在这里，前端不再各写一份 —— 否则「unknown 该显示什么」
 * 会在两个地方分叉（一个显示「正常」、一个显示「—」）。
 */
function todoFromStatus(kind, status) {
  const isBackup = kind === 'backup';
  const state = status && status.state;
  if (state === 'ok') {
    return {
      level: 'ok',
      text: isBackup
        ? `${status.hours} 小时前有备份`
        : `${status.days} 天后到期`,
    };
  }
  if (isBackup) {
    if (state === 'stale') return { level: 'warn', text: `备份已 ${status.hours} 小时未更新` };
    if (state === 'missing') return { level: 'error', text: '没有可用备份' };
    return { level: 'unknown', text: '备份状态未知' };
  }
  if (state === 'warn') return { level: 'warn', text: `${status.days} 天后到期，请续期` };
  if (state === 'expired') return { level: 'error', text: `已过期 ${Math.abs(status.days)} 天` };
  return { level: 'unknown', text: '证书状态未知' };
}

/** 汇总入口：任何一项探测抛错都只让该项变 unknown，不连累另一项 */
function opsStatus({ backupDir, certFile, now = Date.now(), fsImpl = fs } = {}) {
  const safe = (fn) => {
    try {
      return fn();
    } catch (e) {
      return { state: 'unknown', reason: '探测异常' };
    }
  };
  const backup = safe(() => backupStatus(backupDir, { now, fsImpl }));
  const cert = safe(() => certStatus(certFile, { now, fsImpl }));
  return {
    backup: { ...backup, todo: todoFromStatus('backup', backup) },
    cert: { ...cert, todo: todoFromStatus('cert', cert) },
  };
}

module.exports = {
  BACKUP_STALE_HOURS,
  CERT_WARN_DAYS,
  backupStatus,
  certStatus,
  opsStatus,
  parseCertNotAfter,
  pemToDer,
  todoFromStatus,
};
