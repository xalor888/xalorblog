/**
 * 登录两步验证（TOTP）流程门禁。
 *
 * 背景：线上开启 2FA 后登录页没有验证码输入框，账号被锁死。
 * 根因有两处，都是「靠字符串猜状态」造成的：
 *   1. 前端拿 `e.message` 匹配中文「两步验证」，但 axios 抛的是
 *      `Request failed with status code 401`，永远匹配不上；
 *   2. 服务端「密码对了但没带验证码」也记了一次风控分，
 *      正常登录几次就会把自己的 IP 封掉。
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseTotpChallenge } from '../src/utils/totpChallenge.js';

const here = dirname(fileURLToPath(import.meta.url));
const read = (p) => readFileSync(join(here, '..', p), 'utf8');

let pass = 0;
const failures = [];
function ok(name, cond, detail = '') {
  if (cond) { pass += 1; console.log(`  ✓ ${name}`); }
  else { failures.push(`${name}${detail ? ` — ${detail}` : ''}`); console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`); }
}

const login = read('src/views/admin/Login.vue');
const auth = read('src/stores/auth.js');
const api = read('src/api/index.js');
const serverAuth = readFileSync(join(here, '..', '..', 'server/src/routes/auth.js'), 'utf8');

console.log('\n【前端：用响应体判据，不用错误文案猜】');
// 判据已抽到纯函数：登录页必须调用 parseTotpChallenge(body)，而
// utils/totpChallenge.js 必须仍读 data.totp_required（旧服务端兼容）。
// 两处都断言，避免「组件调了函数、函数却不再看标记」这种半迁移。
ok('登录页调用 parseTotpChallenge(body)',
  /parseTotpChallenge\(body\)/.test(login), '登录页没有接结构化判据');
ok('纯函数读取 data.totp_required（兼容旧服务端）',
  /totp_required\s*===\s*true/.test(read('src/utils/totpChallenge.js')),
  '缺 totp_required 判据');
ok('登录页不再只靠 e.message 匹配中文',
  !/if\s*\(\s*\/两步验证\|验证码\/\.test\(/.test(login));
ok('登录页走纯函数判据（不把临时状态逻辑散在组件里）',
  /parseTotpChallenge\(body\)/.test(login));
ok('验证码框出现后聚焦的是 totp 输入框',
  /totpRef\.value\?\.focus/.test(login), '聚焦错框会让用户以为没有输入位置');
ok('登录请求传 silent（待输入验证码不弹错误 toast）',
  (() => {
    const i = login.indexOf('await auth.login(');
    if (i < 0) return false;
    const call = login.slice(i, login.indexOf('});', i));
    return /silent:\s*true/.test(call);
  })());
ok('store 把 config 透传给 authApi.login',
  /authApi\.login\(credentials,\s*config\)/.test(auth));
ok('401 拦截器尊重 silent',
  /const quiet = error\.config\?\.silent === true/.test(api));
ok('验证码错误时清空输入框（maxlength=6 留着旧码会让重输被截断）',
  /wrongCode[\s\S]{0,120}form\.value\.totp_code\s*=\s*''/.test(login),
  '不清空的话用户第二次输入只有部分生效，看起来像「输入没反应」');
ok('页面副标题随状态切换（用户一眼知道现在要填什么）',
  /needTotp\s*\?\s*'密码已通过/.test(login));

console.log('\n【服务端：缺码不是攻击，且给出可识别标记】');
ok('缺验证码返回 totp_required 标记',
  /totp_required:\s*true/.test(serverAuth));
ok('缺验证码返回稳定的 TOTP_REQUIRED 错误码',
  /error_code:\s*'TOTP_REQUIRED'/.test(serverAuth));
ok('验证码错误返回稳定的 TOTP_INVALID 错误码',
  /error_code:\s*'TOTP_INVALID'/.test(serverAuth));
ok('服务端 fail() 支持显式 error_code（不依赖塞进 data）',
  /function fail\(res, message[^)]*errorCode/.test(readFileSync(join(here, '..', '..', 'server/src/utils/response.js'), 'utf8')));
ok('缺验证码分支在 report() 之前 return',
  (() => {
    const i = serverAuth.indexOf('if (!code) {');
    if (i < 0) return false;
    const mark = serverAuth.indexOf('totp_required: true', i);
    if (mark < 0 || mark - i > 400) return false;
    return !serverAuth.slice(i, mark).includes('report(ip');
  })(),
  '密码正确但没带码是正常流程第一步，不能记风控分');

ok('验证码错误仍记风控分（真正的绕过尝试）',
  /两步验证码错误[\s\S]{0,200}report|report\(ip, 'auth', 'POST \/auth\/login \(2FA\)'\)/.test(serverAuth));

console.log('\n【判据：结构化优先，限流/风控文案不误开 TOTP】');
{
  const required = parseTotpChallenge({ code: 1, message: '请输入两步验证码', error_code: 'TOTP_REQUIRED', data: { totp_required: true } });
  ok('TOTP_REQUIRED → 展开验证码框', required.required === true && required.wrongCode === false);
  ok('TOTP_REQUIRED 被标为结构化协议', required.structured === true);

  const invalid = parseTotpChallenge({ code: 1, message: '两步验证码错误', error_code: 'TOTP_INVALID', data: { totp_required: true, totp_error: 'INVALID' } });
  ok('TOTP_INVALID → 展开且清空旧码', invalid.required === true && invalid.wrongCode === true);

  const legacyData = parseTotpChallenge({ code: 1, message: '请输入两步验证码', data: { totp_required: true } });
  ok('旧服务端只带 data.totp_required 也兼容', legacyData.required === true);

  const limited = parseTotpChallenge({ code: 1, message: '登录失败过多，请 600 秒后再试（验证码步骤已锁定）', data: null });
  ok('限流文案（含「验证码」）不展开 TOTP', limited.required === false);

  const blocked = parseTotpChallenge({ code: 1, message: '访问被拒绝：该 IP 因异常行为被临时封禁，验证码无法继续', data: null });
  ok('风控封禁文案（含「验证码」）不展开 TOTP', blocked.required === false);

  const badPassword = parseTotpChallenge({ code: 1, message: '用户名或密码错误', data: null });
  ok('密码错误不展开 TOTP', badPassword.required === false);

  const axiosText = parseTotpChallenge({ code: 1, message: 'Request failed with status code 401', data: null });
  ok('axios 通用文案不展开 TOTP', axiosText.required === false);

  const legacyText = parseTotpChallenge({ code: 1, message: '请输入两步验证码', data: null });
  ok('旧版明确 2FA 文案仍兼容', legacyText.required === true);

  const generic = parseTotpChallenge({ code: 1, message: '请输入验证码', data: null });
  ok('只写「验证码」不足以判定 2FA', generic.required === false);

  const malformed = parseTotpChallenge(null);
  ok('空响应不抛异常、不展开', malformed.required === false && malformed.message === '');
}

console.log(`\n结果：${pass} 通过 / ${failures.length} 失败`);
if (failures.length) {
  console.log('\n失败明细：');
  for (const f of failures) console.log(`  ✗ ${f}`);
  process.exit(1);
}
