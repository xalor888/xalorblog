# RALPH BRIEF — Xalorblog「完美无瑕」迭代

> 每个 Ralph 轮次都是**全新的 agent，没有上一轮对话**。本文件 + `docs/RALPH-LOG.md` + git 历史就是你的全部记忆。
> 开始任何工作前：先读完本文件与日志末尾 3 条，再 `git status` / `git log -5`。

## 0. 使命（不可更改）
把 Xalorblog（个人主页 xalor.cn + 博客 blog.xalor.cn + 后台）迭代到生产级完成度，四个支柱：
1. **性能**：首屏、交互、API、缓存、构建体积全部有预算并达标；
2. **UI**：双站视觉/交互统一、响应式、暗色、可访问性、状态完备；
3. **AI Agent**：站内 AI 从「问答机器人」升级为现代 Agent（多工具、计划/步骤、引用、记忆、可观测），后台写作 Agent 可用；
4. **后台体验**：信息架构与交互重做，核心任务 ≤3 次点击，移动端可用。

## 1. 红线（违反即失败）
- 不削弱现有安全边界：PoW 闸门、X-Pass/X-Sig/nonce、AES-GCM 正文加密、WAF/信誉、限流、`netGuard` SSRF 防护、CORS/Host 校验、CSP。
- 不把密钥/密码写进仓库、日志、前端包；不打印服务器 `.env`。
- 不删除或跳过任何构建门禁；新增能力必须**先有测试/门禁**再实现。
- 不引入重量级依赖；任何新依赖需说明体积/收益并过性能预算。
- 不在生产库跑 `test:all` 或破坏性 SQL；集成测试只用 `xalor_blog_scratch`。
- 不改动生产 `.env`、不重启 MySQL、不动 ESA/Cloudflare 配置（除非任务明确要求且已验证）。

## 2. 代码地图与命令
- 前端：`web/`（Vue 3 + Vite + Pinia，双入口 `index.html`=博客、`home.html`=主页；`src/views` 前台，`src/views/admin` 后台）。
- 后端：`server/`（Express + Knex + MySQL；`src/routes`、`src/middleware`、`src/utils`）。
- 模块地图/门禁清单：`docs/CODE_MAP.md`。
- 构建（含 49 道门禁）：`cd web && npm run build`
- 服务端离线测试：`cd server && npm test`（88 个套件，约 70s，零 DB）
- 集成测试（需一次性库）：`cd server && DB_NAME=xalor_blog_scratch npm run test:all`
- 端到端冒烟：`cd server && npm run e2e`（自起服务，只读）
- 生产验收：`curl -s https://blog.xalor.cn/api/health/ready`

## 3. 生产环境（只读事实）
- 服务器：腾讯云轻量云 `lhins-g47t7kvr`（硅谷二区），Ubuntu 26.04，2C2G/40G；SSH 别名 `ssh xalor-sv`（已配置公钥，无需密码）。
- 运行：`/opt/xalorblog`，systemd `xalor-blog`，Nginx + MySQL 8.4 + Node 22；Nginx 站点 `/etc/nginx/sites-available/xalor.conf`。
- 边缘：阿里云 ESA（CNAME 接入，站点 ID 182890171101388）；ESA 给回源注入 `X-Origin-Verify`，源站直连 443 会 444；真实 IP 取自 `ali-real-client-ip`。
- 凭据：`sudo cat /root/xalor-credentials.txt`（root 0600，禁止抄进仓库）。
- 备份：`/opt/xalorblog/deploy/backup.sh /var/backups/xalor`（每日 02:00）。

## 4. 基线（2026-11-23 实测，改造前必须记录 before/after）
- `web/dist` 3.6MB；JS 原始合计 1.4MB，CSS 原始合计 528KB。
- 最大 JS：`markdown` 250KB raw / 81KB gz；`vendor` 109KB / 41KB gz；`el-date-picker` 89KB / 25KB gz；`el-table` 84KB / 28KB gz；`markdown2` 85KB / 28KB gz。
- 最大 CSS：markdown 49KB raw / 11KB gz；ArticleDetail 34KB / 6.4KB gz。
- 源站 API `/api/anti/puzzle` 本地 2ms；上海→ESA 边缘 TTFB 0.45–1.35s（网络主导，非应用瓶颈）。
- 测试（基线时）：`npm test` PASS（含 1326 条 WAF 变体）；构建 39 步全过。当前为 88 个离线套件 / 49 道门禁。
- 现有 AI：公开问答仅 `search_site_articles` / `search_web` 两个工具、最多 2 轮；后台 AI 面板是聊天 + 图片/文章工具，无持久记忆、无使用观测。

