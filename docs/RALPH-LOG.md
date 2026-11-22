# RALPH LOG

> 每轮追加，不改旧轮。格式：轮次 / 支柱 / 改动 / 指标 before→after / 证据 / 部署 / 下一轮。

## Round 0 — 基线（2026-11-23）
- 生产：https://xalor.cn、https://blog.xalor.cn、https://blog.xalor.cn/#/c9e2d4409070 均可用；ESA + 源站校验 + 真实 IP 已上线。
- 构建 39 步通过；`server/npm test` PASS；dist 3.6MB，JS raw 1.4MB，CSS raw 528KB。
- 现有 AI：公开 2 工具/2 轮；后台聊天面板；无记忆/无观测。
- 待办：按 §5 P/U/A/D 清单逐项推进。

## Round 1 — P1/P2 首屏体积契约与渲染栈隔离（2026-11-23）
- 支柱：P 性能。
- 改动：
  1. 新增 `web/scripts/check-perf-budget.mjs`：读 `dist/.vite/manifest.json`，按入口递归静态 import 闭包（动态路由不算首屏），逐文件 gzip 统计 JS+CSS；博客 ≤200KB / 主页 ≤160KB / 后台 ≤140KB，单初始 chunk ≤120KB。门禁排在 `vite build` 之后（没有真实产物就拒绝运行），`test:scripts` 只跑构建前 38 道；元门禁 `test-gate-integrity` 分开校验「构建前/构建后」两段，文档清单与数量同步到 39。
  2. 门禁不只量体积：断言前台首屏闭包不含 `src/views/admin/**`、`el-table`、`el-date-picker`、`el-upload`，并扫描初始 JS 不含 `DOMPurify` 标记；路由表 38 个 component 必须全部是 `() => import()`。
  3. 把代码块复制交互从 `utils/markdown.js` 拆到 `utils/markdownInteractions.js`，`App.vue` 只引轻量模块；`AiPanel` 改 `defineAsyncComponent`。
  4. 删除 `manualChunks.markdown` 手工分组：它把 CJS 互操作 helper 与渲染栈绑在一起，导致两个入口静态预载整块渲染栈（实测每站首屏多 27.8KB gz）。改由 Rollup 按真实动态 import 切分。
  5. 同步重定向 `test-focus-visible` / `test-reading-prefs` 中复制交互断言到新模块（渲染产物仍在 markdown.js）。
- 指标（同一套 P1 门禁，gzip）：
  | 入口 | 修复前 | 修复后 | 预算 |
  |---|---:|---:|---:|
  | 博客首屏 | 192.5KB | **164.7KB** | 200KB |
  | 主页首屏 | 156.9KB | **129.1KB** | 160KB |
  | 后台首屏 | 162.9KB（超预算） | **135.1KB** | 140KB |
  | 最大初始 chunk | 51.5KB | **51.4KB** | 120KB |
  - 原始体积：JS 合计 1.4MB → **1.307MB**；CSS 合计 528KB → **419KB**（基线口径见 brief §4）。
- 证据：
  - `cd web && npm run build` → exit 0；39 道门禁全过，`check-perf-budget` 41/0（含 9 条自检：闭包传递依赖、动态 import 不计入、超预算判红、断链识别、渲染栈标记）。
  - `cd server && npm test` → exit 0（79 个离线套件 + `waf-fuzz --assert`：1326 变体 / 良性语料 0 拦截）。
- 部署：已按 §7 执行。备份 `releases/pre-20261123_065434.tgz`（web/dist + server/src + deploy），rsync `web/dist` 后 `xalor-blog` 重启为 active。
- 线上验收：`/api/health/ready` 返回 `{status:ok,db:up}`；两站 HTML 引用的入口哈希与本地产物一致；`/assets/*` 返回 `cache-control: public, max-age=31536000, immutable`，HTML 与 `/api/*` 为 `no-store`。浏览器实测 `blog.xalor.cn` 与 `xalor.cn` 均正常渲染、无白屏；首屏资源列表不含渲染栈 `markdown-D-bJmF3P.js`，只在进入正文路由时才加载。
- 线上数据状态：生产库当前 `articles=0 / notes=0 / comments=0`（本次部署前即如此，非本轮改动导致），因此文章详情、编辑器、AI 面板无法用真实内容做浏览器验收；两站空态显示正常。该项不阻塞 P1/P2。
- 下一轮建议：P3 图片预算（首屏图 ≤150KB、静态大图 WebP/AVIF、全量尺寸占位与 lazy），或 P4 热读接口 p95/EXPLAIN。P1/P2 已在 §5 勾选。
