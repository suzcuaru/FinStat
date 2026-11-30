#!/usr/bin/env sh
# Резервная копия перед правками кода: архив кода и копия базы.
# Использование: scripts/backup.sh [--db путь/к/базе.db]
# Переменные: BACKUP_KEEP_DAYS (по умолчанию 7), FINFLOW_DB_PATH
set -eu
cd "$(dirname "$0")/.."
exec bun scripts/backup.ts "$@"