## 5. 验收清单（全部满足才算 COMPLETE）
### P 性能
- [x] P1 新增 `web/scripts/check-perf-budget.mjs` 并接入 build：按入口统计初始 JS+CSS gzip 体积；博客 ≤200KB、主页 ≤160KB、后台 ≤140KB；单初始 chunk ≤120KB gz。
- [x] P2 路由级懒加载；首屏不加载编辑器/表格/日期选择器等后台重组件。
- [x] P3 图片预算：首屏图 ≤150KB，静态图 >200KB 必须 WebP/AVIF；全部 `width/height` 或 `aspect-ratio`；首屏外 `loading=lazy`。
- [x] P4 热读接口 p95 ≤120ms（脚本对生产只读接口采样 30 次）；`EXPLAIN` 无 filesort/全表扫描。
- [x] P5 缓存：`/assets/*` immutable 1y、HTML no-store、`/api/*` no-store；ESA 重复请求资源 HIT ≥90%。
- [x] P6 冷启动：服务 ready <2s；常驻内存 <300MB；无慢查询告警。

### U UI
- [x] U1 设计令牌单一来源：颜色/间距/字号/圆角/阴影/动效；`scripts/check-tokens.mjs` 禁止令牌文件外出现裸 hex。
- [x] U2 响应式 390/768/1024/1440 无横向滚动；触控目标 ≥44px；双站导航一致。
- [x] U3 可访问性门禁扩展：焦点可见、对比度 AA、标题层级、`prefers-reduced-motion`、图标按钮 aria-label；另加导航 `aria-current`、键盘可达、地标名称与跳过导航门禁（`test-a11y-interactive` 59 条）。
- [x] U4 每个数据视图具备 loading 骨架 / 空态 / 错误态 / 重试；首屏图片与卡片预留尺寸（CLS 目标 <0.1）。`test-data-states` 141 条覆盖 10 个公开视图 + 9 个后台列表 + 2 个面板；生产 5 页 CLS 0。
- [x] U5 动效统一 150–300ms、有 reduced-motion 分支；暗色/亮色 token 对齐。`test-motion` 45 条锁定时长令牌、EP 按钮覆盖、视图过渡降级与暗色映射；5 页运行时 0 个交互过渡越界。
- [x] U6 关键页面截图基线（博客首页、文章页、主页、后台仪表盘、编辑器、AI 面板）存 `docs/ralph-shots/`，改造前后各一组（`r9-before` / `r9-after`，另附亮色两张）。

### A AI Agent
- [x] A1 公开阅读助手：流式 + 引用（文章 slug/片段）+ 追问建议 + 取消/重试；工具步骤时间线可见。`test-agent-stream` 43 条锁协议；本地真实链路（假网关+种子库）验证时间线/引用/停止/重试。
- [x] A2 公开工具 ≥4 个（`get_article`、`search_site_articles`、`search_web`、`get_site_stats`），只读、服务端执行、参数校验、超时与轮数上限；加入 prompt-injection 回归夹具。`aiAgent.test.js` 64 条覆盖四工具/畸形参数/超时/轮数与调用上限/取消/注入语料。
- [x] A3 后台写作 Agent：≥12 个工具（读文章/草稿、改选段、生成大纲、标题/摘要/SEO、找图、站内检索、统计等）；写操作只落到草稿并有 diff 预览/撤销，发布必须人工确认。
- [x] A4 记忆与上下文：后台会话持久化（DB 表 + API，可继续/重命名/删除）；长对话压缩；访客会话短生命周期。
- [x] A5 可观测：后台 AI 用量页（调用数、token、错误率、p50/p95、按工具统计、成本估算）；日志不含密钥/正文。
- [x] A6 兼容与降级：OpenAI-compatible 流式 tool-calls；超时/中断/重试；未配置时优雅降级；配置测试按钮。
- [x] A7 测试：工具循环、SSRF、限流、abort、畸形 tool args、注入语料全部覆盖。`aiSecurity.test.js` 82 条分六组（循环上限 / SSRF 两跳 / 限流与并发 / abort / 畸形 args / 注入语料），带坏样本自检。

