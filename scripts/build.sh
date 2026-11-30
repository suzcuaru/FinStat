#!/usr/bin/env sh
# Сборка FinStat: бэкап -> проверки -> release-сборка сервера и сборка интерфейса.
# SKIP_BACKUP=1 пропускает бэкап (только по просьбе владельца).
set -eu
cd "$(dirname "$0")/.."
if [ "${SKIP_BACKUP:-0}" = "1" ]; then
  echo "=== backup skipped by SKIP_BACKUP=1 ==="
else
  scripts/backup.sh
fi
scripts/test.sh
echo "=== cargo build --release ==="
cargo build --release
if [ -f web/package.json ]; then
  cd web
  echo "=== web: build ==="; bun run build
fi
echo "OK build finished"
