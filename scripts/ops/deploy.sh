#!/bin/bash

# ChillScript 后端精简部署脚本
# 用法:
#   ./deploy.sh
#   PUSH_ENV=1 ./deploy.sh              # 同步本地 server/.env 到服务器
#   PUSH_ENV=1 LOCAL_ENV_FILE=./server/.env ./deploy.sh
#   RESOLVE_ROLLED_BACK=20260211194000_invite_rewards_mvp ./deploy.sh
#     # 在服务器执行 migrate deploy 前，先对指定 migration 执行 resolve --rolled-back

set -euo pipefail

SERVER_IP="165.154.172.250"
SERVER_USER="root"
LOCAL_SERVER_DIR="./server"
LOCAL_ENV_FILE="${LOCAL_ENV_FILE:-$LOCAL_SERVER_DIR/.env}"
PUSH_ENV="${PUSH_ENV:-0}"
RESOLVE_ROLLED_BACK="${RESOLVE_ROLLED_BACK:-}"
RELEASE_NAME="${RELEASE_NAME:-mobile-$(date -u +%Y%m%d%H%M%S)}"

if [[ ! "$RELEASE_NAME" =~ ^[A-Za-z0-9._-]+$ ]]; then
    echo "❌ 错误: RELEASE_NAME 只能包含字母、数字、点、下划线和短横线"
    exit 1
fi

if [ -n "$RESOLVE_ROLLED_BACK" ] && [[ ! "$RESOLVE_ROLLED_BACK" =~ ^[A-Za-z0-9_,-]+$ ]]; then
    echo "❌ 错误: RESOLVE_ROLLED_BACK 只能包含字母、数字、下划线、短横线和逗号"
    exit 1
fi

echo "🚀 开始部署 ChillScript 后端..."

# 1. 本地准备
if [ ! -d "$LOCAL_SERVER_DIR" ]; then
    echo "❌ 错误: 找不到 server 目录"
    exit 1
fi

echo "🧪 本地测试并编译 TypeScript..."
pushd "$LOCAL_SERVER_DIR" >/dev/null
npm ci
npm test
rm -rf dist
npm run build
popd >/dev/null

echo "📦 打包后端代码..."
cd "$LOCAL_SERVER_DIR"
COPYFILE_DISABLE=1 COPY_EXTENDED_ATTRIBUTES_DISABLE=1 tar -czf ../server-deploy.tar.gz \
    --exclude='node_modules' \
    --exclude='uploads' \
    --exclude='prisma/*.db*' \
    --exclude='prisma/*.sqlite*' \
    dist/ \
    prisma/ \
    ecosystem.config.cjs \
    package.json \
    package-lock.json
cd ..

# 2. （可选）推送 .env（直接以 600 权限写入共享目录，避免在 /tmp 留明文）
if [ "$PUSH_ENV" = "1" ]; then
  echo "🔐 推送本地 .env 到服务器..."
  if [ ! -f "$LOCAL_ENV_FILE" ]; then
    echo "❌ 错误: 找不到本地 .env: $LOCAL_ENV_FILE"
    exit 1
  fi
  ssh ${SERVER_USER}@${SERVER_IP} 'umask 077 && mkdir -p /root/chillnote-api/shared && tmp="$(mktemp /root/chillnote-api/shared/.env.XXXXXX)" && cat > "$tmp" && chmod 600 "$tmp" && mv -f "$tmp" /root/chillnote-api/shared/.env' < "$LOCAL_ENV_FILE"
fi

# 3. 上传代码包
echo "📤 上传代码到服务器..."
scp server-deploy.tar.gz ${SERVER_USER}@${SERVER_IP}:/tmp/

# 4. 服务器端部署
echo "🔧 在服务器上安装和启动..."
ssh ${SERVER_USER}@${SERVER_IP} "RELEASE_NAME='${RELEASE_NAME}' RESOLVE_ROLLED_BACK='${RESOLVE_ROLLED_BACK}' bash -s" << 'ENDSSH'
set -Eeuo pipefail

BASE_DIR="/root/chillnote-api"
CURRENT_LINK="$BASE_DIR/current"
NEXT_LINK="$BASE_DIR/current.next"
RELEASES_DIR="$BASE_DIR/releases"
APP_DIR="$RELEASES_DIR/$RELEASE_NAME"
SHARED_DIR="$BASE_DIR/shared"
SHARED_ENV_FILE="$SHARED_DIR/.env"
RESOLVE_ROLLED_BACK="${RESOLVE_ROLLED_BACK:-}"
PREVIOUS_RELEASE="$(readlink -f "$CURRENT_LINK" 2>/dev/null || true)"
APP_STOPPED=0

