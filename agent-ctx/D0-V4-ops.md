# Д0-V4 — отчёт: построчная сверка `docs/12-testing.md` и `docs/14-release.md`

Дата: 03.12.2026 · Исполнитель: задача V4 этапа Д0 · Контракт: `agent-ctx/D0-DOCS-CONTRACT.md` (версия 2)

## Summary

Сверены построчно `docs/12-testing.md` (6 разделов, ~110 утверждений) и `docs/14-release.md`
(5 разделов, ~65 утверждений) с реальными файлами: `scripts/**`, `.github/workflows/ci.yml`,
`deploy/**`, расположением тестов в `crates/**` и `web/tests/**`, версиями пакетов и смежными
документами. Найдено и исправлено 15 расхождений в документе 12 и 9 в документе 14; самые
существенные — места хранения тестов (каталогов `crates/*/tests` не существует, web-тесты в
`web/tests/`), механизм HTTP-тестов (в процессе, не на порту), несуществующая переменная
`FINFLOW_TAG` и текущее расхождение версий workspace (0.1.0) и `web/package.json` (1.0.0).
Таблица приёмки этапов (12, раздел 4) дополнена столбцом фактического состояния со ссылками
на `docs/TASKS.md` и `docs/PROGRESS.md`. Код, скрипты, CI и `deploy/` не правились.

## Files Modified

- `docs/12-testing.md` — версия 2, дата 2026-12-03, статус «на проверке (сверен с файлами 03.12.2026)».
- `docs/14-release.md` — версия 2, дата 2026-12-03, статус «на проверке (сверен с файлами 03.12.2026)».
- `agent-ctx/D0-V4-ops.md` — этот отчёт (создан).

## Key Changes

### `docs/12-testing.md` (15 правок)

