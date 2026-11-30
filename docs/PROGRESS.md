# Журнал прогресса

Живой документ. Записи в обратном порядке: свежие сверху. Обновляет координатор.

Записываются: сделанное с результатом проверок, решения и их причины, известные проблемы.
Порядок задач и статусы — `docs/TASKS.md`.

## 2026-11-30 — R1 (начало): база, миграции, правила проводок, журнал

### Сделано

1. Контракт `agent-ctx/R1-CORE-CONTRACT.md`.
2. Четыре прежние миграции перенесены в `migrations/` без изменений.
3. `finflow-core::db`: подключение SQLite (WAL, внешние ключи, пул из одного соединения), мигратор
   с журналом `_finflow_migrations` и контрольной суммой, распознавание `_prisma_migrations`.
   Миграции выполняются без обёртки-транзакции: внутри них переключается `PRAGMA foreign_keys`.
4. `finflow-core::postings`: правила `build_postings`, `negate_postings`, `postings_balance`, `effect_on`,
   `touched_accounts` с текстами ошибок legacy.
5. `finflow-core::ledger`: `write_ledger_entry`, `record_operation`, `reverse_operation`, `touches_money`,
   `ledger_sum`, системные счета плана счетов, `refresh_account_balances`, `ledger_integrity`.
6. Сервер: команды `migrate` и `check` (`FINFLOW_DB_PATH`, по умолчанию `<DATA_DIR>/db/finflow.db`).

### Проверено

- `scripts\test.bat`: 32 теста, clippy и fmt чистые.
- `finflow-server check` на копии резервной копии реальной базы (оригинал не открывался):
  применено миграций 0, распознано по журналу Prisma 4; счетов 4, записей журнала 91, проводок 182;
  записей, не сходящихся в ноль, — 0; счетов с расхождением остатка — 0.

### Найдено по пути

- SQLite (`libsqlite3-sys`, bundled) собирается компилятором MinGW, который уже есть на машине.
- `Transaction` — зарезервированное слово SQLite: в запросах имя таблицы берётся в кавычки.
- Пул из одного соединения: удержание соединения и последующий `pool.begin()` в том же тесте приводят
  к ожиданию — соединение нужно освобождать до начала транзакции.

### Осталось в R1

- `rebuild_ledger` (пересборка журнала пользователя после массовой замены данных).
- Модели строк и новая миграция с добавлениями для синхронизации и чеков (`docs/02-data-model.md`, раздел 4).

## 2026-11-30 — R0 начат: workspace, сервер, образ Docker

### Сделано

1. Контракт `agent-ctx/R0-TOOLS-CONTRACT.md`.
2. Cargo workspace: `finflow-core` (`Kopecks`), `finflow-app` (`Principal`, `Role`, `AppError`),
   `finflow-ai` (интерфейсы `ChatBackend`, `OcrEngine`), `finflow-server` (axum: `GET /api/health`,
   `POST /api/data` с `healthCheck`, статика `web/` с отдачей `index.html`, команды `serve`, `version`, `healthcheck`).
3. `scripts\test.bat` и `scripts\build.bat` (+ `.sh`): бэкап → fmt, clippy `-D warnings`, тесты → release-сборка.
4. `deploy/Dockerfile` (rust:1-slim → debian:bookworm-slim, пользователь `finflow`), `.dockerignore`.

### Проверено

- `scripts\test.bat`: 12 тестов проходят, clippy и fmt без замечаний.
- `scripts\build.bat`: release-сборка, `finflow-server.exe` 1,4 МБ.
- Сервер на тестовом порту: `/api/health` → `{"ok":true,"version":"0.1.0"}`; неизвестное действие → `400`
  с текстом «Неизвестное действие: …» в UTF-8.
- Образ `finflow-server:r0`: 129 МБ, работает от `uid=10001(finflow)`, в `/data` и `/srv/web` пусто,
  файлов `*.db` и `.env*` в образе нет, `finflow-server healthcheck` внутри контейнера выходит с кодом 0.

### Найдено по пути

- На машине есть `gcc` из MinGW (WinLibs UCRT, установлен через winget). Для сборки SQLite в составе ядра
  этого достаточно, поэтому R1 и R2 не ждут VS Build Tools. MSVC нужен только для Tauri (R5) и Android (R9).
- В установленной версии tower-http (0.6.11) нет `call_fallback_on_io_error`; при отсутствующем каталоге
  статики сервер отдаёт 404, а не заглушку. Заглушка показывается, только если каталог есть без `index.html`.
- axum 0.8 не позволяет встраивать сервис в корень (`nest_service("/")`) — используется `fallback_service`.

### Решение по правилу денег

`Kopecks::from_major` округляет дробную копейку, как `toMinor` в legacy, а не отвергает её. Отвергается
только нечисловое значение; дробная копейка — ошибка лишь в `from_minor_exact`.

