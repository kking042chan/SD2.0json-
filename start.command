#!/bin/bash
# ============================================================
#  SEEDANCE 剧本生成引擎 - macOS 本地启动脚本 v3.0
#  功能：清理旧进程 → 检测环境 → 启动服务（端口 1994）
#  使用：双击 start.command 或在终端执行 ./start.command
#  首次使用需授权：chmod +x start.command
#  注意：本脚本不会读取 .env 文件，API Key 需在网页右上角手动输入
# ============================================================

# 关键修复：启动前杀掉所有占用 1994 端口的旧进程和僵尸 next 进程
echo "[清理] 终止占用 1994 端口的旧进程..."
lsof -ti:1994 2>/dev/null | xargs -r kill -9 2>/dev/null
pkill -f "next dev" 2>/dev/null
sleep 1
echo "[清理] 完成"
echo ""
# 清理上次构建缓存，防止 Turbopack 缓存污染导致无限编译
if [ -d ".next" ]; then
  echo "[清理] 清除 .next 构建缓存..."
  rm -rf .next
  echo "[清理] 缓存已清除"
fi
echo ""

clear

echo ""
echo "╔══════════════════════════════════════════════════════╗"
echo "║    SEEDANCE 剧本生成引擎 - 本地启动器 v3.0          ║"
echo "╚══════════════════════════════════════════════════════╝"
echo ""

# ----- 自动切换到脚本所在目录 -----
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$SCRIPT_DIR" || exit 1
echo "[信息] 工作目录: $SCRIPT_DIR"
echo ""

# ----- 步骤 1：检查 Node.js -----
echo "[1/5] 检查 Node.js 环境..."
if ! command -v node &> /dev/null; then
    echo "[错误] 未检测到 Node.js，请先安装 Node.js 18+"
    echo "       下载地址: https://nodejs.org/"
    read -p "按回车键退出..."
    exit 1
fi
NODE_VER=$(node -v)
echo "       Node.js 版本: $NODE_VER"
echo ""

# ----- 步骤 2：检查 npm -----
echo "[2/5] 检查 npm 环境..."
if ! command -v npm &> /dev/null; then
    echo "[错误] 未检测到 npm"
    read -p "按回车键退出..."
    exit 1
fi
NPM_VER=$(npm -v)
echo "       npm 版本: $NPM_VER"
echo ""

# ----- 步骤 3：检查项目文件完整性 -----
echo "[3/5] 检查项目文件..."
if [ ! -f "package.json" ]; then
    echo "[错误] 未找到 package.json"
    read -p "按回车键退出..."
    exit 1
fi
echo "       项目文件完整 ✓"
echo ""

# ----- 步骤 4：检查/创建配置和依赖 -----
echo "[4/5] 检查依赖和配置..."
if [ ! -f ".env.local" ]; then
    cat > .env.local << 'EOF'
# API Key 请在网页右上角手动输入
LLM_BASE_URL=https://ai.t8star.org/v1
LLM_MODEL=claude-sonnet-4-20250514
EOF
    echo "       .env.local 已创建 ✓"
fi

if [ ! -d "node_modules" ]; then
    echo "       首次运行，正在安装依赖（1-3 分钟）..."
    npm install
    if [ $? -ne 0 ]; then
        echo "[错误] 依赖安装失败"
        read -p "按回车键退出..."
        exit 1
    fi
    echo "       依赖安装完成 ✓"
else
    echo "       依赖和配置就绪 ✓"
fi
echo ""

# ----- 步骤 5：启动服务 -----
echo "[5/5] 启动本地服务器..."

# 自动打开浏览器
sleep 1
open "http://localhost:1994" 2>/dev/null || true

# 内存上限：限制 Node.js 堆内存 4GB，防止 Turbopack 内存泄漏导致系统卡死
export NODE_OPTIONS="--max-old-space-size=4096"

# 启动 Next.js（注意：前台运行，关闭终端窗口即停止）
exec npm run dev -- -p 1994
