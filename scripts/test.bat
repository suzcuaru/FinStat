@echo off
rem Проверки FinStat: Rust (fmt, clippy, test), затем интерфейс (lint, типы, тесты), если web/ собран.
rem Сборка разрешена только после успешных проверок: scripts\build.bat вызывает этот сценарий.
cd /d "%~dp0.."
where bun >nul 2>nul
if errorlevel 1 (
  echo FAIL bun not found: install from https://bun.sh
  exit /b 2
)
where cargo >nul 2>nul
if errorlevel 1 (
  echo FAIL cargo not found: install Rust from https://rustup.rs
  exit /b 2
)
echo === cargo fmt --check ===
call cargo fmt --all --check || exit /b 1
echo === cargo clippy ===
call cargo clippy --all-targets -- -D warnings || exit /b 1
echo === cargo test ===
call cargo test --all || exit /b 1
rem Уборка за проверками: их временные каталоги и файлы старше 10 минут (каталоги свежих запусков не трогаются).
powershell -NoProfile -Command "Get-ChildItem -LiteralPath $env:TEMP | Where-Object { $_.Name -match '^finstat-(server-(test|spa)|scheduler|backup-settings|secret|manifest|ftp|ledger-test|core-test|startup-test|import-test|desktop-ipc-test)-' -and $_.LastWriteTime -lt (Get-Date).AddMinutes(-10) } | Remove-Item -Recurse -Force -ErrorAction SilentlyContinue"
if exist web\package.json (
  pushd web
  echo === web: lint ===
  call bun run lint || (popd & exit /b 1)
  echo === web: typecheck ===
  call bun run typecheck || (popd & exit /b 1)
  echo === web: test ===
  call bun run test || (popd & exit /b 1)
  popd
)
echo OK checks passed
exit /b 0
