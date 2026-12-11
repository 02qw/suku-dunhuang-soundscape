@echo off
chcp 65001 >nul
title 素窟 - 敦煌建筑纸模与校园声景数字文创

cd /d "%~dp0"

set "PY_CMD="
where py >nul 2>nul && set "PY_CMD=py -3"
if "%PY_CMD%"=="" (
  where python >nul 2>nul && set "PY_CMD=python"
)

if "%PY_CMD%"=="" (
  echo 未检测到 Python 3，请先安装 Python 3 后再双击运行。
  pause
  exit /b 1
)

for /f %%P in ('%PY_CMD% -c "import socket; ports=[p for p in range(8127,8160) if socket.socket().connect_ex(('127.0.0.1',p))!=0]; print(ports[0] if ports else '')"') do set "PORT=%%P"

if "%PORT%"=="" (
  echo 未能找到可用端口（8127-8159 均被占用）。
  pause
  exit /b 1
)

echo ==========================================
echo  《素窟》数字文创已启动
echo  访问地址：http://127.0.0.1:%PORT%/
echo  关闭本窗口即可停止本地服务
echo ==========================================
echo.

start "" "http://127.0.0.1:%PORT%/"
%PY_CMD% -m http.server %PORT% --bind 127.0.0.1
