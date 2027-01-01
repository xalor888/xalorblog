# Xalorblog 架构索引（v2.0 全栈重构版）

> 基线备份标签：`backup/pre-rewrite-794b436` · 当前分支：`feat/fullstack-rewrite`

## 1. 工作区结构

| 目录 | 技术栈 | 说明 |
| --- | --- | --- |
| `shared/` (`@xalor/shared`) | TypeScript + Zod + Vitest | 前后端共享枚举、字数/阅读时长统计（含 `\uf900-\ufaff`）、安全 URL/上传路径白名单、日期格式化与请求 schema |
| `server/` | Fastify 5 + TypeScript + Drizzle ORM + MySQL2 + Pino | 全新模块化 API 服务，无损映射历史 21 张 MySQL 表并新增第 22 张 `projects` 表 |
| `web/` | Vue 3.5 + TypeScript + Tailwind v4 + Reka-UI + CodeMirror + ECharts + Lenis + WebGL | 双入口 SPA（`home.html` 个人主页 + `index.html` 博客与后台），零 Element Plus、零外部 CDN 字体 |
| `deploy/` | Bash + systemd + Nginx | 已更新 `deploy/deploy.sh` 与 `deploy/xalor-blog.service` 指向 `dist/server.js`、`dist/db/migrate.js` 并同步 `shared/` |

## 2. 数据库表（22 张）

- 历史兼容（21 张）：`categories`, `tags`, `articles`, `article_tags`, `comments`, `links`, `settings`, `users`, `sessions`, `audit_logs`, `visits`, `messages`, `gate_tickets`, `ip_bans`, `visit_uv`, `security_config`, `notes`, `ai_sessions`, `ai_messages`, `ai_usage`, `article_drafts`
- 新增（1 张）：`projects`（驱动个人主页黑曜石反转带的代表项目联动舞台）

## 3. 后端核心安全链与模块

- `server/src/app.ts`：方法白名单 → Host 校验 → IP 封禁 → 异常评分制 WAF → API `no-store` → Fetch Metadata 跨站防护 → 搜索引擎 FCrDNS 校验 → PoW 票据 + `X-Sig` HMAC-SHA256(`${METHOD}|${fullApiPath}|${ts}|${nonce}`) + 一次性 nonce
- `server/src/routes/admin/*`：将旧版 3,070 行 `admin.js` 拆分为 `articles`、`notes`、`projects`、`taxonomy`、`community`、`system` 6 个子插件
- `server/src/services/wafEngine.ts` + `wafRules.ts`：覆盖 `attack.json` 与 `benign.json` 全部回归用例（含 `MSC-CRLF` 检测、`header` 面豁免 `SSRF`、`SQL-01` 高危直拦、去除 `1.25x` 误杀放大系数）

## 4. 前端核心视觉与动效模块

- **色彩与字体**：`web/src/styles/tokens.css` 宣纸浅色 `#f3f1ec` / 深墨 `#171614` / 黑曜石 `#11100e` / 朱砂印 `#b83b2a`；自托管 `Baskervville`、`JetBrains Mono`、`朱雀仿宋` 与 `Noto Serif SC`（SIL OFL 1.1），零 CDN
- **WebGL 与动效**（全部动态 `import()` 按需加载，遵循 `prefers-reduced-motion` 与离屏暂停）：
  - `introSmoke.ts`：开场 8 采样 FBM 烟墨羽流着色器（二次访问 1.5×、手势 3.2×、`?intro=0` 跳过）
  - `oilPainter.ts`：多尺度旋转短笔触油画渐进合成 + rack-focus 对焦
  - `portalHandoff.ts`：`dsbot.app` 启发轨道环 `4.8 ** p` 扩散 + 圆形 clip-path 展开 + 抛物线徽标落位
  - `archTransition.ts`：81 点半圆弧地平线过渡
  - `polarityBand.ts`：`smoothstep` 极性反转与导航栏自适应反色
  - `meniscusDock.ts`：SDF `unionSmooth` 液态弯月面底部胶囊底座
  - `pixelField.ts`：原生轻量 WebGL Bayer 点阵涟漪场（premultiplied alpha + 文字区柔暗遮罩）
  - `signatureData.ts`：原创 `Xalor` 手写签名 SVG 路径（可独立替换）
- **组件库**：基于 `reka-ui`（Dialog / Drawer / Lightbox / Search / ShortcutHelp / AskAi）、`@codemirror/*` Markdown 编辑器、`echarts` 趋势图、`qrcode` 3D 翻转名片、`vue-sonner` 提示条

## 5. 常用命令

```bash
# Shared
cd shared && npm run build && npm test

# Server
cd server && npm run typecheck && npm run build && npm test

# Web
cd web && npm run typecheck && npm run build:fast
```

## 6. 许可署名

个人主页与博客页脚均已保留 `chimneys.ai`（`https://github.com/ccch1mneyyy/chimneys-ai-site`，CC BY-NC-SA 4.0）的可见署名；全部照片、签名、文案、剪纸纹样与项目数据均为原创或自有资产。
