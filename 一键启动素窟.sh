#!/usr/bin/env bash
# 《素窟》一键启动脚本（Linux / macOS 双击或终端运行）
set -euo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PID_FILE="/tmp/suku_preview_server.pid"

if ! command -v python3 >/dev/null 2>&1; then
  echo "未检测到 python3，请先安装 Python 3 后重试。"
  exit 1
fi

open_browser() {
  local url="$1"
  if command -v xdg-open >/dev/null 2>&1; then
    xdg-open "$url" >/dev/null 2>&1 &
  elif command -v open >/dev/null 2>&1; then
    open "$url" >/dev/null 2>&1 &
  fi
}

# 若已有本脚本启动的服务仍在运行，直接打开对应地址避免重复开启
if [ -f "$PID_FILE" ]; then
  read -r OLD_PID OLD_PORT < "$PID_FILE" || true
  if [ -n "${OLD_PID:-}" ] && [ -n "${OLD_PORT:-}" ] && kill -0 "$OLD_PID" 2>/dev/null; then
    URL="http://127.0.0.1:${OLD_PORT}/"
    echo "《素窟》本地服务已在运行：${URL}"
    open_browser "$URL"
    exit 0
  fi
  rm -f "$PID_FILE"
fi

# 自动选择空闲端口（优先 8127）
PORT="$(python3 - <<'PY'
import socket
for port in range(8127, 8160):
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        if s.connect_ex(("127.0.0.1", port)) != 0:
            print(port)
            break
PY
)"

if [ -z "$PORT" ]; then
  echo "未能找到可用本地端口（8127-8159 均被占用）。"
  exit 1
fi

URL="http://127.0.0.1:${PORT}/"

if [ -t 1 ]; then
  # 终端运行：前台守护，按 Ctrl+C 自动退出并清理
  python3 -m http.server "$PORT" --bind 127.0.0.1 --directory "$DIR" >/dev/null 2>&1 &
  SRV_PID=$!
  echo "$SRV_PID $PORT" > "$PID_FILE"
  cleanup() {
    kill "$SRV_PID" 2>/dev/null || true
    rm -f "$PID_FILE"
  }
  trap cleanup EXIT INT TERM
  sleep 0.5
  echo "=========================================="
  echo " 《素窟》数字文创已启动"
  echo " 访问地址：${URL}"
  echo " 按 Ctrl+C 停止本地预览服务"
  echo "=========================================="
  open_browser "$URL"
  wait "$SRV_PID"
else
  # 文件管理器双击运行（无终端）：后台静默拉起并打开浏览器
  nohup python3 -m http.server "$PORT" --bind 127.0.0.1 --directory "$DIR" >/dev/null 2>&1 &
  SRV_PID=$!
  echo "$SRV_PID $PORT" > "$PID_FILE"
  sleep 0.5
  open_browser "$URL"
fi
