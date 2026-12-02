# 13. Сборка и разработка

Назначение: что нужно установить, какими командами работать. Версия 2 · 2026-12-02 · статус: черновик.

## 1. Инструменты

| Инструмент | Зачем | На машине владельца (30.11.2026) |
|---|---|---|
| Rust (rustup, stable) | Workspace, Tauri | Установлен, 1.100.0. Toolchain MSVC есть, но по умолчанию выбран GNU |
| Минимальная версия Rust | `rust-version` в корневом `Cargo.toml` | **1.88** — её требует `suppaftp` 13.1 (отправка копий на FTP, R4). Проверено на 1.100 |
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
| Сторонние лицензии | `bun scripts/third-party.ts` — записывает `docs/THIRD-PARTY.md`; `--check` — сверяет с зависимостями | те же |

В Git Bash bat-файлы вызываются так: `cmd //c "scripts\\backup.bat"`.

Что делают сценарии (созданы в R0, дополнены в R4):
- `scripts\test`: `cargo fmt --all --check` → `cargo clippy --all-targets -- -D warnings` → `cargo test --all`;
  затем убирает временные каталоги и файлы проверок старше 10 минут (имена `finflow-<имя теста>-…` во
  временном каталоге); затем в `web/` — `bun run lint`, `typecheck`, `test`. Заканчивается `OK checks passed`.
- `scripts\build`: `scripts\backup` (пропускается только при `SKIP_BACKUP=1` — по просьбе владельца) →
  `scripts\test`; если проверки прошли — `cargo build --release` и `bun run build` в `web/`.
  Не собирает, если проверки не прошли.

## 4. Что делает бэкап

- Архив ZIP без сжатия всего проекта, кроме `.git`, `node_modules`, `target`, `dist`, `.next`, `out`,
  каталога `backups` в корне репозитория, баз `*.db`, секретов `.env*` и файлов больше 512 МБ.
  Имя: `backups/code/code-<ГГГГММДД-ЧЧММСС>.zip`.
- Каталоги с именем `backups` внутри исходников (`legacy/src/lib/finance/backups/`,
  `crates/finflow-app/src/backups/`) в архив попадают: до 02.12.2026 правило действовало на любом уровне,
  и модуль копий не попадал в архивы. То же правило исправлено в `.gitignore` (`/backups/`, `/data/`,
  `/models/` — только корень): из-за него git не замечал 18 эталонных файлов `legacy/`.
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
