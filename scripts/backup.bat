@echo off
rem Резервная копия перед правками кода: архив кода и копия базы.
rem Использование: scripts\backup.bat [--db путь\к\базе.db]
rem Переменные: BACKUP_KEEP_DAYS (по умолчанию 7), FINFLOW_DB_PATH
cd /d "%~dp0.."
where bun >nul 2>nul
if errorlevel 1 (
  echo FAIL bun not found: install from https://bun.sh
  exit /b 2
)
bun scripts\backup.ts %*
exit /b %errorlevel%
