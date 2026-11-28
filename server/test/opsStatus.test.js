/**
 * 仪表盘运维状态（D1）：备份新鲜度 + 证书到期（离线，零 DB、零网络）
 *
 * 这一块的风险不是「显示不好看」，而是**显示成绿灯**：
 * 备份脚本失败、证书只剩 10 天，仪表盘仍写「正常」，等于让人停止检查。
 * 所以每条断言都围绕「失败必须落到 unknown/error，不能回落到 ok」。
 *
 * 证书夹具是 openssl 生成的自签证书（只含公钥，无任何真实密钥），
 * 到期日固定，测试用注入的 `now` 而不是等到 2036 年。
 */

'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  BACKUP_STALE_HOURS,
  CERT_WARN_DAYS,
  backupStatus,
  certStatus,
  opsStatus,
  parseCertNotAfter,
  pemToDer,
  todoFromStatus,
} = require('../src/utils/opsStatus');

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

const FIXTURE_CERT = path.join(__dirname, 'fixtures', 'ops-cert.pem');
const CERT_NOT_AFTER = Date.UTC(2036, 10, 25, 22, 57, 7);
const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'xalor-ops-'));
}

console.log('\n【1. 证书到期解析（真实 DER，不猜）】');
{
  const pem = fs.readFileSync(FIXTURE_CERT, 'utf8');
  const der = pemToDer(pem);
  ok('PEM 能取出 DER', Buffer.isBuffer(der) && der.length > 100);
  ok('解析出的 notAfter 与 openssl 一致', parseCertNotAfter(der) === CERT_NOT_AFTER,
    String(parseCertNotAfter(der)));

  ok('非证书块被拒绝（不解析私钥）', pemToDer('-----BEGIN PRIVATE KEY-----\nAAAA\n-----END PRIVATE KEY-----') === null);
  ok('坏 base64 被拒绝', pemToDer('-----BEGIN CERTIFICATE-----\n!!!!\n-----END CERTIFICATE-----') === null);
  ok('空串被拒绝', pemToDer('') === null);
  ok('截断的 DER 返回 null 而不是抛错', parseCertNotAfter(Buffer.from([0x30, 0x82, 0xff])) === null);
  ok('随机字节返回 null', parseCertNotAfter(Buffer.from('not a certificate')) === null);

  const base = { now: CERT_NOT_AFTER - 100 * DAY };
  const s = certStatus(FIXTURE_CERT, base);
  ok('剩余 100 天 → ok', s.state === 'ok' && s.days === 100, JSON.stringify(s));
  ok('返回 ISO 到期时间', s.expiresAt === new Date(CERT_NOT_AFTER).toISOString(), s.expiresAt);

  const warn = certStatus(FIXTURE_CERT, { now: CERT_NOT_AFTER - 10 * DAY });
  ok(`剩余 10 天（≤${CERT_WARN_DAYS}）→ warn`, warn.state === 'warn' && warn.days === 10, JSON.stringify(warn));

  const edge = certStatus(FIXTURE_CERT, { now: CERT_NOT_AFTER - CERT_WARN_DAYS * DAY });
  ok('恰好在提醒阈值上 → warn（不是 ok）', edge.state === 'warn', JSON.stringify(edge));

  const expired = certStatus(FIXTURE_CERT, { now: CERT_NOT_AFTER + 3 * DAY });
  ok('过期 3 天 → expired', expired.state === 'expired' && expired.days === -3, JSON.stringify(expired));

  const partial = certStatus(FIXTURE_CERT, { now: CERT_NOT_AFTER - 0.4 * DAY });
  ok('不足 1 天向上取整为 1（不显示 0 天）', partial.days === 1, String(partial.days));
}

console.log('\n【2. 证书读取失败必须是 unknown，不能是 ok】');
{
  ok('文件不存在 → unknown', certStatus('/nonexistent/cert.pem').state === 'unknown');
  ok('未配置路径 → unknown', certStatus('').state === 'unknown');
  ok('路径是目录 → unknown', (() => {
    const dir = tmpDir();
    return certStatus(dir).state === 'unknown';
  })());
  const bad = path.join(tmpDir(), 'bad.pem');
  fs.writeFileSync(bad, '-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----');
  ok('内容不是合法证书 → unknown', certStatus(bad).state === 'unknown');
  ok('未知状态带可读原因', typeof certStatus('').reason === 'string' && certStatus('').reason.length > 0);
}

