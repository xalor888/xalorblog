# 两个站点（博客域 / 个人主页域）共用的反向代理片段，由各 server 块 `include` 引入。
#
# 关键点：`proxy_set_header Host $host` —— 后端按 Host 派发 SEO 路由
# （个人主页域名出主页版 robots/sitemap/rss，其余出博客版）。若用固定 Host 覆盖，
# 派发会失效，两个域名都会拿到博客版。
#
# 对应的后端配置（server/.env）：
#   ALLOWED_HOSTS=<主页域名>,<博客域名>,localhost,127.0.0.1,::1
#   HOME_SITE_HOST=<主页域名>
#
# ── 源站校验头（可选兜底：无法在安全组限制源站直连时用）────────────────────
# 原理：让边缘（阿里云 ESA 等）回源时追加一个只有你和边缘知道的密钥头，
# 这里校验，不通过直接 444 断连（不回任何响应，不给扫描器反馈）。
#
# 用法：
#   1) 生成一串长随机值：openssl rand -hex 32
#   2) ESA 控制台 → 回源配置 → 请求头：新增 X-Origin-Verify = <该随机值>
#      （确认它同时作用于健康检查与回源请求，否则 ESA 探活会被自己挡住）
#   3) 取消下面 if 的注释并替换 <换成你自己的长随机串>
#
# ⚠ 两个注意：
#   - Let's Encrypt HTTP-01 校验、以及任何直连源站的探活（含你自己的监控）
#     都会命中 444，需要的话按注释里的白名单行放行。
#   - 这项只是「安全组没配好」时的兜底；能在安全组按 ESA 回源网段收口更好。
#
# if ($http_x_origin_verify != "<换成你自己的长随机串>") {
#     # 放行证书校验与健康探测（按需调整路径）
#     # if ($request_uri !~ "^/\.well-known/acme-challenge/") { return 444; }
#     return 444;
# }
# ──────────────────────────────────────────────────────────────────────────
    # AI 流式接口（SSE）：关闭代理缓冲与缓存，延长读超时，保证前台 AskAiDialog
    # 与后台 AiStudio 能逐 token 实时输出。
    location ^~ /api/ai/ {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-Host "";
        proxy_set_header Forwarded "";
        proxy_set_header Connection "";
        proxy_buffering off;
        proxy_cache off;
        proxy_read_timeout 120s;
        proxy_send_timeout 120s;
    }

    # 若修改 API_PREFIX，请同步修改此 location。
    location ^~ /api/ {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        # 覆盖而不是追加客户端提供的转发头，防止伪造来源 IP/协议。
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-Host "";
        proxy_set_header Forwarded "";
        proxy_set_header Connection "";
    }

    # 搜索引擎与通用订阅器标准根路径，直接反代给后端
    location ~* ^/(robots\.txt|sitemap\.xml|rss\.xml|health)$ {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-Host "";
        proxy_set_header Forwarded "";
        proxy_set_header Connection "";
    }

    # 文章分享页（服务端渲染 OG 元信息）：根路径 /share/:slug 反代给后端。
    # 用 ^~ 前缀匹配，优先于后面的 `location /` 静态兜底；不额外 add_header，
    # 以便继承 server 级的 CSP / X-Frame-Options 等安全头。
    location ^~ /share/ {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-Host "";
        proxy_set_header Forwarded "";
        proxy_set_header Connection "";
    }

    # 列表缩略图：由 nginx 直接读盘，不经过 Node。
    #
    # 手记列表的封面只渲染 38–40px，原图动辄 840KB；`server/scripts/make-thumbs.js`
    # 会预生成 `uploads/thumbs/**`（160px WebP，通常 3–15KB）。
    # 前缀更长者优先，写在 `^~ /uploads/` 之前只是为了读起来顺。
    #
    # ⚠ 这里必须用 `root` 而不是 `alias`：nginx 的 `try_files` 在 alias 下会按
    # root 语义重新拼接路径（已知行为），实测会把 `/uploads/thumbs/x.webp`
    # 拼成 `/opt/xalorblog/server/uploads/thumbs/uploads/thumbs/x.webp` → 404。
    # `root /opt/xalorblog/server` + `$uri` 正好落在 uploads/thumbs/ 下。
    # 目录不存在时 404 → 前端 onerror 回退原图。
    location ^~ /uploads/thumbs/ {
        root /opt/xalorblog/server;
        try_files $uri =404;
        add_header Cache-Control "public, max-age=604800, immutable";
        add_header X-Content-Type-Options "nosniff" always;
        add_header Cross-Origin-Resource-Policy "cross-origin" always;
    }

    # 上传文件由后端执行访问控制与安全响应头。
    location ^~ /uploads/ {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-Host "";
        proxy_set_header Forwarded "";
        proxy_set_header Connection "";
    }
