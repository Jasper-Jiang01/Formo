#!/bin/zsh
set -eu
cd "${0:A:h:h}"
export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.local/share/mise/shims:$PATH"
app=http://127.0.0.1:5179
canvas_ready() {
  local page
  page=$(curl --noproxy '*' -fs --max-time 2 "$app/") || return 1
  [[ "$page" == *'<title>Altera'* && "$page" == *'/src/main.tsx'* ]]
}
node_ready() {
  "$1" -e 'const [major, minor] = process.versions.node.split(".").map(Number); process.exit(major > 22 || (major === 22 && minor >= 18) ? 0 : 1)' 2>/dev/null
}
child=""
cleanup() {
  if [[ -n "$child" ]]; then kill "$child" 2>/dev/null || true; fi
}
trap cleanup EXIT
trap 'exit 0' INT TERM HUP
if ! canvas_ready; then
  if /usr/sbin/lsof -nP -iTCP:5179 -sTCP:LISTEN >/dev/null 2>&1; then
    print '5179 已被其他服务占用，请先检查端口。'; exit 1
  fi
  if ! node_ready node; then
    for candidate in "$HOME"/.local/share/mise/installs/node/*/bin/node(NOn) "$HOME"/.nvm/versions/node/v*/bin/node(NOn); do
      if node_ready "$candidate"; then export PATH="${candidate:h}:$PATH"; break; fi
    done
  fi
  if ! node_ready node; then print '请先安装 Node.js 22.18 或更高版本。'; exit 1; fi
  if [[ ! -r node_modules/vite/bin/vite.js ]]; then
    print "缺少项目依赖，请在 $PWD 执行 npm ci 后重试。"; exit 1
  fi
  mkdir -p logs
  node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5179 --strictPort > logs/vite.log 2>&1 &
  child=$!
  for i in {1..50}; do
    if canvas_ready || ! kill -0 "$child" 2>/dev/null; then break; fi
    sleep 0.3
  done
  if ! canvas_ready; then print '画布启动失败，请查看 logs/vite.log'; exit 1; fi
fi
print "Altera 画布地址 $app"
if [[ "${ALTERA_NO_OPEN:-0}" != 1 ]]; then open "$app/"; fi
if [[ -n "$child" ]]; then
  print '请保留此窗口，按 Ctrl+C 停止本次启动的开发服务。'
  wait "$child"
  child=""
fi
