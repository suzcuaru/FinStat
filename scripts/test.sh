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
if [ -f web/package.json ]; then
  cd web
  echo "=== web: lint ==="; bun run lint
  echo "=== web: typecheck ==="; bun run typecheck
  echo "=== web: test ==="; bun run test
  cd ..
fi
echo "OK checks passed"
