# 关键页面截图基线（U6）

两组截图，同一台机器、同一个本地数据库（6 篇文章 / 1 条手记 / 2 条评论）、
同一视口 **1710×842**、深色主题，用于对照 U5 动效令牌化前后的静态版式。

| 页面 | before（commit `3f722e4`） | after（Round 9 工作树） |
|---|---|---|
| 博客首页 | `r9-before/blog-home.png` | `r9-after/blog-home.png` |
| 文章页（`/article/card-style-ui-design-notes`） | `r9-before/article.png` | `r9-after/article.png` |
| 主页（`home.html`） | `r9-before/site-home.png` | `r9-after/site-home.png` |
| 后台仪表盘 | `r9-before/admin-dashboard.png` | `r9-after/admin-dashboard.png` |
| 后台编辑器（写文章） | `r9-before/admin-editor.png` | `r9-after/admin-editor.png` |
| 后台 AI 面板 | `r9-before/admin-ai-panel.png` | `r9-after/admin-ai-panel.png` |

## 采集方法

- **before**：`git worktree add /tmp/xalor-before 3f722e4`，在临时 worktree 起
  `vite --port 5173`，复用本地 API（`127.0.0.1:3000`）与本地数据库；未改生产。
- **after**：同一工作树（Round 9 改动后）起 `vite`，同一 API/数据库。
- 两组都在页面稳定后（骨架归零、字体/图片完成）截图；深色主题通过
  `document.documentElement.dataset.theme = 'dark'` 固定后再等 400ms。
- 后台三页使用本地种子管理员登录；**密码不写入仓库**，截图不含凭据。
- AI 面板本地未配置模型，展示的是「尚未配置模型 / 前往配置」的优雅降级态；
  这是 A6 要求的降级路径，不代表线上模型可用性。

## 说明

- 静态截图对「动效时长」不敏感，before/after 版式应基本一致；U5 的量化证据
  在 `scripts/test-motion.mjs`（43 条断言）与 Round 9 日志的运行时 computed style 表。
- 生产库当前 `articles=0 / notes=0`，所以文章页与后台三页无法用生产内容复现；
  本组基线使用本地种子数据，仅作版式回归，不代表生产数据状态。
- 截图是 PNG 原图，未压缩；只在 `docs/` 中留存，不进入 `web/dist` 产物。
