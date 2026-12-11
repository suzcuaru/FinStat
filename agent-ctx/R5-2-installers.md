# R5-2 — отчёт: установщики Windows и Linux

Дата: 11.12.2026 · Исполнитель: агент (скрипты и конфигурация, оборван на сетевой ошибке 04.12.2026),
координатор (завершение, сборка, проверка) · Контракт: `agent-ctx/R5-DESKTOP-CONTRACT.md` (раздел 3ж)

## Summary

Собраны установщик Windows (NSIS) и пакеты Linux (`.deb`, AppImage). Скрипты упаковки, значки и
параметры установщика написаны агентом и оборвались на сетевой ошибке до первой сборки; координатор
закончил: исправил конфигурацию и `Dockerfile.desktop`, собрал всё на закоммиченном коде, проверил
собранный exe запуском. Сами установщики не запускались.

## Files Modified

- `scripts/package.bat`, `scripts/package.sh` — упаковка на машине (Tauri CLI через `bunx`).
- `scripts/package-docker.bat`, `scripts/package-docker.sh`, `deploy/Dockerfile.desktop` — Linux-пакеты
  в контейнере, выгрузка через `docker build --output`.
- `src-tauri/tauri.conf.json` — цели (`nsis`, `deb`, `appimage`), значки, издатель, категория,
  описания, параметры NSIS.
- `src-tauri/icons/*.png` — временные значки.

## Key Changes

1. `tauri.conf.json`: `"category": "Office"` → `"Finance"` — Tauri CLI падал с «failed to build bundler
   settings: invalid category». Из описания убрана синхронизация с сервером — её ещё нет (R6).
2. `deploy/Dockerfile.desktop`: `COPY --from=${BUN_IMAGE}` → `COPY --from=web` (подстановка переменной
   в `--from` не поддерживается — сборка падала); `bunx` → `bun x` (в образ копируется только `bun`,
   `bunx` там нет — код 127).
3. Сборка на пользователе: `cargo build --release -p finflow-desktop --features custom-protocol`
   (R5-1b); упаковка — `bunx @tauri-apps/cli@2.12.6 build -b nsis --features custom-protocol`.

## Verification

Бэкап перед правками: `scripts\backup.bat` (`code-20261211-214511.zip`).

- Windows: `scripts\package.bat` — код 0. Результат
  `target\release\bundle\nsis\FinFlow_0.1.0_x64-setup.exe`, 4 766 639 байт (4,55 МиБ). Пересобран
  после приёмки R5-1c — в установщике кнопка импорта.
- Exe из этой сборки (`target\release\finflow-desktop.exe`, интерфейс встроен) запущен на машине:
  окно «FinFlow — Финансовый дашборд», первый экран регистрации с кнопкой «Импортировать из прежней
  версии» (снимок экрана). Каталог `%APPDATA%\FinFlow` содержит только пустую базу, созданную
  проверками 03.12.2026.
- Linux: `sh scripts/package-docker.sh` — код 0. Результат `target\desktop-linux\`:
  `FinFlow_0.1.0_amd64.deb` (6 303 342 байт) и `FinFlow_0.1.0_amd64.AppImage` (101 878 264 байт).
  Повторная сборка на закоммиченном дереве взялась из кэша BuildKit целиком — первый пакет собран
  из того же кода.
- Инструменты упаковки (NSIS 3.13, плагины, загрузчик WebView2) скачаны самим Tauri CLI в
  `%LOCALAPPDATA%\tauri`; других установок не было.

## Deviations from contract

- Отчёт написан координатором: агент оборвался на сетевой ошибке до его написания.
- Запуск собранного exe внутри контейнера не выполнялся (Linux на машине нет).

## Open questions

- Установщик не запускался: установку, ярлыки и удаление проверяет владелец на своей машине.
- Пакеты Linux не устанавливались и не запускались — проверена только сборка.
- Значок временный (однотонный); для Linux нужны значки PNG, для Windows — `.ico`.
- `webviewInstallMode` — по умолчанию Tauri (загрузчик WebView2 скачивается при установке, если
  WebView2 нет); для машины без сети понадобится автономный режим.
- Сборка Linux идёт в контейнере `rust:1-slim-bookworm` (Debian 12): полученный `.deb` рассчитан на
  системы с теми же или более новыми библиотеками.

## Status

готово — артефакты собраны; запуск установщиков — за владельцем.
