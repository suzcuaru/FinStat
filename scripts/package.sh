#!/usr/bin/env sh
# Упаковка десктопа FinStat для Linux: .deb и AppImage через Tauri CLI (bunx).
# На Linux нужны зависимости Tauri (см. deploy/Dockerfile.desktop); на машине без
# Linux сборка идёт в контейнере — scripts/package-docker.sh.
# Использование: scripts/package.sh [--skip-web] [аргументы tauri build]
#   --skip-web — web/dist уже собран (используется в контейнере);
#   остальные аргументы передаются tauri build.
# Версия CLI закреплена по ветке крейта tauri (2.12.x, см. src-tauri/Cargo.toml);
# переопределяется переменной TAURI_CLI_VERSION.
# Результат: target/release/bundle/deb/*.deb, target/release/bundle/appimage/*.AppImage
set -eu
cd "$(dirname "$0")/.."
if [ -z "${TAURI_CLI_VERSION:-}" ]; then
  TAURI_CLI_VERSION=2.12.6
fi

if [ "${1:-}" = "--skip-web" ]; then
  shift
else
  # Интерфейс собирается заранее: Tauri встраивает web/dist в exe (custom-protocol)
  cd web
  echo "=== web: install ==="; bun install
  echo "=== web: build ==="; bun run build
  cd ..
fi

echo "=== tauri build -b deb appimage --features custom-protocol (CLI $TAURI_CLI_VERSION) ==="
bunx "@tauri-apps/cli@$TAURI_CLI_VERSION" build -b deb appimage --features custom-protocol "$@"
echo "OK package finished: target/release/bundle/"
