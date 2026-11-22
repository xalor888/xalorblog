/**
 * P6 冷启动门禁的**保真度**测试（零 IO、零网络、零 DB）。
 *
 * 一个测量脚本最危险的失败不是红，而是**永远绿**：
 *   - 把 ready 解析成 null 却当成 0ms；
 *   - RSS 上限写成 3000MB；
 *   - SSH 失败后 catch 住照样退出 0；
 *   - 「慢查询 0 条」其实是没读到值。
 * 下面先证明判据会为每一种坏输入变红，再检查脚本本身没有削弱边界。
 */

'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const rules = require('../scripts/lib/runtimeRules');

let pass = 0, fail = 0;
const failures = [];
function ok(name, fn) {
  try { fn(); pass++; console.log(`  ✓ ${name}`); }
  catch (e) { fail++; console.log(`  ✗ ${name} — ${e.message}`); failures.push(name); }
}

const ROOT = path.join(__dirname, '..');
const SCRIPT = fs.readFileSync(path.join(ROOT, 'scripts', 'check-cold-start.js'), 'utf8');
// 只检查代码，不把注释里的「不该出现」当成违规（本仓库的注释会复述实现）。
const CODE = SCRIPT
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/(^|\n)\s*\/\/[^\n]*/g, '$1');

console.log('\n【A. /proc 与 systemd 读数解析】');
ok('VmRSS 正常行解析为 kB', () => {
  assert.strictEqual(rules.parseVmRssKb('Name:\tnode\nVmRSS:\t121960 kB\nThreads:\t11\n'), 121960);
});
ok('缺 VmRSS 返回 null（不是 0）', () => {
  assert.strictEqual(rules.parseVmRssKb('Name:\tnote\nThreads:\t1\n'), null);
});
ok('VmRSS 非数字返回 null', () => assert.strictEqual(rules.parseVmRssKb('VmRSS:\tabc kB'), null));
ok('MainPID 只接受正整数', () => {
  assert.strictEqual(rules.parseMainPid(' 4242\n'), 4242);
  assert.strictEqual(rules.parseMainPid('0'), null);
  assert.strictEqual(rules.parseMainPid(''), null);
});
ok('Slow_queries / slow_query_log 解析', () => {
  assert.strictEqual(rules.parseSlowQueries('0\n'), 0);
  assert.strictEqual(rules.parseSlowQueries(''), null);
  assert.strictEqual(rules.parseSlowLogEnabled('OFF'), false);
  assert.strictEqual(rules.parseSlowLogEnabled('ON'), true);
  assert.strictEqual(rules.parseSlowLogEnabled(''), null);
});

console.log('\n【B. 判据：合格输入必须通过】');
ok('2s 内就绪 + 120MB + 无慢查询 → 0 违例', () => {
  const r = rules.coldStartVerdict({
    readyMs: 900, rssKb: 120 * 1024, slowBefore: 0, slowAfter: 0, active: true, slowLogEnabled: false,
  });
  assert.deepStrictEqual(r.violations, []);
  assert.strictEqual(r.metrics.ready_ms, 900);
});

console.log('\n【C. 判据：每一种坏输入都必须变红】');
const bad = (name, input, re) => ok(name, () => {
  const r = rules.coldStartVerdict(input);
  assert.ok(r.violations.some((v) => re.test(v)), `实际违例：${r.violations.join(' | ')}`);
});
bad('ready 超 2s', { readyMs: 2001, rssKb: 100 * 1024, slowBefore: 0, slowAfter: 0, active: true, slowLogEnabled: true }, /ready .*> 2000ms/);
bad('ready 解析失败（null 不能当 0）', { readyMs: null, rssKb: 100 * 1024, slowBefore: 0, slowAfter: 0, active: true, slowLogEnabled: true }, /ready 时间无法解析/);
bad('RSS 超 300MB', { readyMs: 800, rssKb: 300 * 1024 + 1, slowBefore: 0, slowAfter: 0, active: true, slowLogEnabled: true }, /RSS .*> 300MB/);
bad('RSS 解析失败', { readyMs: 800, rssKb: null, slowBefore: 0, slowAfter: 0, active: true, slowLogEnabled: true }, /RSS 无法解析/);
bad('服务不 active', { readyMs: 800, rssKb: 1024, slowBefore: 0, slowAfter: 0, active: false, slowLogEnabled: true }, /不是 active/);
bad('窗口内新增慢查询', { readyMs: 800, rssKb: 1024, slowBefore: 2, slowAfter: 3, active: true, slowLogEnabled: true }, /新增 1 条/);
bad('累计慢查询非 0', { readyMs: 800, rssKb: 1024, slowBefore: 2, slowAfter: 2, active: true, slowLogEnabled: true }, /累计慢查询 2 条/);
bad('慢查询计数回退', { readyMs: 800, rssKb: 1024, slowBefore: 5, slowAfter: 4, active: true, slowLogEnabled: true }, /计数回退/);
bad('slow_query_log 状态读不到', { readyMs: 800, rssKb: 1024, slowBefore: 0, slowAfter: 0, active: true, slowLogEnabled: null }, /slow_query_log 状态无法解析/);

