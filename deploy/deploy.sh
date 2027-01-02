#!/usr/bin/env bash
# 从本机手动部署到生产（CI 的 deploy.yml 之外的本地兜底）。
#
# 什么时候用它：仓库还没有配好 DEPLOY_* secrets、或需要在 CI 之外立刻上线。
# 步骤与 docs/RALPH-BRIEF.md §7 完全一致，只是包成一条命令并加了前后校验：
#   1. 构建 web（含全部门禁）
#   2. 打 pre-* 快照到 /var/backups/xalor/releases
#   3. rsync dist / server / deploy（保留 .env、node_modules、uploads）
#   4. 装生产依赖（shared + server）→ 修权限 → migrate → restart → 本机健康检查
#   5. 跑 check-deploy-drift.js --assert（线上必须与本地 dist 全等）
#
# 用法：
#   ./deploy/deploy.sh                 # 完整流程
#   ./deploy/deploy.sh --skip-build    # 用现有 web/dist
#   ./deploy/deploy.sh --host xalor-sv # 换 SSH 别名（默认 xalor-sv）
#
# 凭据：只用你本机 ~/.ssh/config 里已有的 Host（不读、不写任何密码）。
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd -P)"

HOST="xalor-sv"
APP="/opt/xalorblog"
SKIP_BUILD=0
while [ $# -gt 0 ]; do
  case "$1" in
    --host) HOST="$2"; shift 2 ;;
    --path) APP="$2"; shift 2 ;;
    --skip-build) SKIP_BUILD=1; shift ;;
    -h|--help) sed -n '2,20p' "$0"; exit 0 ;;
    *) echo "未知参数：$1" >&2; exit 2 ;;
  esac
done

log() { printf '\n\033[1m== %s\033[0m\n' "$*"; }
die() { printf '失败：%s\n' "$*" >&2; exit 1; }

# 先证明 SSH 能用，再花几分钟构建 —— 顺序反了会让人以为构建挂了。
# 变量后面紧跟中文全角括号时必须写 ${HOST}：bash 会把多字节字符的字节
# 当成变量名的一部分，报 "HOST�: unbound variable"（这条是实跑才发现的）。
log "0/6 检查 SSH（${HOST}）"
ssh -o BatchMode=yes -o ConnectTimeout=12 "$HOST" 'sudo -n true' \
  || die "无法免密 SSH 或以 sudo 执行（需要 ~/.ssh/config 里的 Host 和 NOPASSWD/已缓存的 sudo）"

if [ "$SKIP_BUILD" -eq 0 ]; then
  log "1/6 构建 shared + server + web"
  ( cd "$PROJECT_DIR/shared" && npm run build )
  ( cd "$PROJECT_DIR/server" && npm run build )
  ( cd "$PROJECT_DIR/web" && npm run build )
else
  log "1/6 跳过构建（--skip-build）"
fi
[ -f "$PROJECT_DIR/web/dist/index.html" ] || die "web/dist/index.html 不存在"
[ -f "$PROJECT_DIR/shared/dist/index.js" ] || die "shared/dist/index.js 不存在"
[ -f "$PROJECT_DIR/server/dist/server.js" ] || die "server/dist/server.js 不存在"
[ -f "$PROJECT_DIR/server/dist/db/migrate.js" ] || die "server/dist/db/migrate.js 不存在"

log "2/6 部署前快照"
ssh "$HOST" "sudo install -d -m 0700 /var/backups/xalor/releases && \
  sudo sh -c 'cd \"\$1\" && targets=\"\"; for d in web/dist server/dist shared/dist deploy; do [ -e \"\$d\" ] && targets=\"\$targets \$d\"; done; [ -z \"\$targets\" ] || tar -czf \"/var/backups/xalor/releases/pre-\$(date +%Y%m%d_%H%M%S).tgz\" \$targets' _ '$APP' && \
  sudo ls -1t /var/backups/xalor/releases | head -3"

log "3a/6 rsync（目标目录 root:www-data 0750，必须 sudo rsync）"
rsync -az --delete --rsync-path="sudo rsync" "$PROJECT_DIR/web/dist/" "$HOST:$APP/web/dist/"
rsync -az --delete --rsync-path="sudo rsync" \
  --exclude node_modules --exclude src --exclude test \
  "$PROJECT_DIR/shared/" "$HOST:$APP/shared/"
rsync -az --delete --rsync-path="sudo rsync" \
  --exclude node_modules --exclude .env --exclude uploads \
  "$PROJECT_DIR/server/" "$HOST:$APP/server/"
rsync -az --rsync-path="sudo rsync" "$PROJECT_DIR/deploy/" "$HOST:$APP/deploy/"

# 反代配置在 /etc/nginx 而不在 /opt，rsync 覆盖不到 —— 这正是「dist 换了、
# CSP 响应头还是旧的」的来源。这里显式安装 + 语法检查 + reload；
# 语法不过就不 reload（旧进程继续按旧配置服务，不会把站点打挂）。
log "3b/6 安装 nginx 站点配置"
scp -q "$PROJECT_DIR/deploy/nginx-site.conf" "$HOST:/tmp/xalor-site.conf.new"
ssh "$HOST" "sudo install -m 0644 -o root -g root /tmp/xalor-site.conf.new /etc/nginx/sites-available/xalor.conf && \
  sudo nginx -t" || die "nginx 配置语法检查失败，未 reload（线上仍用旧配置）"
ssh "$HOST" "sudo nginx -s reload && sleep 1 && systemctl is-active nginx"

log "4/6 生产依赖（shared + server）"
ssh "$HOST" "sudo npm --prefix '$APP/shared' ci --omit=dev --no-audit --no-fund && \
  sudo npm --prefix '$APP/server' ci --omit=dev --no-audit --no-fund"

log "5/6 权限 → migrate → restart"
ssh "$HOST" "sudo chown -R root:www-data '$APP' && \
  sudo chmod -R u=rwX,g=rX,o= '$APP' && \
  sudo chown -R www-data:www-data '$APP/server/uploads'"
ssh "$HOST" "sudo -u www-data env NODE_ENV=production TZ=Asia/Shanghai APP='$APP' bash -c \
  'cd \"\$APP/server\" && set -a && . ./.env && set +a && node dist/db/migrate.js'"
ssh "$HOST" "sudo systemctl restart xalor-blog && sleep 3 && systemctl is-active xalor-blog"
ssh "$HOST" "curl -fsS --retry 5 --retry-delay 2 --retry-all-errors http://127.0.0.1:3000/api/health/ready"
echo

log "6/6 校验线上 == 本地 dist"
( cd "$PROJECT_DIR/server" && node scripts/check-deploy-drift.js --assert )
echo
echo "部署完成。"
