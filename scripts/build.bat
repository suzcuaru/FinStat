@echo off
rem Сборка FinStat: бэкап -> проверки -> release-сборка сервера и десктопа и сборка интерфейса.
rem Переменная SKIP_BACKUP=1 пропускает бэкап (только по просьбе владельца).
cd /d "%~dp0.."
if "%SKIP_BACKUP%"=="1" (
  echo === backup skipped by SKIP_BACKUP=1 ===
) else (
  call scripts\backup.bat || exit /b 1
)
call scripts\test.bat || exit /b 1
echo === cargo build --release ===
call cargo build --release || exit /b 1
if exist web\package.json (
  pushd web
  echo === web: build ===
  call bun run build || (popd & exit /b 1)
  popd
  rem Десктоп собирается после интерфейса: exe встраивает web\dist (custom-protocol)
  echo === cargo build --release -p finflow-desktop --features custom-protocol ===
  call cargo build --release -p finflow-desktop --features custom-protocol || exit /b 1
)
echo OK build finished
exit /b 0