### D 后台体验
- [x] D1 新信息架构：仪表盘=今日待办（待审/异常/备份/证书），全局命令面板 ⌘K + 快速新建。`test-admin-click-depth` 锁入口，`CommandPalette` 懒挂载。
- [x] D2 核心任务 ≤3 次点击：发文章、审评论、改设置、传图片。`test-admin-click-depth` 36 条：四任务各 2 步，含 budget/锚点/自检。
- [x] D3 批量操作 + 撤销、键盘快捷键、列表内联编辑、筛选条件持久化。`test-list-prefs` 39 条；文章/评论/友链/留言/手记五个列表接入筛选记忆，批量改状态可撤销（按原状态分组回写）。
- [x] D4 编辑器：本地+服务端草稿自动保存、预览一致、粘贴/拖拽上传、未保存拦截、专注模式。`editorDraft.test.js` 31 条 + `article_drafts` 表 + rev 乐观并发。
- [x] D5 后台 390px 可用（侧栏抽屉、表格转卡片、表单单列）。`test-admin-mobile` 58 条，覆盖 8 个列表页 + 勾选态按 id 比对。
- [x] D6 后台首屏 payload ≤140KB gz；骨架先行，无白屏等待。实测 admin 首屏 134.3KB；Markdown 样式改为按需注入（`test-markdown-css` 17 条）。

## 6. 每轮协议
1. 读 brief + 日志末尾；`git status` 确认干净；拉取最新主线。
2. 选**一个支柱里的 1–2 个未勾选项**（优先：可测量、影响最大、能当轮验证）。
3. 先写门禁/测试，再改实现；小步提交，message 用 `area: 具体变化`。
4. 必跑：`cd web && npm run build`；`cd server && npm test`；涉及接口再加 `DB_NAME=xalor_blog_scratch npm run test:all` 或 `npm run e2e`。
5. 更新 `docs/RALPH-LOG.md`：轮次、改动、before/after 指标、测试证据、部署状态、下一轮建议。
6. 只有全部门禁通过才部署（见 §7）；部署后必须线上验收；失败立即回滚并在日志记录。
7. 结束输出结构化报告：`changed / evidence / metrics / next / deploy`。

## 7. 部署与回滚（仅在全部门禁通过后）
```bash
# 1) 备份当前版本与数据库
ssh xalor-sv 'sudo /opt/xalorblog/deploy/backup.sh /var/backups/xalor && sudo mkdir -p /var/backups/xalor/releases && sudo tar -C /opt/xalorblog -czf /var/backups/xalor/releases/pre-$(date +%Y%m%d_%H%M%S).tgz web/dist server/src deploy'
# 2) 上传（保留服务器 .env / node_modules / uploads）
rsync -az --delete --rsync-path="sudo rsync" web/dist/ xalor-sv:/opt/xalorblog/web/dist/
rsync -az --delete --rsync-path="sudo rsync" --exclude node_modules --exclude .env --exclude uploads server/ xalor-sv:/opt/xalorblog/server/
rsync -az --rsync-path="sudo rsync" deploy/ xalor-sv:/opt/xalorblog/deploy/
# 3) 迁移（server.js 不跑 migrate；跳过这步，老库的 schema 改动不会生效）
ssh xalor-sv 'sudo -u www-data env NODE_ENV=production TZ=Asia/Shanghai bash -c "cd /opt/xalorblog/server && set -a && . ./.env && set +a && node src/migrate.js"'
# 4) 权限 + 重启 + 验收
ssh xalor-sv 'sudo chown -R root:www-data /opt/xalorblog && sudo chmod -R u=rwX,g=rX,o= /opt/xalorblog && sudo chown -R www-data:www-data /opt/xalorblog/server/uploads && sudo systemctl restart xalor-blog && sleep 3 && systemctl is-active xalor-blog'
curl -sS https://blog.xalor.cn/api/health/ready
```
- 回滚：解包 `releases/pre-*.tgz` 覆盖 `/opt/xalorblog`，`systemctl restart xalor-blog`；数据库用 `backup.sh` 产物恢复。
- 部署后必须用浏览器（ego-browser）实际打开两站与后台，确认无白屏/报错；不能只看 curl。
- `migrate` 必须在**重启前**跑：它是幂等的（重复执行不产生 DDL），但服务进程启动时不会调用它。

## 8. 已知坑
- 直连 `43.172.116.113:443` 会被 444（源站校验），验证线上必须走域名/ESA。
- ESA 会缓存 `/assets`；改版后资源名带哈希即可，不要覆盖同名文件。
- ESA 边缘证书是自定义上传（2027-02-20 到期），与源站 certbot 分离；不要动它。
- 2G 内存：别在服务器跑 dev server/构建；构建在本地。
- 构建门禁会校验 `docs/CODE_MAP.md` 与 `package.json` build 链**完全一致**；新增门禁必须同步两处与文档。
- 前端组件 setup 抛错会静默白屏：改完必须浏览器实测。

## 9. COMPLETE 定义
§5 全部勾选 + 最新一轮全门禁通过 + 已部署并线上验证 + `docs/RALPH-LOG.md` 写入 `STATUS: COMPLETE` 与证据表。
若某验收项因客观条件无法达成（如无模型 API Key），必须在日志与报告中明确列出，并保持该项未勾选；不得谎报完成。