console.log('\n【3. 备份新鲜度】');
{
  const dir = tmpDir();
  const now = Date.UTC(2026, 10, 29, 12, 0, 0);
  const write = (name, ageHours, size = 1024) => {
    const file = path.join(dir, name);
    fs.writeFileSync(file, Buffer.alloc(size, 0x41));
    const t = new Date(now - ageHours * HOUR);
    fs.utimesSync(file, t, t);
    return file;
  };

  ok('空目录 → missing（不是 ok）', backupStatus(dir, { now }).state === 'missing');
  ok('目录不存在 → missing', backupStatus('/nonexistent/backups', { now }).state === 'missing');
  ok('未配置目录 → unknown', backupStatus('', { now }).state === 'unknown');

  write('xalor_db_old.sql', 100);
  write('xalor_db_new.sql', 2, 2048);
  const fresh = backupStatus(dir, { now });
  ok('取最新一份（按 mtime 而非文件名）', fresh.latest === 'xalor_db_new.sql', fresh.latest);
  ok('新鲜备份 → ok 且小时数正确', fresh.state === 'ok' && fresh.hours === 2, JSON.stringify(fresh));
  ok('带回文件大小', fresh.size === 2048, String(fresh.size));

  const stale = backupStatus(dir, { now: now + BACKUP_STALE_HOURS * HOUR + HOUR });
  ok(`超过 ${BACKUP_STALE_HOURS} 小时 → stale`, stale.state === 'stale', JSON.stringify(stale));

  // 最新备份写在 now-2h，把「现在」推到 2h + 阈值，剩余时长恰好等于阈值
  const boundary = backupStatus(dir, { now: now + (BACKUP_STALE_HOURS - 2) * HOUR });
  ok('恰好等于阈值仍是 ok（只有超过才告警）', boundary.state === 'ok', JSON.stringify(boundary));

  // 子目录不该被当成备份文件
  const nested = tmpDir();
  fs.mkdirSync(path.join(nested, 'releases'));
  ok('只数文件、不数目录', backupStatus(nested, { now }).state === 'missing');
}

console.log('\n【4. 待办文案：状态与文案一一对应】');
{
  ok('备份 ok', todoFromStatus('backup', { state: 'ok', hours: 3 }).level === 'ok');
  ok('备份 stale → warn', todoFromStatus('backup', { state: 'stale', hours: 40 }).level === 'warn');
  ok('备份 missing → error', todoFromStatus('backup', { state: 'missing' }).level === 'error');
  ok('备份 unknown → unknown', todoFromStatus('backup', { state: 'unknown' }).level === 'unknown');
  ok('证书 warn → warn', todoFromStatus('cert', { state: 'warn', days: 9 }).level === 'warn');
  ok('证书 expired → error 且显示已过期', (() => {
    const t = todoFromStatus('cert', { state: 'expired', days: -5 });
    return t.level === 'error' && t.text.includes('5');
  })());
  ok('证书 unknown → unknown', todoFromStatus('cert', { state: 'unknown' }).level === 'unknown');
  ok('文案不含「正常」冒充未知', !todoFromStatus('cert', { state: 'unknown' }).text.includes('正常'));
}

console.log('\n【5. 汇总：一项失败不连累另一项】');
{
  const dir = tmpDir();
  const now = Date.now();
  const f = path.join(dir, 'backup.sql');
  fs.writeFileSync(f, 'x');
  const all = opsStatus({ backupDir: dir, certFile: FIXTURE_CERT, now });
  ok('两项都返回', all.backup && all.cert);
  ok('备份 ok', all.backup.state === 'ok');
  ok('证书 ok', all.cert.state === 'ok');
  ok('每项都带 todo', all.backup.todo && all.cert.todo);

  const broken = opsStatus({ backupDir: '/nonexistent/backups', certFile: FIXTURE_CERT, now });
  ok('备份失败时证书仍正常', broken.backup.state === 'missing' && broken.cert.state === 'ok');

  const fsBroken = {
    statSync: () => { throw new Error('EACCES'); },
    readdirSync: () => { throw new Error('EACCES'); },
    readFileSync: () => { throw new Error('EACCES'); },
  };
  const thrown = opsStatus({ backupDir: dir, certFile: FIXTURE_CERT, now, fsImpl: fsBroken });
  ok('fs 抛错时降级为 unknown 而不是抛异常', thrown.backup.state === 'unknown' && thrown.cert.state === 'unknown',
    JSON.stringify(thrown));
}

console.log(`\nopsStatus 套件结果: ${passed} 通过, ${failed} 失败`);
if (failed) {
  console.log('失败项：');
  for (const f of failures) console.log(`  - ${f}`);
  process.exit(1);
}
