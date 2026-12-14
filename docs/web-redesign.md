# Xalorblog 首页与文章索引 UI 重写

日期：2026-12-14

## 设计说明

参考 `https://aipay.alipay.com/` 与 `https://dsbot.app/` 的共同语言，把原先偏「电影感横幅 + 液态玻璃」的前台首屏改成更克制的编辑式版面：

- 浅纸底、实色大圆角卡、1px 发丝边；
- 品牌珊瑚色只用于主按钮、编号、状态点和小面积高亮；
- 所有数字使用等宽字体与 `tabular-nums`，日期、阅读时长、计数对齐；
- 深色模式不另起色板，全部通过现有 `data-theme` 与 `--ed-*` 语义令牌自动切换；
- 320 / 768 / 1280 三档均无横向溢出。

新增的语义令牌集中在 `web/src/styles/tokens.css` 的 `--ed-*` 组，深色块提供对应覆盖；没有引入 UI 库、CDN、外部字体或新增运行时依赖。

## 页面与组件

### 个人主页 `web/home.html`

- `web/src/views/home/Home.vue`
  - 首屏改为「名片 + 当前状态」双栏大卡：头像、名字、一句话、社交链接、运行状态、文章/手记/运行天数；
  - 最近手记改为带日期节点的时间线，保留 `NoteCard` 的 Markdown、图片、点赞能力；
  - 最近文章改为索引行卡，显示标题、摘要、日期、阅读时长和封面懒加载；
  - 友链与关于落在右栏，友链增加简介与箭头；
  - 保留加载骨架、错误重试、空态和 `home.failed` 的「不显示 0 数据」规则。

### 博客首页 `web/index.html`

- `web/src/views/site/Home.vue`
  - 全屏深色头图改为浅色双栏名片卡，保留 GitHub / 邮箱 / 阅读文章入口与数字动画；
  - 文章流增加 `LATEST WRITING` 分区头；文章卡显示分类、日期、`≈` 阅读时长、标题、摘要、标签与互动数据；
  - 侧栏保留作者、分类、热门/热议、最新评论、阅读统计、标签云；
  - 保留原有点击头像/链接、热门切换、错误重试等行为。

### 文章索引 `#/articles`

- `web/src/views/site/ArticleList.vue`
  - 页头改为左对齐的大标题 + 右侧文章计数；
  - 筛选卡保留排序、分类、标签、关键词搜索与列表/卡片视图切换；
  - 列表视图改为大圆角行卡：序号、分类、日期、阅读时长、标题、摘要、标签、评论/浏览；
  - 卡片视图保留封面网格，封面改为 `<img loading="lazy">`；
  - 分页、每页条数、清空筛选、随机文章、`role=status` 播报、空态/错误态/重试全部保留。

### 共享卡片

- `web/src/components/site/ArticleCard.vue`
  - 改为实色大圆角卡 + 发丝边；
  - 新增 `reading` 属性，只负责展示；无封面时自动单列，避免右侧空列；
  - 保留可配置标题层级 `headingLevel` 与封面懒加载/失败占位。

### 阅读时长口径

`GET /api/articles` 按现有约定不返回正文，只返回摘要。为了不新增接口、不改数据结构，列表卡片的阅读时长由 `articleReadingMinutes()` 计算：

- 若服务端未来返回 `reading_minutes` / `word_count`，优先使用精确值；
- 当前没有这些字段时，按摘要估算，并在 UI 中用 `≈` 明示。

这不会改变 API 路径、请求参数或返回结构。文章详情页仍使用正文的精确阅读时长。

## 截图索引

所有截图均为本机 `npm run dev` 的真实页面，Chromium（Chrome for Testing）通过 Playwright 启动，参数包含 `--use-mock-keychain --password-store=basic`。

### 个人主页

