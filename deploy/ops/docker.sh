#!/usr/bin/env bash
# Install this file beside the bundle on the host. No Docker socket in the bot.
set -euo pipefail
cd "$(dirname "$0")"
here=$PWD
app_dir=${FORMO_APP_DIR:-/root/Altera}
app=${FORMO_CONTAINER:-altera-beta}
config="$app_dir/.env.production"
name=formo-ops
image=$(docker inspect -f '{{.Image}}' "$app")
test -r "$config" && test -f "$app_dir/data/altera-usage.sqlite" && test -f formo-ops.mjs || {
  echo '请检查 Formo 生产配置、用量库和助手文件' >&2
  exit 1
}
if [[ ! -d state ]]; then install -d -m 0700 -o 1000 -g 1000 state; fi
if [[ ! -d billing ]]; then install -d -m 0700 -o 1000 -g 1000 billing; fi
# Only the selected planning provider, never the product auth or metrics credentials.
env_fields='^(ALTERA_PLATFORM_ENABLED|ALTERA_DAILY_PLATFORM_UNITS|ALTERA_ARK_PLAN(_FAST|_BALANCED|_HIGH)?|ARK_API_KEY|FORMO_OPS_REPORT_HOUR|FORMO_OPS_AI_LIMIT)='
run() {
  docker run "$@" --user 1000:1000 --read-only --cap-drop ALL \
    --security-opt=no-new-privileges --pids-limit 64 --memory 192m --cpus 0.5 \
    --no-healthcheck --network host \
    --env-file <(grep -E "$env_fields" "$config") \
    -e ALTERA_USAGE_DB=/data/altera-usage.sqlite \
    -e FORMO_OPS_ORIGIN=http://127.0.0.1:8787 \
    -e FORMO_OPS_STATE=/state \
    -e FORMO_OPS_BILLING_FILE=/billing/readonly \
    --mount "type=bind,src=$here/billing,dst=/billing,readonly" \
    --mount "type=bind,src=$app_dir/data,dst=/data,readonly" \
    --mount "type=bind,src=$here/state,dst=/state" \
    --mount "type=bind,src=$here/formo-ops.mjs,dst=/opt/formo-ops.mjs,readonly" \
    --entrypoint node "$image" /opt/formo-ops.mjs "$action"
}
action=${1:-check}
case "$action" in
  check|report) run --rm ;;
  login) run --rm --log-driver=none -it ;;
  start)
    test -s state/private.json || { echo "请先执行 bash docker.sh login" >&2; exit 1; }
    run -d --restart unless-stopped --name "$name" --log-opt max-size=2m --log-opt max-file=2
    ;;
  *) echo '用法 bash docker.sh check|login|start|report' >&2; exit 2 ;;
esac
