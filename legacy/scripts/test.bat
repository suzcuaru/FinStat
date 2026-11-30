@echo off
rem FinFlow: lint, type check and unit tests. Stops at the first failure.
setlocal
pushd "%~dp0.."
if errorlevel 1 exit /b 1

where bun >nul 2>nul
if errorlevel 1 (
    echo ERROR bun is not installed or not in PATH.
    popd
    exit /b 1
)

echo [1/3] Lint
call bun run lint
if errorlevel 1 goto failed

echo [2/3] Type check
call bun run typecheck
if errorlevel 1 goto failed

echo [3/3] Unit tests
call bun test ./tests
if errorlevel 1 goto failed

echo.
echo ALL CHECKS PASSED
popd
exit /b 0

:failed
echo.
echo CHECKS FAILED
popd
exit /b 1