console.log('\n【D. 边界不能被脚本削弱】');
ok('SSH 只用 BatchMode（不弹密码交互）', () => assert.ok(/'-o', 'BatchMode=yes'/.test(CODE)));
ok('没有 sshpass / 密码参数', () => {
  assert.ok(!/sshpass/.test(CODE), '脚本里出现 sshpass');
  assert.ok(!/PasswordAuthentication|IdentityFile/.test(CODE));
});
ok('Host 头做白名单校验（防命令注入）', () => assert.ok(/\[A-Za-z0-9\.-\]\+/.test(CODE)));
ok('计时走生产回环 /api/health/ready', () => {
  assert.ok(/127\.0\.0\.1:3000\/api\/health\/ready/.test(CODE));
});
ok('RSS 从 MainPID 的 /proc 读取，而不是 ps 估算', () => {
  assert.ok(/MainPID/.test(CODE) && /\/proc\/\$PID\/status/.test(CODE) && /VmRSS/.test(CODE));
});
ok('慢查询读数走本地 socket，不把密码放命令行', () => {
  assert.ok(/sudo mysql -N -B -e/.test(CODE));
  assert.ok(!/mysql -p|MYSQL_PWD=/.test(CODE), '不要把密码放进参数或环境变量');
});
ok('只重启 xalor-blog，不重启 MySQL', () => {
  assert.ok(/systemctl restart xalor-blog/.test(CODE));
  assert.ok(!/systemctl restart mysql|mysql\.service/.test(CODE));
});
ok('--assert 下违例必须退出 1（不是恒 0）', () => {
  assert.ok(/if \(ASSERT && verdict\.violations\.length\) process\.exit\(1\)/.test(CODE));
});
ok('SSH 执行失败退出非 0（不吞错）', () => {
  assert.ok(/catch \(e\)[\s\S]*?process\.exit\(2\)/.test(CODE));
});
ok('不读取凭据文件 / 不打印 .env', () => {
  assert.ok(!/xalor-credentials|\.env/.test(CODE));
});

console.log('\n【E. 启动顺序：三项恢复必须并发且都先于 listen】');
{
  const serverSrc = fs.readFileSync(path.join(ROOT, 'src', 'server.js'), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|\n)\s*\/\/[^\n]*/g, '$1');
  const listenAt = serverSrc.indexOf('app.listen(');
  const banAt = serverSrc.indexOf('loadPersistedBans');
  const ticketAt = serverSrc.indexOf('loadPersistedTickets');
  const secAt = serverSrc.indexOf('securitySettings.reload');
  ok('listen 之前恢复封禁/票据/安全配置', () =>
    assert.ok(listenAt > 0 && banAt > 0 && ticketAt > 0 && secAt > 0
      && banAt < listenAt && ticketAt < listenAt && secAt < listenAt,
      `listen=${listenAt} ban=${banAt} ticket=${ticketAt} sec=${secAt}`));
  ok('三项恢复在同一个 Promise.all 里（串行 await 会拉长冷启动）', () => {
    const block = serverSrc.slice(Math.max(0, banAt - 200), secAt + 80);
    assert.ok(/Promise\.all\(/.test(block), '启动恢复仍是串行 await');
    assert.ok(!/await loadPersistedBans\(\);\s*await loadPersistedTickets\(\);/.test(serverSrc));
  });
  ok('自检：串行写法会被判红', () => {
    const serial = 'await loadPersistedBans();\nawait loadPersistedTickets();\nawait securitySettings.reload();\napp.listen(';
    assert.ok(/await loadPersistedBans\(\);\s*await loadPersistedTickets\(\);/.test(serial));
  });
}

console.log(`\n结果：${pass} 通过 / ${fail} 失败`);
if (fail) {
  console.log(`失败项：${failures.join('、')}`);
  process.exit(1);
}
