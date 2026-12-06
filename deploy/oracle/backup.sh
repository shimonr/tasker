#!/usr/bin/env bash
# Dump one environment's database to $TASKER_ROOT/backups and keep the last $KEEP_DAYS days.
# Usage: backup.sh prod|qa   (bootstrap.sh schedules this nightly for prod)
set -euo pipefail
umask 077

ENV_NAME=${1:-prod}
ROOT=${TASKER_ROOT:-/opt/tasker}
KEEP_DAYS=${KEEP_DAYS:-14}
install -d -m 700 "$ROOT/backups"
chmod 700 "$ROOT/backups"
OUT="$ROOT/backups/$ENV_NAME-$(date -u +%Y%m%dT%H%M%SZ).sql.gz"
# Write to a temporary file first so a failed dump never replaces or looks like a good backup.
TMP=$(mktemp "$ROOT/backups/.$ENV_NAME-XXXXXX.tmp")
trap 'rm -f "$TMP"' EXIT

if ! docker exec "tasker-$ENV_NAME-db-1" pg_dump -U tasker --clean --if-exists --no-owner --no-privileges tasker | gzip >"$TMP" \
  || ! gzip -t "$TMP"; then
  echo "backup of $ENV_NAME failed: pg_dump error or corrupt dump" >&2
  exit 1
fi
mv "$TMP" "$OUT"
find "$ROOT/backups" -name "$ENV_NAME-*.sql.gz" -mtime "+$KEEP_DAYS" -delete
echo "$OUT"
