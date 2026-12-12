require('dotenv').config();
const path = require('path');
const crypto = require('crypto');

const isProd = process.env.NODE_ENV === 'production';

function resolveListenHost() {
  const host = String(process.env.LISTEN_HOST || '127.0.0.1').trim();
  if (!host || host.length > 253 || /[\s/?#]/.test(host)) {
    throw new Error('LISTEN_HOST 格式不合法');
  }
  return host;
}

function resolveTrustProxy() {
  const raw = String(process.env.TRUST_PROXY ?? 'loopback').trim();
  if (!raw || /^(?:0|false|off|none)$/i.test(raw)) return false;

  // 数字跳数/true 会随网络路径变化而信任到客户端可控的 X-Forwarded-For。
  // 只接受明确的代理地址、CIDR 或 proxy-addr 的命名网段（如 loopback）。
  if (/^(?:true|[1-9]\d*)$/i.test(raw)) {
    throw new Error('TRUST_PROXY 禁止使用 true/代理跳数；请填写 loopback 或明确的代理 IP/CIDR');
  }
  const proxies = raw.split(',').map((s) => s.trim()).filter(Boolean);
  if (!proxies.length || proxies.some((s) => s.length > 128 || /[\s/?#]/.test(s))) {
    throw new Error('TRUST_PROXY 格式不合法');
  }
  return proxies.length === 1 ? proxies[0] : proxies;
}

const DB_PASSWORD = process.env.DB_PASSWORD || '';
if (!DB_PASSWORD) {
  throw new Error('必须配置 DB_PASSWORD（请使用强随机密码）');
}
if (['xalor2026', 'CHANGE_ME_STRONG_PASSWORD', '__REPLACE_WITH_A_STRONG_RANDOM_PASSWORD__'].includes(DB_PASSWORD)) {
  throw new Error('禁止使用占位/默认 DB_PASSWORD');
}
if (DB_PASSWORD.length < 16) {
  throw new Error('DB_PASSWORD 长度必须不少于 16 字符');
}

// 生产环境必须显式提供密钥；开发环境可自动生成（重启失效，不影响体验）
// 记忆化：同一进程内多次调用必须返回同一值 —— jwt.secret 与 adminPath 派生
// 都依赖它，若各自随机生成会得到两个不同密钥（进程内虽一致，属潜在隐患）
let secretCache = null;
function resolveSecret() {
  if (secretCache) return secretCache;
  if (isProd && (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32)) {
    throw new Error('生产环境必须配置 JWT_SECRET（至少 32 字符强随机串）');
  }
  if (process.env.JWT_SECRET && process.env.JWT_SECRET.length >= 32) {
    secretCache = process.env.JWT_SECRET;
    return secretCache;
  }
  secretCache = crypto.randomBytes(48).toString('hex');
  return secretCache;
}

module.exports = {
  isProd,
  port: Number(process.env.PORT || 3000),
  // 默认只监听本机回环接口，避免绕过 Nginx/TLS 直连 API。
  // 容器部署可显式设置 0.0.0.0，但必须同时在网络层限制仅反代可访问该端口。
  listenHost: resolveListenHost(),
  // 默认仅信任同机反代。禁止按“跳数”信任，防止不同路径下信任到客户端可控 XFF。
  trustProxy: resolveTrustProxy(),
  // 动态 API 前缀：不暴露真实接口路径（生产建议通过环境变量改为随机字符串）
  apiPrefix: (process.env.API_PREFIX || '/api').replace(/\/+$/, ''),
  db: {
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'xalor',
    password: DB_PASSWORD,
    database: process.env.DB_NAME || 'xalor_blog',
  },
  jwt: {
    secret: resolveSecret(),
    expiresIn: process.env.JWT_EXPIRES_IN || '2h',
  },
  uploadDir: path.join(__dirname, '..', 'uploads'),
  /**
   * 仪表盘「今日待办」的运维探测目标（D1）。只读：
   *   - backupDir：backup.sh 的输出目录（默认 /var/backups/xalor）
   *   - certFile ：源站证书的**公钥** PEM（默认 certbot 的 live 路径）
   * 读不到时仪表盘显示「未知」，不会伪造绿灯。开发机没有这两个路径属正常。
   */
  ops: {
    backupDir: String(process.env.OPS_BACKUP_DIR || '/var/backups/xalor').trim(),
    certFile: String(process.env.OPS_CERT_FILE || '/etc/letsencrypt/live/xalor.cn/fullchain.pem').trim(),
  },
  // 允许的 Host（防 Host 头注入/缓存投毒）
  allowedHosts: (process.env.ALLOWED_HOSTS || 'localhost,127.0.0.1,::1')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  // 个人主页域名（如 xalor.cn）：SEO 路由据此派发主页版 robots/sitemap/rss，
  // 与博客域（site_url / blog.xalor.cn）区分。留空表示不启用派发（一律按博客版返回）。
  homeSiteHost: String(process.env.HOME_SITE_HOST || '')
    .trim()
    .replace(/^\[|\]$/g, '')
    .toLowerCase(),
  // CORS 允许的来源：默认本地开发端口；生产部署可用 CORS_ORIGINS 显式指定
  // （逗号分隔；与 ALLOWED_HOSTS 独立，两者各司其职：Host 校验防投毒，CORS 放行浏览器跨域）
  corsOrigins: (process.env.CORS_ORIGINS || 'http://localhost:5173,http://127.0.0.1:5173,http://[::1]:5173,http://localhost:4173,http://127.0.0.1:4173,http://[::1]:4173')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  // 管理后台秘钥路径：默认由 JWT_SECRET 派生（每个实例不同），也可用 ADMIN_PATH 环境变量显式指定
  // 前端通过 /api/anti/admin-path 获取
  adminPath: (function () {
    const derived = crypto.createHmac('sha256', resolveSecret()).update('admin-secret-path').digest('hex').slice(0, 12);
    const custom = String(process.env.ADMIN_PATH || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 16);
    return custom || derived;
  })(),
  // 安全中心参数
  security: {
    // 通行证票据有效期（毫秒）。
    // 60 分钟而不是 10 分钟：票据到期必须重算 PoW，而续期上限只有 10 次 ——
    // 10 分钟 TTL 意味着每 10 分钟就重新付出一次算力，正常读者一天要算上百次。
    ticketTtl: 60 * 60 * 1000,
    // 票据滑动续期窗口（到期前 5 分钟续期，避免临界点请求失败）
    renewWindow: 55 * 60 * 1000,
    // PoW 难度（前导零 bit 数）。14 ≈ 1.6 万次，实测中位 25ms；
    // 20 ≈ 100 万次（中位 0.4–3s），首访与每次换票都要等这么久。
    // 反爬的主力是票据 + 每请求签名 + WAF + 限流 + 信誉分，PoW 只负责抬高脚本成本。
    powDifficulty: Math.min(24, Math.max(12, Number(process.env.POW_DIFFICULTY || (isProd ? 14 : 12)) || 12)),
    powDifficultyMax: Math.min(28, Math.max(16, Number(process.env.POW_DIFFICULTY_MAX || 18) || 18)),
    // 挑战有效期（毫秒）
    puzzleTtl: 60 * 1000,
    // 签名时间戳窗口（毫秒）
    sigWindow: 5 * 60 * 1000,
    // 内容加密盐：生产必须自定义。默认值会出现在前端包与仓库里，不能当密钥。
    encSalt: (function resolveEncSalt() {
      const salt = String(process.env.ENC_SALT || '').trim();
      if (isProd) {
        if (!salt || salt.length < 16 || salt === 'xalor-content-v1') {
          throw new Error('生产环境必须配置 ENC_SALT（至少 16 字符，且不能使用默认值 xalor-content-v1）');
        }
      }
      return salt || 'xalor-content-v1';
    })(),
  },
  // AI 模型与评论审核（可选）：本地规则引擎默认开启；
  // 配置 AI_API_KEY / AI_BASE_URL / AI_MODEL 后启用 LLM（兼容 OpenAI Chat Completions）
  ai: {
    enabled: process.env.AI_MODERATION !== 'false',
    apiKey: process.env.AI_API_KEY || '',
    baseUrl: process.env.AI_BASE_URL || 'https://api.openai.com/v1',
    model: process.env.AI_MODEL || 'gpt-5-mini',
    reasoningEffort: String(process.env.AI_REASONING_EFFORT || '').trim().toLowerCase(),
    maxTokens: process.env.AI_MAX_TOKENS || '',
    temperature: process.env.AI_TEMPERATURE || '',
    // 本地规则评分阈值：≥ rejectScore 直接拒绝；≥ pendingScore 强制待审
    rejectScore: Number(process.env.AI_REJECT_SCORE || 60),
    pendingScore: Number(process.env.AI_PENDING_SCORE || 30),
  },
  // 网页搜索（可选，支持 tavily / brave / exa / searxng）：后台留空时回落此值
  websearch: {
    provider: String(process.env.WEBSEARCH_PROVIDER || 'tavily').trim().toLowerCase(),
    apiKey: process.env.WEBSEARCH_API_KEY || '',
    baseUrl: String(process.env.WEBSEARCH_BASE_URL || '').trim(),
  },
  // 图片搜索（可选，支持 auto / openverse / pexels / unsplash / wikimedia）：
  // 默认 auto 走免 Key 的 Openverse → Wikimedia；Pexels/Unsplash 缺 Key 时自动降级
  imagesearch: {
    provider: String(process.env.IMAGESEARCH_PROVIDER || 'auto').trim().toLowerCase(),
    apiKey: process.env.IMAGESEARCH_API_KEY || '',
  },
};
