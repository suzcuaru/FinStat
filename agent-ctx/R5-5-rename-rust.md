# R5-5 — отчёт: переименование FinFlow → FinStat (Rust, контейнеры, скрипты)

Дата: 12.12.2026 · Исполнитель: координатор (агент не запускался — работа выполнена координатором по решению владельца «работай сам») · Контракт: `agent-ctx/R5-DESKTOP-CONTRACT.md` (версия 8, раздел 3л)

## Summary

Крейты, идентификаторы, переменные окружения, каталоги данных, файлы базы, журнал миграций, резервные копии, cookie, идентификатор Tauri и productName, контейнеры и скрипты переименованы в FinStat. Старые имена принимаются при первом запуске (правила 1–7 контракта): переменные с fallback и строкой в журнал, перенос каталога данных, тройка файлов базы, переименование журнала, копии обоих форматов, переименование секрета, профиль окна WebView2.

## Files Modified

- `Cargo.toml`, `Cargo.lock` — участники workspace `crates/finstat-*`.
- `crates/finflow-{core,app,ai,server}` → `crates/finstat-{core,app,ai,server}` (git mv); идентификаторы `finstat_*` во всех исходниках.
- `crates/finstat-app/src/compat.rs` (новый) — `env_var` (FINSTAT_* → FINFLOW_* fallback + строка в журнал), `migrate_data_dir`, `migrate_webview_profile`.
- `crates/finstat-core/src/db.rs` — `migrate_legacy_db_files` (тройка `finflow.db`+wal/shm → `finstat.db`+wal/shm до открытия), `rename_legacy_journal` (`_finflow_migrations` → `_finstat_migrations` до чтения).
- `crates/finstat-app/src/auth.rs` — cookie `finstat_session`.
- `crates/finstat-app/src/backups/mod.rs` — `BACKUP_FORMAT = "finstat-backup"`, `LEGACY_BACKUP_FORMAT = "finflow-backup"` (проверка принимает оба), имя файла `^(?:finflow|finstat)-…`.
- `crates/finstat-app/src/backups/secret.rs` — `FINSTAT_SECRET` через `compat::env_var`; `.finflow-secret` переименовывается в `.finstat-secret` при первом обращении.
- `crates/finstat-app/src/backups/scheduler.rs` — `FINSTAT_JOBS` через `compat::env_var`.
- `crates/finstat-app/src/backups/{schedule,settings,ftp,manifest}.rs` — имена файлов/путей `finstat-*`.
- `crates/finstat-server/src/main.rs` — `FINSTAT_WEB_DIR`, `FINSTAT_DB_PATH`, `FINSTAT_NEW_PASSWORD` через `compat::env_var`; база `finstat.db`; строки FinStat.
- `src-tauri/` — пакет `finstat-desktop`, бинарник, `tauri.conf.json` (`app.finstat.desktop`, productName `FinStat`), `data_root` через `compat::migrate_data_dir`, профиль окна через `compat::migrate_webview_profile`, заголовок «FinStat — Финансовый дашборд».
- `deploy/` — образ и сервис `finstat-server`/`finstat`, `finstat.yaml`, `FINSTAT_*` в compose/k8s/.env/Caddyfile, пользователь контейнера `finstat`.
- `scripts/` — префиксы временных каталогов `finstat-*`, `FINSTAT_DB_PATH`, `finstat-desktop` в сборке.
- `.gitignore` — комментарий о каталоге `crates/finstat-app/src/backups/`.

## Key Changes

1. **Переменные (правило 1).** `compat::env_var("FINSTAT_…")`: новая переменная приоритетна; если её нет, а есть `FINFLOW_…` с тем же суффиксом — берётся она и один раз в журнал (stderr) пишется «FINFLOW_… устарела, используйте FINSTAT_…». Применяется к `FINSTAT_WEB_DIR`, `FINSTAT_DB_PATH`, `FINSTAT_NEW_PASSWORD`, `FINSTAT_JOBS`, `FINSTAT_SECRET`, `FINSTAT_DESKTOP_DATA_DIR`.
2. **Каталог данных (правило 2).** `compat::migrate_data_dir`: если нового каталога нет, а старый есть — переименование (при неудаче — копирование с проверкой); если оба — используется новый, предупреждение в журнал. При каталоге из переменной окружения (отладочные сборки) перенос не выполняется.
3. **Файл базы (правило 3).** `connect()` перед открытием вызывает `migrate_legacy_db_files`: если `finstat.db` нет, а рядом есть `finflow.db` — переименовываются вместе `finflow.db`, `-wal`, `-shm` в `finstat.db`, `-wal`, `-shm`. Ошибка переименования — ошибка открытия (новая пустая база не создаётся).
4. **Журнал (правило 4).** `migrate()` до чтения вызывает `rename_legacy_journal`: `_finflow_migrations` → `_finstat_migrations`, если старая таблица есть, а новой нет.
5. **Копии (правило 5).** Проверка принимает форматы `finstat-backup` и `finflow-backup`; имя файла принимает оба префикса; `.finflow-secret` переименовывается в `.finstat-secret` при первом обращении (при неудаче читается старый файл).
6. **Профиль окна (правило 6, Windows).** `compat::migrate_webview_profile` до создания окна: `%LOCALAPPDATA%\app.finflow.desktop` → `app.finstat.desktop`; при ошибке — предупреждение в журнал и запуск с новым профилем.
7. **Cookie (правило 8).** `finstat_session`; старые сессии недействительны — вход заново (принято).
8. **Контейнеры (правило 9).** Имена образа/сервиса/ресурсов изменены; переход развёртывания описан в `deploy/kubernetes/README.md` и `docs/11-deploy.md` (том со старым именем нужно сохранить или перенести).

## Verification

- `cargo fmt --all`, `cargo clippy --all-targets -D warnings` — чисто; `cargo test --all` — 130 тестов зелёные (70 app, 31 core, 17 server, 11 desktop, 1 ai), включая новые тесты совместимости: перенос каталога данных (3), чтение старой переменной (2), перенос профиля окна (2), тройка файлов базы с WAL, переименование журнала, приём копии старого формата.
- Копия настоящей базы (временный каталог, удалён после проверок): `FINFLOW_DB_PATH` (старая переменная) →fallback срабатывает, строка в журнал; файл скопирован как `finflow.db`, сервер переименовал его в `finstat.db` (правило 3); `migrate` — 4 прежние миграции внесены в журнал без выполнения, 1 новая применена; `check` — 4 счёта, 91 записей журнала, 182 проводок, 0 несходящихся, 0 расхождений остатков. Вывод — только количества и статусы.
- `scripts/test.bat` — «OK checks passed».

## Deviations from contract

- «Журнал» для строк совместимости реализован как вывод в stderr (консольный журнал сервера/десктопа) — в проекте нет отдельного файла журнала; согласуется с существующим `TickLog` планировщика.
- Linux: место данных страницы WebView2 не выяснено (WebKitGTK хранит их в каталогах, путь не зафиксирован) — перенос профиля не выполняется; описано здесь по правилу 6.
- FTP-путь по умолчанию переименован в `/finstat-backups`; уже настроенные пользователем пути не затрагиваются (хранятся в базе).

## Open questions

- Владелец проверит перенос на своей машине: старый каталог `%APPDATA%\FinFlow` → `%APPDATA%\FinStat`, профиль окна, вход заново после переименования cookie.

## Status

готово — на проверке владельцем