| 宽度 | 截图 |
| --- | --- |
| 1280 | `docs/evidence/web-redesign/home-1280.png` |
| 768 | `docs/evidence/web-redesign/home-768.png` |
| 390 | `docs/evidence/web-redesign/home-390.png` |
| 1280 深色 | `docs/evidence/web-redesign/home-dark-1280.png` |

### 文章索引

| 宽度 | 截图 |
| --- | --- |
| 1280 | `docs/evidence/web-redesign/blog-list-1280.png` |
| 768 | `docs/evidence/web-redesign/blog-list-768.png` |
| 390 | `docs/evidence/web-redesign/blog-list-390.png` |
| 1280 深色 | `docs/evidence/web-redesign/blog-list-dark-1280.png` |

### 博客首页（附带）

| 宽度 | 截图 |
| --- | --- |
| 1280 | `docs/evidence/web-redesign/blog-index-1280.png` |
| 768 | `docs/evidence/web-redesign/blog-index-768.png` |
| 390 | `docs/evidence/web-redesign/blog-index-390.png` |

## 本地运行

```bash
cd web
npm ci
VITE_API_PROXY_TARGET=https://blog.xalor.cn npm run dev
```

- 个人主页：`http://127.0.0.1:5173/home.html#/`
- 博客首页：`http://127.0.0.1:5173/index.html#/`
- 文章索引：`http://127.0.0.1:5173/index.html#/articles`

截图时使用 Playwright + Chrome for Testing：

```bash
python3 - <<'PY'
from playwright.sync_api import sync_playwright
chrome = '/Users/xalor/Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=chrome, headless=True,
        args=['--use-mock-keychain', '--password-store=basic'])
    page = browser.new_page(viewport={'width': 1280, 'height': 900})
    page.goto('http://127.0.0.1:5173/home.html#/')
    page.screenshot(path='docs/evidence/web-redesign/home-1280.png')
    browser.close()
PY
```

## 验证结果

### 构建

```text
dist/home.html                              5.05 kB │ gzip:  2.44 kB
dist/index.html                             7.26 kB │ gzip:  3.59 kB
✓ built in 5.85s
  ✓ blog 首屏 168.7KB ≤ 200.0KB
  ✓ home 首屏 134.2KB ≤ 160.0KB
  ✓ 首屏闭包不含后台/编辑器/表格/日期选择器
  ✓ 首屏闭包不含 Markdown 渲染栈（DOMPurify）
结果：29 通过 / 0 失败
```

完整 `npm run build` 退出码为 0；项目自带的 51 道构建门禁全部通过。

### 横向溢出断言

Playwright 在真实页面上读取 `document.documentElement.scrollWidth` 与 `clientWidth`：

```text
home @ 1280px: scrollWidth=1280, clientWidth=1280 -> PASS
home @ 768px: scrollWidth=768, clientWidth=768 -> PASS
home @ 390px: scrollWidth=390, clientWidth=390 -> PASS
home @ 320px: scrollWidth=320, clientWidth=320 -> PASS
blog-list @ 1280px: scrollWidth=1280, clientWidth=1280 -> PASS
blog-list @ 768px: scrollWidth=768, clientWidth=768 -> PASS
blog-list @ 390px: scrollWidth=390, clientWidth=390 -> PASS
blog-list @ 320px: scrollWidth=320, clientWidth=320 -> PASS
```

原始输出见 `docs/evidence/web-redesign/overflow-assertions.txt`。

## 改动文件

- `web/src/styles/tokens.css`
- `web/src/utils/format.js`
- `web/src/components/site/ArticleCard.vue`
- `web/src/views/site/Home.vue`
- `web/src/views/site/ArticleList.vue`
- `web/src/views/home/Home.vue`
- `docs/web-redesign.md`
- `docs/evidence/web-redesign/*.png`
- `docs/evidence/web-redesign/overflow-assertions.txt`

未修改 `server/**`、数据库、部署脚本、路由表、API 路径或 `web/dist`。
