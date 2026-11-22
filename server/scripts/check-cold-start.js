#!/usr/bin/env node
/**
 * 冷启动验收（P6）。
 *
 * 判据（全部为硬门槛）：
 *   A. `systemctl restart xalor-blog` 到 `/api/health/ready` 返回 200 的时间 < 2000ms；
 *   B. 预热后的常驻内存（`/proc/<MainPID>/status` 的 VmRSS）< 300MB；
 *   C. 观测窗口内 `Slow_queries` 增量为 0，且累计值为 0（无慢查询告警）；
 *   D. 重启后服务状态必须是 active。
 *
 * 为什么不是「curl 一下线上域名」：那测的是 ESA/网络；也不必在服务器上跑构建
 * （2G 内存的机器跑 dev server 是 brief §8 明令禁止的）。本脚本通过 SSH 在
 * **生产机的回环地址**上计时，把网络从数字里剔掉。
 *
 * 只读边界：除 `systemctl restart`（本轮验收明确要求的动作）外不改任何配置；
 * 不读 `/root/xalor-credentials.txt`、不打印 `.env`、不把密码放进命令行——
 * MySQL 读数走 `sudo mysql` 的本地 socket。
 *
 * 用法：
 *   cd server && node scripts/check-cold-start.js --ssh xalor-sv
 *   cd server && node scripts/check-cold-start.js --ssh xalor-sv --assert --json
 *
 * `--assert` 下有任一违例退出 1。SSH 只用 BatchMode（无密码交互）。
 */

'use strict';

const { execFileSync } = require('child_process');
const { parseVmRssKb, parseMainPid, parseSlowQueries, parseSlowLogEnabled, coldStartVerdict } = require('./lib/runtimeRules');

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] && !process.argv[i + 1].startsWith('--')
    ? process.argv[i + 1]
    : fallback;
}

const SSH_HOST = arg('ssh', 'xalor-sv');
const HOST_HEADER = arg('host', 'blog.xalor.cn');
const ASSERT = process.argv.includes('--assert');
const JSON_OUT = process.argv.includes('--json');

/** 远端脚本：固定内容，不接受任何外部拼接（避免把参数注入 shell）。 */
function remoteScript(hostHeader) {
  // host 值来自本机参数，但只允许域名字符，拒绝引号/分号等注入字符。
  if (!/^[A-Za-z0-9.-]+$/.test(hostHeader)) throw new Error(`非法 Host 头: ${hostHeader}`);
  return `
set -u
HOST_HEADER='${hostHeader}'
URL='http://127.0.0.1:3000/api/health/ready'
READY_LIMIT_MS=5000

mysql_val() { sudo mysql -N -B -e "SHOW GLOBAL VARIABLES LIKE '$1'" 2>/dev/null | awk 'NR==1{print $2}'; }
mysql_status() { sudo mysql -N -B -e "SHOW GLOBAL STATUS LIKE '$1'" 2>/dev/null | awk 'NR==1{print $2}'; }

SLOW_LOG=$(mysql_val slow_query_log)
SLOW_BEFORE=$(mysql_status Slow_queries)
if [ -z "$SLOW_LOG" ] || [ -z "$SLOW_BEFORE" ]; then
  echo "RESULT_ERR cannot-read-slow-query-state"
  exit 3
fi

T0=$(date +%s%N)
if ! sudo systemctl restart xalor-blog; then
  echo "RESULT_ERR restart-failed"
  exit 4
fi

READY_MS=''
while :; do
  CODE=$(curl -s -o /dev/null -w '%{http_code}' -m 1 -H "Host: $HOST_HEADER" "$URL" 2>/dev/null || true)
  NOW=$(date +%s%N)
  ELAPSED=$(( (NOW - T0) / 1000000 ))
  if [ "$CODE" = '200' ]; then
    READY_MS=$ELAPSED
    break
  fi
  if [ "$ELAPSED" -ge "$READY_LIMIT_MS" ]; then
    break
  fi
  sleep 0.05
done

ACTIVE=$(systemctl is-active xalor-blog 2>/dev/null || true)
PID_RAW=$(systemctl show -p MainPID --value xalor-blog 2>/dev/null || true)
PID=$(printf '%s' "$PID_RAW" | tr -d '[:space:]')

RSS_READY=''
if [ -n "$PID" ] && [ "$PID" != '0' ] && [ -r "/proc/$PID/status" ]; then
  RSS_READY=$(awk '/VmRSS:/{print $2}' "/proc/$PID/status" 2>/dev/null || true)
fi

# 预热：健康探针 + 免票的 summary，各 10 次；再静置 1s 读常驻内存。
if [ "$ACTIVE" = 'active' ]; then
  i=0
  while [ "$i" -lt 10 ]; do
    curl -s -o /dev/null -m 2 -H "Host: $HOST_HEADER" "$URL" 2>/dev/null || true
    curl -s -o /dev/null -m 2 -H "Host: $HOST_HEADER" 'http://127.0.0.1:3000/api/home/summary' 2>/dev/null || true
    i=$((i + 1))
  done
  sleep 1
fi

RSS_WARM=''
if [ -n "$PID" ] && [ "$PID" != '0' ] && [ -r "/proc/$PID/status" ]; then
  RSS_WARM=$(awk '/VmRSS:/{print $2}' "/proc/$PID/status" 2>/dev/null || true)
fi
SLOW_AFTER=$(mysql_status Slow_queries)

printf 'RESULT {"ready_ms":"%s","rss_kb":"%s","rss_warm_kb":"%s","pid":"%s","active":"%s","slow_log":"%s","slow_before":"%s","slow_after":"%s"}\\n' \\
  "$READY_MS" "$RSS_READY" "$RSS_WARM" "$PID" "$ACTIVE" "$SLOW_LOG" "$SLOW_BEFORE" "$SLOW_AFTER"
`;
}