## 2026-11-30 — этап Д0 начат: репозиторий, легаси, контракт, первые документы

### Решения владельца (30.11.2026)

- Приложение переписывается на Rust + Tauri. Rune отклонён: фреймворк до-релизный.
- Интерфейс на React остаётся и переносится с Next.js на Vite.
- Приложения самостоятельные (своя база, работа без сети); сервер необязателен — через него идёт
  синхронизация, он же показывает веб-версию. Это уточнение более раннего выбора «тонкий клиент».
- Сервер — только контейнер: Docker и Kubernetes. Служба Windows и systemd исключены.
- Android — на Tauri mobile, вместо React Native.
- Платформы: Windows, Linux, Android.
- Локальный OCR (OCRia-nano-1 как кандидат), QR-коды чеков, необязательная лёгкая LLM со скачиванием моделей.
- Проект живёт в чистой истории на пустом `github.com/suzcuaru/FinStat`; прежнее приложение — в папке `legacy/`.
- Документация обязательна; ведутся журнал прогресса и задачи с чекпоинтами; работа — по контрактам;
  перед правками кода — бэкап.

### Сделано

1. Прежний worktree (`C:\Users\Suzuc\.zcode\worktrees\1af1\FinFlow`): копия базы
   `backups/custom-20261130-185405.db`; Э3 (Docker) и Э4 (резервные копии) закоммичены локально — `0256beb`.
2. `FinStat` клонирован с GitHub в `C:\Users\Suzuc\Documents\vs_code\FinStat`.
3. Прежнее приложение перенесено в `legacy/`: 359 файлов, 10 МБ. Без базы, `.env`, резервных копий, `upload/`, `download/`.
   Прежние скиллы и агенты — в `legacy/agent-setup/`.
4. Скрипт бэкапа `scripts/backup.ts` (+ `.bat`, `.sh`): архив кода и копия базы через `VACUUM INTO` с проверкой целостности.
5. Контракт этапа `agent-ctx/D0-DOCS-CONTRACT.md` со всеми решениями по дизайну; шаблоны в `templates/`.
6. `docs/CONTRACTS.md` — система контрактов.
7. Документы координатора: `00-overview`, `01-architecture`, `05-sync`, `08-receipts-qr-ocr`, `09-local-ai`, `13-build`.
8. Агенты остановлены лимитом, поэтому ещё пять документов написаны координатором по коду и разведке:
   `02-data-model`, `03-domain-rules`, `04-api-contract`, `06-security`, `10-backups`.
9. Настройка агентов: `AGENTS.md`; скиллы `finflow-backup-safety`, `finflow-contracts`, `finflow-rust`, `finflow-web`,
   `finflow-ui-conventions` (перенесён), `finflow-docs`; агенты `finflow-rust`, `finflow-tauri`, `finflow-web`,
   `finflow-qa`, `finflow-writer`.
10. MCP: `.zcode/config.json` с `context7` и `playwright`. Воркфлоу: `.github/workflows/ci.yml`.

### Проверено

- Бэкап: `scripts\backup.bat --db <копия базы>` → архив на 347 файлов (9,3 МБ), список читается `unzip -l`;
  копия базы: 16 таблиц, `integrity_check` = ok.
- В `legacy/` нет файлов `*.db`, `.env*`, `node_modules`.
- Коммит `0256beb` не содержит `.env`, баз и копий.

### Найдено по пути

- На машине владельца нет компоновщика MSVC (VS Build Tools не найден; единственный `link.exe` — утилита из Git).
  Без него Tauri не соберётся. Нужна установка — задача R0-1, требует согласия владельца.
- Rust 1.100.0 установлен с обоими toolchain; по умолчанию выбран GNU.
- `ANDROID_HOME` и `JAVA_HOME` заданы из другого проекта (`ZPUI_Mobail`); `NDK_HOME` не задан.
- OCRia-nano-1: формат ONNX, 60–75 МБ с рантаймом, Rust-библиотека `liteparse` (Apache 2.0). Кириллица в описании
  не названа. Лицензия весов ограничивает конкурирующие продукты парсинга документов.

### Известные проблемы

- Все шесть агентов этапа Д0 остановлены лимитом использования (сброс 01.12.2026 00:24). Не написаны документы
  задач C и D (`07`, `11`, `12`, `14`), не начат перенос `web/`, не выполнен поиск сторонних скиллов и MCP.
- Документы `02`, `03`, `04`, `06`, `10` сверены с кодом частично: журнал и правила проводок — по коду напрямую,
  остальное — по отчёту разведки. Нужна построчная сверка (Д0-6, Д0-7).
- MCP-серверы `context7` и `playwright` настроены, но их запуск не проверялся.
- Воркфлоу CI написано, ни разу не запускалось (нет отправки на GitHub).
- Перед публикацией на GitHub: проверить `legacy/worklog.md`, `legacy/agent-ctx/`, `legacy/reports/` на реальные суммы
  и названия счетов.
