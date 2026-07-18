#!/bin/bash
# SEEDANCE 剧本生成引擎 - 腾讯云服务器部署脚本
# 使用方法: 在服务器上运行 bash deploy.sh

set -e

APP_DIR="/opt/seedance-prompt-tool"
REPO_URL="${1:-}"  # 可选: Git 仓库地址

echo "========================================="
echo " SEEDANCE 剧本生成引擎 - 部署脚本"
echo "========================================="

# 1. 安装 Node.js（如未安装）
if ! command -v node &>/dev/null; then
  echo "[1/6] 安装 Node.js 22.x..."
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo bash -
  sudo apt-get install -y nodejs
else
  echo "[1/6] Node.js 已安装: $(node -v)"
fi

# 2. 安装 PM2
if ! command -v pm2 &>/dev/null; then
  echo "[2/6] 安装 PM2 进程管理器..."
  sudo npm install -g pm2
else
  echo "[2/6] PM2 已安装: $(pm2 -v)"
fi

# 3. 拉取/更新代码
if [ -d "$APP_DIR" ]; then
  echo "[3/6] 更新现有代码..."
  cd "$APP_DIR"
  if [ -n "$REPO_URL" ]; then
    git pull
  fi
else
  echo "[3/6] 克隆代码..."
  if [ -n "$REPO_URL" ]; then
    sudo git clone "$REPO_URL" "$APP_DIR"
  else
    echo "错误: 请提供 Git 仓库地址"
    echo "用法: bash deploy.sh https://github.com/your/repo.git"
    exit 1
  fi
  sudo chown -R $USER:$USER "$APP_DIR"
fi

cd "$APP_DIR"

# 4. 安装依赖
echo "[4/6] 安装 npm 依赖..."
npm install --production

# 5. 构建项目
echo "[5/6] 构建 Next.js 项目..."
npm run build

# 6. 启动/重启服务
echo "[6/6] 启动服务..."
pm2 delete seedance-prompt-tool 2>/dev/null || true
pm2 start ecosystem.config.js
pm2 save
pm2 startup systemd -u $USER --hp $HOME 2>/dev/null || true

echo ""
echo "========================================="
echo " 部署完成！"
echo " 访问地址: http://$(curl -s ifconfig.me):3000"
echo ""
echo " 常用命令:"
echo "   pm2 status         查看运行状态"
echo "   pm2 logs seedance   查看日志"
echo "   pm2 restart seedance 重启服务"
echo "========================================="