1. Шапка: «Версия 1 · 2026-12-01 · статус: черновик» → «Версия 2 · 2026-12-03 · статус: на проверке (сверен с файлами 03.12.2026)».
2. Таблица уровней, «Модульные тесты»: «где живёт: `crates/*/src/**` (`#[cfg(test)]`), `crates/*/tests`» → «`crates/*/src/**` (`#[cfg(test)]`)». Источник: каталогов `crates/*/tests` нет ни в одном пакете (осмотр `crates/**`).
3. Таблица уровней, «Интеграционные тесты»: «`crates/finflow-core/tests`, `crates/finflow-app/tests`» → «`crates/finflow-core/src` (`db.rs`, `ledger.rs`), `crates/finflow-app/src/**` (в том числе `backups/`)». Источник: `crates/finflow-core/src/db.rs:188`, `crates/finflow-core/src/ledger.rs:455`.
4. Таблица уровней, «HTTP-контрактные тесты»: «`crates/finflow-server/tests`» → «`crates/finflow-server/src/main.rs` (модуль `tests`)». Источник: `crates/finflow-server/src/main.rs:629`.
5. Таблица уровней, «Тесты паритета»: «`crates/finflow-server/tests` (новое решение)» → «отдельный стенд, не построен (новое решение; планируется)».
6. Таблица уровней, «Тесты интерфейса (web)»: «`web/src/**/*.test.ts`» → «`web/tests/**`». Источник: `web/package.json` (`"test": "bun test ./tests"`), `web/tests/finance-utils.test.ts`.
7. После таблицы уровней добавлен абзац: каталогов `crates/*/tests` нет; на 03.12.2026 — 97 тестов Rust (54 `finflow-app`, 26 `finflow-core`, 16 `finflow-server`, 1 `finflow-ai`) и 35 тестов интерфейса. Источник: подсчёт `#[test]`/`#[tokio::test]` по `crates/**` (26+54+16+1=97); `docs/PROGRESS.md`, запись от 02.12.2026.
8. 1.2, пункт 1: «каталог удаляется при завершении» → уточнено: тесты `db.rs` удаляют каталог сами (`crates/finflow-core/src/db.rs:265-291`), остальные убирает `scripts\test.bat` — каталоги старше 10 минут (`scripts/test.bat:21-22`, `scripts/test.sh:11-15`).
9. 1.2, пункт 2: «распознавание базы с `_prisma_migrations` (на копии, раздел 3)» → «без повторного применения (тест `prisma_migrated_database_is_adopted_without_reapplying`)». Источник: `crates/finflow-core/src/db.rs` (тесты `fresh_database_gets_all_migrations`, `second_run_applies_nothing`, `prisma_migrated_database_is_adopted_without_reapplying`, `legacy_database_without_journal_is_adopted`, `legacy_database_with_other_schema_is_rejected`).
10. 1.3 переписан: «Тест поднимает `finflow-server` на свободном порту с временным `DATA_DIR`» → «тесты собирают маршрутизатор axum в том же процессе и делают запросы через `tower` (`ServiceExt::oneshot`) на временной базе; отдельный процесс и порт не нужны»; вместо заявленных «статусов 401, 403, 409» — фактический перечень покрытого (health 200 + version, 401 «Требуется вход», полный цикл первого пользователя, 429 после 10 неудач, изоляция второго пользователя, демо-данные, действия копий: создание, список, скачивание, восстановление, неверная копия, только администратору → 403, настройки без утечки пароля, удаление); сценарий `409` при совпадении идентификатора помечен «тестом пока не покрыт — появится с проверкой идентификаторов (R6)». Источник: `crates/finflow-server/src/main.rs:629-` (тесты), `grep 409/CONFLICT` по `crates/**` — только «Это имя уже занято» (`crates/finflow-app/src/actions.rs:1031`); контракт — `docs/04-api-contract.md:183`.
11. 1.5: «`bun test`, `bun run lint`, `bun run typecheck`» → «`bun run lint`, `bun run typecheck`, `bun run test` (последний — `bun test ./tests`)» + «сейчас в `web/tests/` — `finance-utils.test.ts` (логика `web/src/lib/finance/utils`)». Источник: `web/package.json`, `web/tests/finance-utils.test.ts`.
12. Раздел 3: «командой `admin set-password` после её реализации, до того — сценарием регистрации» → «командой `admin set-password` (реализована в R2 — `docs/TASKS.md`, R2-6)».
13. Раздел 4: к таблице приёмки добавлен столбец «Состояние на 03.12.2026»: R0 — частично (каркас, сервер, образ готовы; разведки R0-4–R0-6 не начаты), R1 — готово (`check` на копии 0 и 0), R2 — серверная часть готова (46 из 57 действий; ai-маршруты 404, R2-7c), R3 — образ и compose проверены, Kubernetes не применялись (R3-3), профиль `https` не запускался, R4 — готово и проверено (R4-1–R4-7), открыт R4-8, R5 — заблокирован R0-1 (R5-0 найден по пути), R6–R10 — не начаты; каждая строка со ссылкой на `docs/TASKS.md` и `docs/PROGRESS.md`. После таблицы уточнён критерий Д0: интерфейс проверен (Д0-10), сверка `07`/`12`/`14`/`02` — в работе (Д0-15), владелец ещё не просмотрел.
14. Раздел 5, правило 1: «`scripts\build.bat` сначала запускает `scripts\test.bat` и не собирает, если проверки не прошли» → добавлены «сначала делает бэкап (пропускается только при `SKIP_BACKUP=1` — по просьбе владельца)» и состав сборки «`cargo build --release` и `bun run build` в `web/`». Источник: `scripts/build.bat:5-18`.
15. Раздел 6: «содержит только Rust, web и docs» → «содержит три задачи: Rust, web, docs» (`.github/workflows/ci.yml`); добавлен открытый вопрос: сценарий `409` не покрыт HTTP-тестом — добавить вместе с проверкой идентификаторов (R6).

### `docs/14-release.md` (9 правок)

