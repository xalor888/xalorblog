/**
 * 登录两步验证（TOTP）的状态判据。
 *
 * 为什么单独抽出来：Login.vue 原来用 `/两步验证|验证码/` 匹配服务端**文案**。
 * 这是一个正向匹配：登录限流（「请 N 秒后再试」）或风控提示里只要出现
 * 「验证码」三个字，前端就会误以为密码已经通过、展开 TOTP 输入框。
 * 用户照着提示去填动态码，最终仍然登录失败；而且服务端改一个字就会失效。
 *
 * 结构化协议优先：服务端带 `error_code` 与 `data.totp_required`。
 * 旧服务端只返回中文文案时，只有**明确的 2FA 文案**才兼容展开，
 * 限流/风控文案不认。这个纯函数不依赖 Vue，可在离线脚本里直接验证。
 */

/** 明确的旧版 2FA 文案（用于「前端先上线、后端还是旧版」的部署顺序） */
const LEGACY_TOTP_PATTERNS = [
  /请输入两步验证码/,
  /两步验证码错误/,
  /两步验证码不正确/,
  /两步验证码已失效/,
  /两步验证码格式/,
];

/** 这些文案即使包含「验证码」也绝不能展开 2FA（风控/限流/凭据错误） */
const NON_TOTP_PATTERNS = [
  /登录失败过多/,
  /秒后再试/,
  /访问被拒绝/,
  /账号已锁定/,
  /用户名或密码错误/,
  /请求过于频繁/,
];

/**
 * 解析登录失败响应，判断是否应进入 TOTP 第二步。
 *
 * @param {object} body  服务端响应体 `{ code, message, error_code, data }`
 * @returns {{ required: boolean, wrongCode: boolean, message: string, structured: boolean }}
 */
export function parseTotpChallenge(body) {
  const data = (body && typeof body === 'object' && body.data) || {};
  const message = String((body && body.message) || '');
  const errorCode = String((body && body.error_code) || '');
  const structured = errorCode === 'TOTP_REQUIRED'
    || errorCode === 'TOTP_INVALID'
    || data.totp_required === true;

  if (structured) {
    return {
      required: true,
      wrongCode: errorCode === 'TOTP_INVALID' || data.totp_error === 'INVALID' || data.totp_wrong === true,
      message,
      structured: true,
    };
  }

  // 没有结构化标记：只兼容明确指向 2FA 的旧文案；限流/风控/凭据错误不得展开
  if (NON_TOTP_PATTERNS.some((re) => re.test(message))) {
    return { required: false, wrongCode: false, message, structured: false };
  }
  const legacy = LEGACY_TOTP_PATTERNS.some((re) => re.test(message));
  return { required: legacy, wrongCode: false, message, structured: false };
}