function runRemote() {
  const script = remoteScript(HOST_HEADER);
  const out = execFileSync('ssh', [
    '-o', 'BatchMode=yes',
    '-o', 'ConnectTimeout=10',
    '-o', 'ServerAliveInterval=5',
    SSH_HOST,
    'bash', '-s',
  ], { input: script, encoding: 'utf8', timeout: 45000, stdio: ['pipe', 'pipe', 'pipe'] });
  return out;
}

function parseRemote(out) {
  const line = String(out || '').split('\n').find((l) => l.trim().startsWith('RESULT {'));
  if (!line) return { error: String(out || '').trim().slice(-400) || '没有 RESULT 行' };
  const at = line.indexOf('{');
  try { return { raw: JSON.parse(line.slice(at)) }; } catch (e) { return { error: `RESULT JSON 解析失败: ${e.message}` }; }
}

function numOrNull(v) {
  if (v === '' || v === undefined || v === null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

async function main() {
  console.log(`\n冷启动验收（P6）：ssh=${SSH_HOST}  Host=${HOST_HEADER}`);
  console.log('='.repeat(78));

  let out;
  try { out = runRemote(); } catch (e) {
    console.error(`  ✗ SSH/远端执行失败：${e.message}`);
    process.exit(2);
  }

  const parsed = parseRemote(out);
  if (parsed.error) {
    console.error(`  ✗ 远端结果不可用：${parsed.error}`);
    process.exit(2);
  }

  const raw = parsed.raw;
  const readyMs = numOrNull(raw.ready_ms);
  const rssReady = numOrNull(raw.rss_kb);
  const rssWarm = numOrNull(raw.rss_warm_kb);
  // 取两个读数里更大的那个：冷启动瞬间的低值不能掩盖预热后的常驻值。
  const rssKb = rssReady !== null && rssWarm !== null ? Math.max(rssReady, rssWarm) : (rssWarm ?? rssReady);
  const slowBefore = parseSlowQueries(raw.slow_before);
  const slowAfter = parseSlowQueries(raw.slow_after);
  const slowLogEnabled = parseSlowLogEnabled(raw.slow_log);
  const active = raw.active === 'active';
  const pid = parseMainPid(raw.pid);

  console.log(`\n读数：active=${raw.active}  pid=${pid ?? '(无)'}  `
    + `ready=${readyMs === null ? '(未就绪)' : `${readyMs}ms`}  `
    + `RSS=${rssKb === null ? '(未读到)' : `${(rssKb / 1024).toFixed(1)}MB`}  `
    + `slow_query_log=${raw.slow_log}  Slow_queries ${slowBefore} → ${slowAfter}`);

  const verdict = coldStartVerdict({
    readyMs, rssKb, slowBefore, slowAfter, active, slowLogEnabled,
  });

  for (const v of verdict.violations) console.log(`  ✗ ${v}`);
  if (!verdict.violations.length) console.log('  ✓ ready <2s、RSS <300MB、无新增/历史慢查询');

  if (JSON_OUT) {
    console.log(JSON.stringify({ ssh: SSH_HOST, host: HOST_HEADER, pid, rss_ready_kb: rssReady, rss_warm_kb: rssWarm, ...verdict }, null, 2));
  }

  if (ASSERT && verdict.violations.length) process.exit(1);
}

main().catch((e) => {
  console.error(`冷启动门禁异常：${e.message}`);
  process.exit(2);
});
