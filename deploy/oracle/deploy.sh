#!/usr/bin/env bash
# Build and (re)start one environment on the Oracle server.
# Usage: deploy.sh prod|qa
# Run from the synced checkout (CI does this over SSH). Env files live in $TASKER_ROOT (default /opt/tasker).
set -euo pipefail

ENV_NAME=${1:-}
case "$ENV_NAME" in
  prod | qa) ;;
  *) echo "usage: $0 prod|qa" >&2; exit 2 ;;
esac

ROOT=${TASKER_ROOT:-/opt/tasker}
HERE=$(cd "$(dirname "$0")" && pwd)
ENV_FILE="$ROOT/$ENV_NAME.env"
[ -f "$ENV_FILE" ] || { echo "missing $ENV_FILE (run bootstrap.sh first)" >&2; exit 1; }
PROXY_NETWORK=$(sed -n 's/^PROXY_NETWORK=//p' "$ENV_FILE")
PROXY_NETWORK=${PROXY_NETWORK:-web}
docker network inspect "$PROXY_NETWORK" >/dev/null 2>&1 || docker network create "$PROXY_NETWORK" >/dev/null

# Reuse an existing HTTPS proxy (e.g. one shared with other apps); start ours only on a bare server.
if [ -z "$(docker ps -q --filter publish=443)" ]; then
  echo "==> Starting the HTTPS proxy"
  docker compose -f "$HERE/edge/docker-compose.yml" up -d
fi

COMPOSE=(docker compose -f "$HERE/docker-compose.yml")
# PUBLIC_HOST (+ BASE_PATH) also serves the app on a shared domain, e.g. https://shimonr.com/tasker/.
if grep -q '^PUBLIC_HOST=.' "$ENV_FILE"; then COMPOSE+=(-f "$HERE/docker-compose.public.yml"); fi

echo "==> Building and starting tasker-$ENV_NAME"
"${COMPOSE[@]}" --env-file "$ENV_FILE" up -d --build --remove-orphans --wait --wait-timeout 300

echo "==> Health check"
docker exec "tasker-$ENV_NAME-web-1" wget -qO- http://127.0.0.1/api/health
echo

# The host is shared: remove only dangling images built by this project, never other apps' images.
docker image prune -f --filter "label=com.docker.compose.project=tasker-$ENV_NAME" >/dev/null
echo "==> tasker-$ENV_NAME is up"