rollback() {
  trap - ERR
  if [ "$APP_STOPPED" = "1" ] && [ -n "$PREVIOUS_RELEASE" ] && [ -d "$PREVIOUS_RELEASE" ]; then
    echo "↩️ 发布失败，恢复上一版本: $PREVIOUS_RELEASE"
    ln -sfn "$PREVIOUS_RELEASE" "$NEXT_LINK"
    mv -Tf "$NEXT_LINK" "$CURRENT_LINK"
    cd "$CURRENT_LINK"
    pm2 restart chillnote --update-env >/dev/null 2>&1 || \
      pm2 start "$CURRENT_LINK/ecosystem.config.cjs" --only chillnote --update-env >/dev/null 2>&1 || true
  fi
}

trap rollback ERR

mkdir -p "$SHARED_DIR" "$RELEASES_DIR"
if [ -e "$APP_DIR" ]; then
  echo "❌ 错误: 发布目录已存在: $APP_DIR"
  exit 1
fi
mkdir "$APP_DIR"
cd "$BASE_DIR"

# 清理历史遗留的临时 .env 文件（如有）。
rm -f "/tmp/chillnote-api.env"

# 首次迁移到 shared/.env 时，从当前发布目录复制现有配置。
if [ ! -f "$SHARED_ENV_FILE" ] && [ -n "$PREVIOUS_RELEASE" ] && [ -f "$PREVIOUS_RELEASE/.env" ]; then
  echo "ℹ️ 初始化 $SHARED_ENV_FILE（来源：上一发布版本）..."
  install -m 600 "$PREVIOUS_RELEASE/.env" "$SHARED_ENV_FILE"
fi

if [ ! -f "$SHARED_ENV_FILE" ]; then
  echo "❌ 错误: 未检测到 $SHARED_ENV_FILE"
  exit 1
fi

echo "📦 解压代码..."
tar -xzf /tmp/server-deploy.tar.gz -C "$APP_DIR"
rm /tmp/server-deploy.tar.gz

echo "🔐 将新发布目录 .env 链接到共享环境文件..."
ln -s "$SHARED_ENV_FILE" "$APP_DIR/.env"

cd "$APP_DIR"

echo "📥 安装生产依赖..."
export NODE_ENV=production
npm ci --omit=dev

if ! command -v pm2 &> /dev/null; then
    echo "📥 安装 PM2..."
    npm install -g pm2
fi

# Synchronization invariants are enforced jointly by the migrations and the
# new server process. Keep legacy workers from writing between those two steps.
# A short maintenance window is safer than allowing an old request to recreate
# a repaired tag cycle or race an account-deletion marker.
echo "🛑 暂停旧应用，进入短暂维护窗口..."
pm2 stop chillnote 2>/dev/null || true
pm2 stop chillnote-api 2>/dev/null || true
APP_STOPPED=1

echo "🔧 应用 Prisma 迁移并生成客户端..."
if [ -n "$RESOLVE_ROLLED_BACK" ]; then
  echo "🧯 预处理失败迁移记录: $RESOLVE_ROLLED_BACK"
  IFS=',' read -r -a MIGRATIONS <<< "$RESOLVE_ROLLED_BACK"
  for migration in "${MIGRATIONS[@]}"; do
    migration="$(echo "$migration" | xargs)"
    [ -z "$migration" ] && continue
    npx prisma migrate resolve --rolled-back "$migration" || true
  done
fi
npx prisma migrate deploy
npx prisma generate
# npx prisma db push --accept-data-loss

echo "🚀 重启应用..."
# 先原子切换 current，再重启进程；失败时 trap 会恢复上一版本。
ln -sfn "$APP_DIR" "$NEXT_LINK"
mv -Tf "$NEXT_LINK" "$CURRENT_LINK"

# 清理之前误创建的 chillnote-api 进程。
pm2 delete chillnote-api 2>/dev/null || true

# 启动或重启正式进程（名字是 chillnote）。
pm2 restart chillnote --update-env 2>/dev/null || \
  pm2 start "$CURRENT_LINK/ecosystem.config.cjs" --only chillnote --update-env

echo "🩺 健康检查..."
HEALTHY=0
for attempt in 1 2 3 4 5 6 7 8 9 10; do
  if curl -fsS "http://127.0.0.1:4000/health" >/dev/null; then
    HEALTHY=1
    break
  fi
  sleep 2
done

if [ "$HEALTHY" != "1" ]; then
  echo "❌ 新版本健康检查失败"
  false
fi

trap - ERR
pm2 save

echo "✅ 部署完成: $APP_DIR"
ENDSSH

# 5. 清理本地临时文件
echo "🧹 清理临时文件..."
rm -f server-deploy.tar.gz
