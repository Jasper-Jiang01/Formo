#!/bin/zsh
# The app and the optional inference process run independently.
set -eu
cd "${0:A:h:h}"
export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.local/share/mise/shims:$PATH"
app=http://127.0.0.1:5178
llm=http://127.0.0.1:11440
server="${LLAMA_SERVER:-/Applications/Ollama.app/Contents/Resources/llama-server}"
weights="$PWD/models/Qwen2.5-Coder-1.5B.gguf"
typeset -a owned=()
cleanup() {
  local child
  for child in "${owned[@]}"; do kill "$child" 2>/dev/null || true; done
}
trap cleanup EXIT
trap 'exit 0' INT TERM HUP
probe() { curl --noproxy '*' -fsS --max-time 2 "$1" 2>/dev/null; }
canvas_ready() { probe "$app/" | grep -q 'id="designForm"'; }
model_ready() { probe "$llm/v1/models" | grep -q 'qwen2.5-coder:1.5b'; }
busy() { /usr/sbin/lsof -nP -iTCP:"$1" -sTCP:LISTEN >/dev/null 2>&1; }
mkdir -p logs
if ! canvas_ready; then
  if busy 5178; then print '5178 已被其他程序占用，请先检查端口。';exit 1;fi
  if ! node -e 'process.exit(typeof require("node:module").stripTypeScriptTypes === "function" ? 0 : 1)' 2>/dev/null; then
    for candidate in "$HOME"/.local/share/mise/installs/node/{24,22}/bin/node "$HOME"/.nvm/versions/node/v{24,22}.*/bin/node(N); do
      if [[ -x "$candidate" ]]; then export PATH="${candidate:h}:$PATH"; break; fi
    done
  fi
  if ! node -e 'process.exit(typeof require("node:module").stripTypeScriptTypes === "function" ? 0 : 1)' 2>/dev/null;then
    print '需要支持 stripTypeScriptTypes 的 Node.js，建议安装 Node.js 22.23 或 24。'; exit 1
  fi
  PORT=5178 node legacy/server.mjs > logs/canvas.log 2>&1 &
  owned+=($!)
  for i in {1..30}; do if canvas_ready; then break;fi;sleep 0.4;done
  if ! canvas_ready;then print '画布启动失败，请查看 logs/canvas.log';exit 1;fi
fi
if ! model_ready; then
  if busy 11440;then
    print '11440 已被其他服务占用，未启动新模型。'
  elif [[ -x "$server" && -r "$weights" ]]; then
    print '正在加载本机千问…'
    "$server" -m "$weights" --device none -ngl 0 --no-kv-offload --no-op-offload \
      --host 127.0.0.1 --port 11440 --cors-origins "$app" \
      --alias qwen2.5-coder:1.5b --jinja -c 8192 -np 1 -t 4 > logs/model.log 2>&1 &
    model_pid=$!
    owned+=("$model_pid")
    for i in {1..45};do if model_ready || ! kill -0 "$model_pid" 2>/dev/null;then break;fi;sleep 1;done
  fi
fi
if model_ready;then
  print '千问已就绪。首次使用请在模型设置保存默认地址和名称，密钥留空。'
else
  print '本地模型未就绪。可先用样稿和预设，或检查 models、logs/model.log 和模型设置。'
fi
print "画布地址 $app"
open "$app/"
if (( ${#owned[@]} ));then
  print '请保留此窗口。Ctrl+C 只停止本窗口启动的进程。'
  wait
fi
