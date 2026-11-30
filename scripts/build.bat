@echo off
rem Сборка FinStat: бэкап -> проверки -> release-сборка сервера и сборка интерфейса.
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
)
echo OK build finished
exit /b 0
