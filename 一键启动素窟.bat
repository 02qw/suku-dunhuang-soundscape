@echo off
chcp 65001 >nul
setlocal EnableExtensions
title Suku - Dunhuang Soundscape

cd /d "%~dp0"
echo.
echo [Suku] 正在启动《素窟》本地预览服务，请稍候...

set "PY_CMD="
py -3 -c "import http.server" >nul 2>nul
if not errorlevel 1 set "PY_CMD=py -3"
if defined PY_CMD goto :have_python

python -c "import http.server" >nul 2>nul
if not errorlevel 1 set "PY_CMD=python"
if defined PY_CMD goto :have_python

python3 -c "import http.server" >nul 2>nul
if not errorlevel 1 set "PY_CMD=python3"
if defined PY_CMD goto :have_python

goto :use_powershell

:have_python
set "PORT="
%PY_CMD% -c "import socket; s=socket.socket(); s.bind(('127.0.0.1', 8127)); s.close()" >nul 2>nul
if not errorlevel 1 set "PORT=8127"
if defined PORT goto :start_python

for /f "usebackq delims=" %%P in (`%PY_CMD% -c "import socket; s=socket.socket(); s.bind(('127.0.0.1', 0)); print(s.getsockname()[1]); s.close()"`) do set "PORT=%%P"
if not defined PORT set "PORT=8127"

:start_python
echo.
echo ==========================================
echo  《素窟》数字文创已启动（Python 服务）
echo  访问地址：http://127.0.0.1:%PORT%/
echo  浏览器将在 1 秒后自动打开
echo  关闭本窗口即可停止本地服务
echo ==========================================
echo.

start "" /b cmd /c "timeout /t 1 /nobreak >nul & start http://127.0.0.1:%PORT%/"
%PY_CMD% -m http.server %PORT% --bind 127.0.0.1
echo.
echo 本地服务已退出。
pause
exit /b 0

:use_powershell
echo [Suku] 未检测到 Python 3，切换至 Windows 内置 PowerShell 静态服务...
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$root = (Get-Location).Path;" ^
  "$port = 8127;" ^
  "$listener = New-Object System.Net.HttpListener;" ^
  "while ($port -lt 8160) { try { $listener.Prefixes.Clear(); $listener.Prefixes.Add(('http://127.0.0.1:{0}/' -f $port)); $listener.Start(); break } catch { $port++ } }" ^
  "$url = 'http://127.0.0.1:{0}/' -f $port;" ^
  "Write-Host ''; Write-Host '==========================================';" ^
  "Write-Host ' 《素窟》数字文创已启动（PowerShell 服务）';" ^
  "Write-Host (' 访问地址：' + $url);" ^
  "Write-Host ' 关闭本窗口即可停止本地服务';" ^
  "Write-Host '==========================================';" ^
  "Start-Process $url;" ^
  "$mime = @{ '.html'='text/html; charset=utf-8'; '.css'='text/css; charset=utf-8'; '.js'='application/javascript; charset=utf-8'; '.webp'='image/webp'; '.png'='image/png'; '.jpg'='image/jpeg'; '.svg'='image/svg+xml'; '.json'='application/json; charset=utf-8'; '.ico'='image/x-icon' };" ^
  "while ($listener.IsListening) {" ^
  "  $ctx = $listener.GetContext();" ^
  "  $rel = [Uri]::UnescapeDataString($ctx.Request.Url.AbsolutePath.TrimStart('/'));" ^
  "  if ([string]::IsNullOrEmpty($rel)) { $rel = 'index.html' };" ^
  "  $file = Join-Path $root ($rel -replace '/', '\');" ^
  "  if (Test-Path $file -PathType Leaf) {" ^
  "    $ext = [IO.Path]::GetExtension($file).ToLower();" ^
  "    $ctx.Response.ContentType = if ($mime.ContainsKey($ext)) { $mime[$ext] } else { 'application/octet-stream' };" ^
  "    $bytes = [IO.File]::ReadAllBytes($file);" ^
  "    $ctx.Response.ContentLength64 = $bytes.Length;" ^
  "    $ctx.Response.OutputStream.Write($bytes, 0, $bytes.Length);" ^
  "  } else { $ctx.Response.StatusCode = 404 }" ^
  "  $ctx.Response.OutputStream.Close();" ^
  "}"
echo.
pause
