@echo off
rem FinFlow: backup, then checks, then production build. Any failure stops the build.
rem   1. scripts\backup.bat  - database backup (skipped only if SKIP_BACKUP=1)
rem   2. scripts\test.bat    - lint, type check, unit tests (mandatory)
rem   3. bun run build       - Next.js production build
rem Output: .next\standalone (server.js) and .next\static
setlocal
pushd "%~dp0.."
if errorlevel 1 exit /b 1

if "%SKIP_BACKUP%"=="1" (
    echo [1/3] Backup SKIPPED (SKIP_BACKUP=1)
) else (
    echo [1/3] Backup
    call "%~dp0backup.bat"
    if errorlevel 1 goto failed
)

echo [2/3] Checks
call "%~dp0test.bat"
if errorlevel 1 goto failed

echo [3/3] Build
call bun run build
if errorlevel 1 goto failed

echo.
echo BUILD OK
popd
exit /b 0

:failed
echo.
echo BUILD STOPPED
popd
exit /b 1