1. Шапка: «Версия 1 · 2026-12-01 · статус: черновик» → «Версия 2 · 2026-12-03 · статус: на проверке (сверен с файлами 03.12.2026)».
2. Раздел 1: добавлено «— в `legacy/package.json` сам `electron-updater` не установлен» (подтверждает «до релиза дело не дошло»). Источник: `legacy/package.json` (нет `electron-updater` ни в dependencies, ни в devDependencies).
3. 2.1: «Единый источник версии — корневой `Cargo.toml` workspace» → дополнено фактом: `[workspace.package] version = "0.1.0"`, пакеты через `version.workspace = true`, команды — `crates/finflow-server/src/main.rs`; «Версии `web/package.json` и `src-tauri/tauri.conf.json` должны совпадать» → добавлено фактическое состояние: workspace — `0.1.0`, `web/package.json` — `1.0.0`, `src-tauri/` появится в R5. Источник: `Cargo.toml:5`, `crates/*/Cargo.toml:3` (`version.workspace = true`), `web/package.json:4`, `crates/finflow-server/src/main.rs:52` (команда `version`) и `:372` (`{ ok: true, version }`).
4. 2.2, «Рабочие сборки»: «команды Tauri после успешных проверок» → «(Tauri — с R5)».
5. 2.3: добавлено вступление «Десктоп и Android появятся с R5 и R9 — каталога `src-tauri/` в репозитории пока нет; реализован только серверный контур» (`src-tauri/` отсутствует).
6. 2.3.4: «Образ публикуется под тегами `X.Y.Z` и `latest`» → «целевое решение; реестра образов пока нет»; «образ для compose можно собирать локально (`FINFLOW_TAG=local`)» → «Compose собирает образ сам: `image: finflow-server:local` со сборкой из корня репозитория, запуск — `docker compose -f deploy/docker-compose.yml up -d --build`. Переменной `FINFLOW_TAG` нет»; добавлена строка «Состояние»: три стадии `deploy/Dockerfile`, `HEALTHCHECK` через `finflow-server healthcheck`, образ проверен на коде R4 (145 МБ), на финальном коде не пересобран (R4-8). Источник: `deploy/docker-compose.yml:9-12`, `grep FINFLOW_TAG` по репозиторию — только сам документ; `deploy/Dockerfile:43-46`; `docs/PROGRESS.md` (02.12.2026).
7. 2.4: «(раздел 2.6)» → «(раздел 4)» — раздела 2.6 в документе нет, про updater идёт речь в разделе 4.
8. Раздел 3, пункт 4: «`src-tauri/tauri.conf.json`» → «(появится в R5)».
9. Раздел 5: к первому вопросу добавлено фактическое расхождение версий; добавлены вопросы «Лицензия FinFlow: в `Cargo.toml` указано `license = "MIT"`, файла `LICENSE` нет (`docs/THIRD-PARTY.md`, раздел 9)» и «реестра образов Docker тоже нет» (уточнение вопроса о публикации).

## Verification

Бэкап перед правками: `cmd //c "scripts\\backup.bat"` → `OK code -> backups\code\code-20261203-085536.zip (541 files, 11596 KB)`.

Сверено по разделам (все утверждения проверены по источникам, правки перечислены выше):

- Документ 12, раздел 1 (уровни проверки): 9 строк таблицы и 9 подразделов — места тестов исправлены по фактическому дереву `crates/**` и `web/tests/**`; перечень legacy-тестов 1.1 подтверждён (`legacy/tests/`: 11 файлов, все названные существуют, включая 5 `backup-*.test.ts`); TabId с 7 вкладками — `legacy/src/components/finance/layout/app-layout.tsx:53`.
- Документ 12, раздел 2 (инструменты): команды и порядок `scripts/test.bat` (fmt → clippy → test → уборка 10 минут → web lint/typecheck/test при наличии `web/package.json`) и `scripts/build.bat` подтверждены по файлам; совпадают с `docs/13-build.md` (версия 2, сверен ранее).
- Документ 12, раздел 3: `VACUUM INTO` и `PRAGMA integrity_check` — `scripts/backup.ts:149,152`.
- Документ 12, раздел 4: критерии и источники — разделы существуют: `docs/05-sync.md` 5 и 10, `docs/08-receipts-qr-ocr.md` 9, `docs/00-overview.md` 6, `docs/09-local-ai.md` (скачивание с продолжением, `docs/09-local-ai.md:78`), `agent-ctx/R0-TOOLS-CONTRACT.md`, `agent-ctx/R1-CORE-CONTRACT.md`; состояния этапов внесены из `docs/TASKS.md` и `docs/PROGRESS.md`.
- Документ 12, разделы 5–6: `docs/CONTRACTS.md` («Жизненный цикл этапа», «Обязательные правила»), состав CI — три задачи (rust, web, docs; никогда не запускался — нет push, подтверждает `docs/TASKS.md` Д0-12).
- Документ 14, раздел 1: конфигурация electron-builder подтверждена по `legacy/package.json` (NSIS x64: `oneClick: false`, `allowToChangeInstallationDirectory: true`, язык 1049; portable; AppImage/deb/snap; dmg/zip; `extraResources` → `db/custom.db`).
- Документ 14, разделы 2–5: версии (`Cargo.toml`, `crates/*/Cargo.toml`, `web/package.json`, `finflow-server version`, `/api/health`), `deploy/Dockerfile`, `deploy/docker-compose.yml`, сценарий обновления/отката (`docs/11-deploy.md` 2.1, 2.9), чек-лист: `scripts/third-party.ts` (режим `--check`, `:435-443`), `web/src/fonts/LICENSE-Geist.txt` и `LICENSE-Geist-Mono.txt` существуют, в `docs/THIRD-PARTY.md` копилева нет.

