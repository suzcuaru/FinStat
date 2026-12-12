#!/usr/bin/env sh
# Упаковка десктопа FinStat для Linux в контейнере (deploy/Dockerfile.desktop):
# .deb и AppImage выгружаются из образа в локальный каталог.
# Использование: scripts/package-docker.sh [каталог вывода] (по умолчанию target/desktop-linux)
# Требует Docker с BuildKit (docker build --output).
set -eu
cd "$(dirname "$0")/.."
out="${1:-target/desktop-linux}"
mkdir -p "$out"
echo "=== docker build: deploy/Dockerfile.desktop -> $out ==="
docker build -f deploy/Dockerfile.desktop --target artifacts --output "type=local,dest=$out" .
echo "OK package-docker finished: $out"
