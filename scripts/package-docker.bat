@echo off
rem Упаковка десктопа FinFlow для Linux в контейнере (deploy/Dockerfile.desktop):
rem .deb и AppImage выгружаются из образа в локальный каталог.
rem Использование: scripts\package-docker.bat [каталог вывода] (по умолчанию target\desktop-linux)
rem Требует Docker с BuildKit (docker build --output).
setlocal
cd /d "%~dp0.."
if "%~1"=="" (set "OUT=target\desktop-linux") else (set "OUT=%~1")
if not exist "%OUT%" mkdir "%OUT%"
echo === docker build: deploy/Dockerfile.desktop -^> %OUT% ===
docker build -f deploy/Dockerfile.desktop --target artifacts --output "type=local,dest=%OUT%" . || exit /b 1
echo OK package-docker finished: %OUT%
exit /b 0