Числа 97 тестов Rust (54/26/16/1) подтверждены собственным подсчётом атрибутов `#[test]`/`#[tokio::test]` по `crates/**`. Число 35 web-тестов взято из `docs/PROGRESS.md` (проверено координатором 02.12.2026); собственный грубый подсчёт вызовов `test(`/`it(` в `web/tests/finance-utils.test.ts` даёт 36 вхождений — разница на 1, скорее всего, формат вызова; тесты не запускал, значение из PROGRESS не менял.

Не сверено и почему:

- `legacy/reports/FinFlow-Roadmap.md` — источник «как есть» в шапках обоих документов и источник справочных критериев Э3/Э4/Э6/Э8/Э9. Папка `legacy/reports/` закрыта правилом «без реальных данных» — файл не читался; утверждения, источником которых служит только он (перечень этапов, «Готово, когда», планирование `electron-updater`), не перепроверялись.
- `legacy/agent-ctx/E3-E4-CONTRACT.md` (источник в шапке документа 12) — папка `legacy/agent-ctx/` закрыта тем же правилом; не читался.
- Раздел «Состояние на 02.12.2026» документа `docs/11-deploy.md` — по контракту 8.1 его ведёт координатор; не трогал и не сверял.
- Запуск тестов, сборок и контейнеров не выполнялся (по заданию: код не правится, сборка не нужна).
- `docs/06-security.md` — оба сверяемых документа на него не ссылаются, сверять было нечего.

## Deviations from contract

нет. Правились только `docs/12-testing.md`, `docs/14-release.md` и этот отчёт; бэкап выполнен до правок; код, `scripts/`, `.github/`, `deploy/` не менялись; коммиты не делались.

## Open questions

1. **Версии расходятся фактически:** workspace `0.1.0`, `web/package.json` `1.0.0` (`Cargo.toml:5`, `web/package.json:4`). Отражено в `14` 2.1 и в открытом вопросе; привести к одному значению до первого выпуска (решение — скрипт или чек-лист — за координатором/владельцем).
2. **Лицензия FinFlow:** в корневом `Cargo.toml` указано `license = "MIT"`, но файла `LICENSE` в репозитории нет, и `docs/THIRD-PARTY.md` (раздел 9) пишет «лицензия не выбрана». Противоречие манифеста и решения — вопрос владельцу (добавлено в `14` 5).
3. **Сценарий `409` при совпадении идентификатора** (`docs/04-api-contract.md:183`) не реализован в `crates/**` и не покрыт HTTP-тестом; в `docs/12-testing.md` помечен «планируется (R6)» — подтвердить этап, в котором реализуется проверка идентификаторов.
4. **R4-8** (известное): образ сервера не пересобран на финальном коде, Docker Desktop на паузе; отражено в `12` 4 и `14` 2.3.4. Напоминание из PROGRESS: заодно удалить временный образ `finflow-ftp-check`.
5. **CI** `.github/workflows/ci.yml` ни разу не запускался (нет push) — ошибок в нём не найдено; полная матрица из чек-листа выпуска (`14` 3, пункт 2) пока выполнима только локально.
6. Ошибок в `scripts/`, `.github/`, `deploy/` при сверке не обнаружено; `FINFLOW_TAG` был ошибкой только в документе 14 (исправлено на реальный механизм compose).

## Status

готово — оба документа сверены построчно с реальными файлами, правки внесены, шапки обновлены; ждёт проверки координатором.
