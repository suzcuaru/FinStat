# 13. Сборка и разработка

Назначение: что нужно установить, какими командами работать. Версия 4 · 2026-12-11 · статус: черновик
(дополнено в R5-1a: каркас десктопа `src-tauri`, инструментарий GNU, компонента `custom-protocol`;
в R5-2: упаковка установщиков — `scripts/package*`).

## 1. Инструменты

| Инструмент | Зачем | На машине владельца (30.11.2026) |
|---|---|---|
| Rust (rustup, stable) | Workspace, Tauri | Установлен, 1.100.0. По умолчанию GNU (`x86_64-pc-windows-gnu`) — на нём собирается и Tauri |
| Минимальная версия Rust | `rust-version` в корневом `Cargo.toml` | **1.88** — её требует `suppaftp` 13.1 (отправка копий на FTP, R4). У крейта `finstat-desktop` своя — **1.90** (требование Tauri 2.12). Проверено на 1.100 |
| Компоновщик MSVC (VS Build Tools, «Разработка классических приложений на C++») | Не требуется: Windows и Tauri собираются на GNU | **Не установлен и не нужен** — решение владельца 03.12.2026 (R0-1 закрыт), Windows SDK не ставится |
| Bun | `web/`: установка, тесты, сборка; скрипты бэкапа | 1.4.2 |
| Node.js | Tauri CLI и зависимости `web/` | 24.11.0 |
| Docker | Образ сервера, compose | 29.4.3 |
| WebView2 | Окно Tauri на Windows | Есть в Windows 11 |
| Android Studio, SDK, NDK, JDK 17 | R9: Android | `ANDROID_HOME` и `JAVA_HOME` заданы из другого проекта; `NDK_HOME` не задан — проверить в R0 |
| `cargo-ndk`, цели Rust для Android | R9 | Не проверено |

`rust-toolchain.toml` закрепляет канал `stable` и компоненты `rustfmt`, `clippy`. На Windows сборка идёт
на установленном по умолчанию GNU-инструментарии, переключать toolchain не нужно.

### 1.1. Десктоп: крейт `finstat-desktop` (`src-tauri/`)

- Член workspace; версия и лицензия наследуются от workspace, минимум Rust свой — 1.90. Ветки Tauri
  закреплены по этому минимуму: tauri `>=2.12, <2.13`, tauri-plugin-dialog `2.8.x`, tauri-build `2.7.x`.
- Конфигурация `tauri.conf.json`: `frontendDist` — `../web/dist` (интерфейс собирается в `web/` заранее);
  `devUrl` — `http://localhost:5173` для разработки (`bun run dev` в `web/`); окно создаётся кодом
  после проверок базы (`app.windows` пуст).
- **Компонента `custom-protocol`.** Интерфейс встраивается в exe только с ней; release-exe, собранный
  без неё, открывает dev-адрес и без запущенного Vite не работает. Сборка на пользователе:
  `cargo build --release -p finstat-desktop --features custom-protocol`. Отладочная сборка —
  `cargo build -p finstat-desktop`.
- Запуск: `target\release\finstat-desktop.exe` (или `target\debug\...` для отладочной). Значок приложения
  — временный, набор по умолчанию (`src-tauri/icons/`: `icon.ico`, `32x32.png`, `128x128.png`,
  `128x128@2x.png`, `icon.png`); настоящий выберет владелец (R5-2).
- Особенность GNU-сборок: MinGW вшивает в каждый exe свой манифест (`default-manifest.o`), который
  конфликтует с манифестом Tauri (Common-Controls v6). В R5-1a это обходилось правкой файла
  инструментария вне репозитория. Постоянное решение (R5-1b): в `src-tauri/build.rs` для bins и tests
  на `windows-gnu` передаётся `-B<src-tauri/mingw-manifest>` — пустой `default-manifest.o` из этого
  каталога затеняет системный, в exe попадает только манифест Tauri. Инструментарий не трогается;
  файл возвращён на место.

## 2. Обязательные правила

1. **Перед правками кода — резервная копия:** `scripts\backup.bat` (Windows) или `scripts/backup.sh`.
   Архив кода — в `backups/code/`, копия базы (если задана) — в `backups/db/`, хранение 7 дней
   (`BACKUP_KEEP_DAYS`, `0` — не удалять). База задаётся `--db <путь>` или `FINSTAT_DB_PATH`.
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
| Десктоп: отладочная сборка | `cargo build -p finstat-desktop` | те же |
| Десктоп: сборка для работы | `cargo build --release -p finstat-desktop --features custom-protocol` | те же |
| Десктоп: упаковка Windows (NSIS) | `scripts\package.bat` | `scripts/package.sh` |
| Десктоп: упаковка Linux в контейнере | `scripts\package-docker.bat` | `scripts/package-docker.sh` |
| Интерфейс: установка | `bun install` в `web/` | те же |
| Интерфейс: разработка | `bun run dev` | `bun run dev` |
| Интерфейс: проверки | `bun run lint`, `bun run typecheck`, `bun run test` | те же |
| Интерфейс: сборка | `bun run build` | `bun run build` |
| Сторонние лицензии | `bun scripts/third-party.ts` — записывает `docs/THIRD-PARTY.md`; `--check` — сверяет с зависимостями | те же |

