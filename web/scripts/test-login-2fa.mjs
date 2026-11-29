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
ok('登录页读取 response.data 的 totp_required',
  /totp_required\s*===\s*true/.test(login), '缺 totp_required 判据');
ok('登录页不再只靠 e.message 匹配中文',
  !/if\s*\(\s*\/两步验证\|验证码\/\.test\(e\.message/.test(login));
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

console.log(`\n结果：${pass} 通过 / ${failures.length} 失败`);
if (failures.length) {
  console.log('\n失败明细：');
  for (const f of failures) console.log(`  ✗ ${f}`);
  process.exit(1);
}
