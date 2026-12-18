# Xalorblog 官网 UI 打磨（第二轮）

## 测量方式

- 基线：`origin/main` 的只读 worktree（`/tmp/xalorblog-baseline-r2`）跑 `vite preview :14174`；改动后在当前 worktree 跑 `:14173`。
- 前端：`cd web && npm ci && npm run dev -- --port 15173 --strictPort`
- 后端：本机 `server`（隔离端口 3000，读取 `/tmp/xblog-r2.env` 的本地 DB 凭据；`CORS_ORIGINS` 追加 `http://127.0.0.1:15173`，否则写请求会 403）。
- 浏览器：本机 Chromium 159（Playwright，headless，`reduced_motion=reduce`）。
- 宽度：320 / 390 / 768 / 1440；页面：`/`、`/#/articles`、`/#/archive`、`/#/links`，外加文章详情 `/#/article/welcome-to-xalor-blog`。
- Lighthouse：13.9.0，对本地 `vite preview` 跑 Performance / Accessibility / Best Practices / SEO 四项；JSON 在 `before-origin-main/lighthouse-*.json`、`after/lighthouse-*.json`。
- 截图：干净的 `origin/main` 基线在 `before-origin-main/`，改动后在 `after/`；原始测量在 `before-origin-main/measure.json`、`after/measure.json`；脚本 `tools/measure_blog.py`。

## 实测数字

| 指标 | 改动前 | 改动后 |
|---|---|---|
| `documentElement.scrollWidth` @320 | 320（`/`、`/articles`、`/archive`、`/links`） | 320 |
| 同上 @390 / 768 / 1440 | 390 / 768 / 1440 | 390 / 768 / 1440 |
| 页面上可见的 `img` 缺 `width/height` | 0（模板均已有）；正文 Markdown 图由 `addImgAttrs` 只补 `loading/decoding` | Markdown 图无 width/height 时补 `width="800" height="450"`（16:9） |
| Lighthouse 首页 | P 80 / A 100 / BP 96 / SEO 61 | P 80 / A 100 / BP 96 / SEO 100 |
| Lighthouse 文章详情 | P 83 / A 100 / BP 96 / SEO 58 | P 88 / A 100 / BP 96 / SEO 100 |
| 首页 CLS | 0 | 0 |
| 文章详情 CLS | 0 | 0 |
| 文章正文行宽 @1440 | 678px（16px 字号，约 42 汉字/行；西文约 90+ 字符） | 678px，正文段落 `max-width:70ch` |
| 文章正文行高 | 30.4px / 16px = 1.9 | 1.9（未变，已 ≥1.7） |
| 代码块 @320 | `pre` 内部 `scrollWidth 273 > clientWidth 254`，外壳 254px | 同左，且 `.code-block` 增加 `max-width:100%; min-width:0`，不撑破容器 |

说明：`/#/articles` 在 320/390px 上仍有 chip 位于自己的 `.chips` 横向滚动容器内（元素边界超出视口是局部滚动的预期行为）；整页 `documentElement.scrollWidth === innerWidth`，没有整页横向溢出。

## 改动

- `web/public/robots.txt`：删除无效的 `Disallow: /#/`（fragment 不进请求行），`Sitemap:` 改为绝对 URL。Lighthouse 的两条 SEO 失分（`is-crawlable`、`robots-txt`）均来自 Vite preview 回退的静态副本；服务端动态 robots 未改。
- `web/src/views/site/ArticleList.vue`：筛选行/面板 `min-width:0`，保证 `.chips` 是唯一横向滚动容器。
- `web/src/styles/main.css`：`html, body { overflow-x: clip }`；`html` 固定系统字体栈与 `font-synthesis`，项目本身无网络字体，不存在 FOUT/FOIT 下载失败路径。
- `web/src/utils/markdown.js`：正文 Markdown 图片缺省尺寸时补 16:9 占位（`width=800 height=450`），作者已写任一尺寸则不覆盖。
- `web/src/styles/markdown.css`：`.code-block` / `.markdown-body pre` 增加 `max-width:100%; min-width:0`，极窄屏减小内边距，代码块只在自身内部横向滚动。
- `web/src/views/site/ArticleDetail.vue`：正文段落/列表 `max-width:70ch`，行高保持 1.9。
- `web/scripts/test-reading-prefs.mjs`、`web/scripts/test-focus-visible.mjs`：为新增的图片尺寸占位与静态 robots 绝对 Sitemap 加断言。
- `docs/CODE_MAP.md`：同步 `reading-prefs 102/0`、`focus-visible 922/0` 的实测门禁计数。

## 未做

- 未改 `web/package.json` 的构建门禁链顺序，未新增依赖。
- 首页 Performance 持平（80→80）；文章详情 83→88，主要来自 LCP 4.2s→3.4s。本地 preview 仍受 CSS/JS 首屏阻塞与 PoW 引导影响，本轮没有为此做打包拆分。
