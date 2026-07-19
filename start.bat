@echo off
chcp 65001 >nul
title SEEDANCE 剧本生成引擎 - 本地启动器
color 0E

:: ============================================================
::  SEEDANCE 剧本生成引擎 - Windows 本地启动脚本 v3.0
::  功能：清理旧进程 → 检测环境 → 启动服务（端口 1994）
::  使用：双击 start.bat 即可
::  注意：API Key 需在网页右上角手动输入
:: ============================================================

echo.
echo 清理占用 1994 端口的旧进程...
for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":1994.*LISTENING" 2^>nul') do (
    taskkill /F /PID %%a >nul 2>&1
)
taskkill /F /IM "node.exe" /FI "WINDOWTITLE eq *next*" >nul 2>&1
echo 清理完成

:: 清理上次构建缓存，防止 Turbopack 缓存污染导致无限编译
if exist ".next" (
    echo 清除 .next 构建缓存...
    rmdir /s /q .next 2>nul
    echo 缓存已清除
)
echo.

echo ╔══════════════════════════════════════════════════════╗
echo ║    SEEDANCE 剧本生成引擎 - 本地启动器 v3.0          ║
echo ╚══════════════════════════════════════════════════════╝
echo.

:: ----- 步骤 1：检查 Node.js -----
echo [1/5] 检查 Node.js 环境...
where node >nul 2>&1
if %ERRORLEVEL% NEQ 0 (
    echo [错误] 未检测到 Node.js，请先安装 Node.js 18+
    echo        下载地址: https://nodejs.org/
    echo.
    pause
    exit /b 1
)
for /f "tokens=*" %%i in ('node -v') do set NODE_VER=%%i
echo        Node.js 版本: %NODE_VER%
echo.

:: ----- 步骤 2：检查 npm -----
echo [2/5] 检查 npm 环境...
where npm >nul 2>&1
if %ERRORLEVEL% NEQ 0 (
    echo [错误] 未检测到 npm
    pause
    exit /b 1
)
for /f "tokens=*" %%i in ('npm -v') do set NPM_VER=%%i
echo        npm 版本: %NPM_VER%
echo.

:: ----- 步骤 3：检查项目文件 -----
echo [3/5] 检查项目文件...
if not exist "package.json" (
    echo [错误] 未找到 package.json，请确保在项目根目录运行此脚本
    pause
    exit /b 1
)
echo        项目文件完整 ✓
echo.

:: ----- 步骤 4：检查配置和依赖 -----
echo [4/5] 检查依赖和配置...
if not exist ".env.local" (
    (
        echo # API Key 请在网页右上角手动输入
        echo LLM_BASE_URL=https://ai.t8star.org/v1
        echo LLM_MODEL=claude-sonnet-4-20250514
    ) > .env.local
    echo        .env.local 已创建 ✓
)

if not exist "node_modules" (
    echo        首次运行，正在安装依赖（1-3 分钟）...
    call npm install
    if %ERRORLEVEL% NEQ 0 (
        echo [错误] 依赖安装失败
        pause
        exit /b 1
    )
    echo        依赖安装完成 ✓
) else (
    echo        依赖和配置就绪 ✓
)
echo.

:: ----- 步骤 5：启动服务 -----
echo [5/5] 启动本地服务器...
echo.
echo ╔══════════════════════════════════════════════════════╗
echo ║   启动成功！                                        ║
echo ║                                                     ║
echo ║   本地地址:   http://localhost:1994                  ║
echo ║                                                     ║
echo ║   API Key 请在网页右上角手动输入                    ║
echo ║                                                     ║
echo ║   按 Ctrl+C 停止服务                                ║
echo ╚══════════════════════════════════════════════════════╝
echo.

start "" http://localhost:1994

:: 内存上限：限制 Node.js 堆内存 4GB，防止 Turbopack 内存泄漏导致系统卡死
set NODE_OPTIONS=--max-old-space-size=4096

npm run dev -- -p 1994

echo.
echo 服务已停止。
pause
