@echo off
rem Упаковка десктопа FinFlow: NSIS-установщик через Tauri CLI (bunx).
rem scripts\build.bat сборку не меняет; упаковка — отдельная команда.
rem Использование: scripts\package.bat [аргументы tauri build, например --verbose]
rem Версия CLI закреплена по ветке крейта tauri (2.12.x, см. src-tauri/Cargo.toml);
rem переопределяется переменной TAURI_CLI_VERSION.
rem Результат: target\release\bundle\nsis\*.exe
setlocal
cd /d "%~dp0.."
if "%TAURI_CLI_VERSION%"=="" set "TAURI_CLI_VERSION=2.12.6"

rem Интерфейс собирается заранее: Tauri встраивает web\dist в exe (custom-protocol)
pushd web
echo === web: install ===
call bun install || (popd & exit /b 1)
echo === web: build ===
call bun run build || (popd & exit /b 1)
popd

echo === tauri build -b nsis --features custom-protocol (CLI %TAURI_CLI_VERSION%) ===
call bunx @tauri-apps/cli@%TAURI_CLI_VERSION% build -b nsis --features custom-protocol %* || exit /b 1
echo OK package finished: target\release\bundle\nsis\
exit /b 0
