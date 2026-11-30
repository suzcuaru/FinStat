# 13. Сборка и разработка

Назначение: что нужно установить, какими командами работать. Версия 1 · 2026-11-30 · статус: черновик.

## 1. Инструменты

| Инструмент | Зачем | На машине владельца (30.11.2026) |
|---|---|---|
| Rust (rustup, stable) | Workspace, Tauri | Установлен, 1.100.0. Toolchain MSVC есть, но по умолчанию выбран GNU |
| Компоновщик MSVC (VS Build Tools, «Разработка классических приложений на C++») | Сборка под Windows и Tauri | **Не найден** — установить в R0 |
| Bun | `web/`: установка, тесты, сборка; скрипты бэкапа | 1.4.2 |
| Node.js | Tauri CLI и зависимости `web/` | 24.11.0 |
| Docker | Образ сервера, compose | 29.4.3 |
| WebView2 | Окно Tauri на Windows | Есть в Windows 11 |
| Android Studio, SDK, NDK, JDK 17 | R9: Android | `ANDROID_HOME` и `JAVA_HOME` заданы из другого проекта; `NDK_HOME` не задан — проверить в R0 |
| `cargo-ndk`, цели Rust для Android | R9 | Не проверено |

`rust-toolchain.toml` закрепляет канал `stable` и компоненты `rustfmt`, `clippy`. На Windows перед сборкой
Tauri toolchain MSVC выбирается командой `rustup default stable-x86_64-pc-windows-msvc`.

## 2. Обязательные правила

1. **Перед правками кода — резервная копия:** `scripts\backup.bat` (Windows) или `scripts/backup.sh`.
   Архив кода — в `backups/code/`, копия базы (если задана) — в `backups/db/`, хранение 7 дней
   (`BACKUP_KEEP_DAYS`, `0` — не удалять). База задаётся `--db <путь>` или `FINFLOW_DB_PATH`.
2. **Сборка — только через скрипт:** `scripts\build.bat` или `scripts/build.sh`: бэкап → проверки → сборка.
   Скрипт не собирает, если проверки не прошли.
3. **Тесты — перед каждой сборкой** и после каждой задачи.
4. Коммиты — локальные. Отправка на GitHub — только с отдельного разрешения владельца.

## 3. Команды

| Что | Windows | Linux |
|---|---|---|
| Бэкап | `scripts\backup.bat [--db путь]` | `scripts/backup.sh [--db путь]` |
| Проверки | `scripts\test.bat` | `scripts/test.sh` |
| Сборка | `scripts\build.bat` | `scripts/build.sh` |
| Проверки Rust | `cargo fmt --check`, `cargo clippy -D warnings`, `cargo test` | те же |
| Интерфейс: установка | `bun install` в `web/` | те же |
| Интерфейс: разработка | `bun run dev` | `bun run dev` |
| Интерфейс: проверки | `bun run lint`, `bun run typecheck`, `bun run test` | те же |
| Интерфейс: сборка | `bun run build` | `bun run build` |

В Git Bash bat-файлы вызываются так: `cmd //c "scripts\\backup.bat"`.

`scripts\test` и `scripts\build` создаются в R0 вместе с Cargo workspace. До этого проверки — команды из таблицы.

## 4. Что делает бэкап

- Архив ZIP без сжатия всего проекта, кроме `.git`, `node_modules`, `target`, `dist`, `.next`, `backups`,
  баз `*.db`, секретов `.env*` и файлов больше 512 МБ. Имя: `backups/code/code-<ГГГГММДД-ЧЧММСС>.zip`.
- База копируется командой `VACUUM INTO` через открытие только для чтения; копия проверяется `PRAGMA integrity_check`.
- Сценарий на Bun: `scripts/backup.ts`; `.bat` и `.sh` — обёртки.

## 5. Порядок работы

1. Прочитать задачу в `docs/TASKS.md` и контракт этапа в `agent-ctx/`.
2. `scripts\backup.bat`.
3. Правки — только в файлах своей задачи.
4. `scripts\test.bat`.
5. Отчёт в `agent-ctx/`, чекпоинты и журнал обновляет координатор.

## 6. Открытые вопросы

- Автоматический выбор toolchain MSVC на Windows без изменения настройки пользователя целиком.
- Нужно ли ставить cargo-ndk в R0 или только перед R9.
