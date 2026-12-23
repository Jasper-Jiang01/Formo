#!/usr/bin/env bash
set -euo pipefail

# Online hot backup for Altera SQLite ledger (WAL-safe via sqlite3 .backup)
DB_PATH="${ALTERA_USAGE_DB:-runtime/altera-usage.sqlite}"
BACKUP_DIR="${ALTERA_BACKUP_DIR:-runtime/backups}"
RETENTION_DAYS="${ALTERA_BACKUP_RETENTION_DAYS:-14}"

if [[ ! -f "$DB_PATH" ]]; then
  echo "SQLite database not found: $DB_PATH" >&2
  exit 1
fi

mkdir -p "$BACKUP_DIR"
STAMP="$(date -u +%Y%m%d-%H%M%S)"
OUT_FILE="${BACKUP_DIR}/usage-${STAMP}.sqlite"

sqlite3 "$DB_PATH" ".timeout 5000" ".backup '${OUT_FILE}'"
gzip -f "$OUT_FILE"

# Prune backups older than retention window
find "$BACKUP_DIR" -type f -name 'usage-*.sqlite.gz' -mtime +"$RETENTION_DAYS" -delete
echo "Backup created: ${OUT_FILE}.gz"
