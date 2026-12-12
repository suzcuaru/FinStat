#!/usr/bin/env sh
# Проверки FinStat: Rust (fmt, clippy, test), затем интерфейс (lint, типы, тесты), если web/ собран.
set -eu
cd "$(dirname "$0")/.."
echo "=== cargo fmt --check ==="
cargo fmt --all --check
echo "=== cargo clippy ==="
cargo clippy --all-targets -- -D warnings
echo "=== cargo test ==="
cargo test --all
# Уборка за проверками: их временные каталоги и файлы старше 10 минут (те же имена, что в test.bat).
find "${TMPDIR:-/tmp}" -maxdepth 1 \( -name 'finstat-server-test-*' -o -name 'finstat-server-spa-*' \
  -o -name 'finstat-scheduler-*' -o -name 'finstat-backup-settings-*' -o -name 'finstat-secret-*' \
  -o -name 'finstat-manifest-*' -o -name 'finstat-ftp-*' -o -name 'finstat-ledger-test-*' \
  -o -name 'finstat-core-test-*' -o -name 'finstat-startup-test-*' \
  -o -name 'finstat-import-test-*' -o -name 'finstat-desktop-ipc-test-*' \) -mmin +10 -exec rm -rf {} + 2>/dev/null || true
if [ -f web/package.json ]; then
  cd web
  echo "=== web: lint ==="; bun run lint
  echo "=== web: typecheck ==="; bun run typecheck
  echo "=== web: test ==="; bun run test
  cd ..
fi
echo "OK checks passed"