В Git Bash bat-файлы вызываются так: `cmd //c "scripts\\backup.bat"`.

Что делают сценарии (созданы в R0, дополнены в R4 и R5-1a):
- `scripts\test`: `cargo fmt --all --check` → `cargo clippy --all-targets -- -D warnings` → `cargo test --all`
  (тесты десктопа из `src-tauri/tests/ipc.rs` входят в workspace); затем убирает временные каталоги и файлы
  проверок старше 10 минут (имена `finstat-<имя теста>-…` во временном каталоге, включая
  `finstat-startup-test-*`, `finstat-desktop-ipc-test-*` и `finstat-import-test-*`); затем в `web/` —
  `bun run lint`, `typecheck`, `test`. Заканчивается `OK checks passed`.
- `scripts\build`: `scripts\backup` (пропускается только при `SKIP_BACKUP=1` — по просьбе владельца) →
  `scripts\test`; если проверки прошли — `cargo build --release` и `bun run build` в `web/`.
  Не собирает, если проверки не прошли. Шаг сборки десктопа с компонентой `custom-protocol`
  добавлен в R5-1b.

### 3.1. Упаковка установщиков (R5-2)

Упаковка — отдельная команда после `scripts\build` (скрипты сборки упаковку не выполняют). Интерфейс
собирается заранее (`bun install` и `bun run build` в `web/`): Tauri встраивает `web/dist` в exe
(компонента `custom-protocol`).

- **Windows (NSIS):** `scripts\package.bat` (в Git Bash — `cmd //c "scripts\\package.bat"`); на Linux
  тот же путь — `scripts/package.sh`. Скрипт вызывает `bunx @tauri-apps/cli@<версия> build -b nsis
  --features custom-protocol`; результат — `target\release\bundle\nsis\FinStat_0.1.0_x64-setup.exe`.
- **Linux (deb и AppImage):** на машине с Linux — `scripts/package.sh` (цели `deb` и `appimage`,
  результат в `target/release/bundle/`); на Windows-машине — в контейнере:
  `scripts\package-docker.bat` или `scripts/package-docker.sh` собирает образ из
  `deploy/Dockerfile.desktop` и выгружает артефакты через `docker build --output` в
  `target\desktop-linux\`: `FinStat_0.1.0_amd64.deb` и `FinStat_0.1.0_amd64.AppImage`.
- **Tauri CLI.** Вызывается через `bunx`, версия закреплена переменной `TAURI_CLI_VERSION`
  (по умолчанию `2.12.6` — ветка крейта `tauri` `>=2.12, <2.13`; переопределяется переменной
  окружения). Инструменты упаковки (NSIS, плагины, загрузчик WebView2; для AppImage — linuxdeploy)
  Tauri CLI скачивает сам в свой каталог кэша (`%LOCALAPPDATA%\tauri` на Windows); отдельно ничего
  устанавливать не нужно. В контейнере `deploy/Dockerfile.desktop` версия CLI задаётся аргументом
  `TAURI_CLI_VERSION` (тот же умолчанию) и вызывается `bun x "@tauri-apps/cli@..."`.
- Значок установщика — временный (раздел 1.1); параметры NSIS — `src-tauri/tauri.conf.json`
  (`docs/14-release.md`, раздел 2.3).

## 4. Что делает бэкап

- Архив ZIP без сжатия всего проекта, кроме `.git`, `node_modules`, `target`, `dist`, `.next`, `out`,
  каталога `backups` в корне репозитория, баз `*.db`, секретов `.env*` и файлов больше 512 МБ.
  Имя: `backups/code/code-<ГГГГММДД-ЧЧММСС>.zip`.
- Каталоги с именем `backups` внутри исходников (`legacy/src/lib/finance/backups/`,
  `crates/finstat-app/src/backups/`) в архив попадают: до 02.12.2026 правило действовало на любом уровне,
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

- Сборка десктопа в `scripts\build` теперь выполняется с `--features custom-protocol` (R5-1b).
- Нужно ли ставить cargo-ndk в R0 или только перед R9.
