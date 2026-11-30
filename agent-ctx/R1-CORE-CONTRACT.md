# R1 — контракт: ядро

Версия 1 · 30.11.2026 · Координатор: основная сессия · Статус: в работе

Основание — `docs/02-data-model.md`, `docs/03-domain-rules.md` (раздел 1). Источник «как есть» —
`legacy/src/lib/finance/ledger-postings.ts`, `legacy/src/lib/finance/ledger.ts`, `legacy/prisma/migrations/`.

## 1. Цель

На Rust работают база данных (миграции, распознавание прежней базы) и журнал проводок с правилами legacy.
На копии реальной базы проверка целостности даёт ноль расхождений, остатки счетов не меняются.

## 2. Задачи и файлы

| Задача | Файлы | Результат |
|---|---|---|
| R1-1 | `migrations/**` (4 прежние миграции, без изменений), `crates/finflow-core/src/db.rs`, `migrate.rs` | Подключение к SQLite, миграции, `_finflow_migrations`, распознавание `_prisma_migrations` |
| R1-2 | `crates/finflow-core/src/postings.rs` | Правила проводок legacy с тестами |
| R1-3 | `crates/finflow-core/src/ledger.rs`, `models.rs` | Запись в журнал, сторно, пересчёт остатков, целостность, пересборка |
| R1-4 | `crates/finflow-core/tests/**` | Интеграционные тесты на временной базе и на копии реальной базы |

## 3. Решения

- Даты хранятся и читаются как текст в формате Prisma; типы строк — `String`.
- Журнал миграций: `CREATE TABLE IF NOT EXISTS _finflow_migrations (name TEXT PRIMARY KEY, checksum TEXT NOT NULL, applied_at TEXT NOT NULL)`.
  Контрольная сумма — SHA-256 файла. Применённая миграция с иной суммой — ошибка.
- Распознавание: если есть таблица `_prisma_migrations` и в ней строка с `finished_at NOT NULL` и тем же именем,
  миграция считается применённой. Проверяется на копии реальной базы, не на оригинале.
- Правила проводок и тексты ошибок — один в один из `ledger-postings.ts`.
- `Account.balance` пишется только в `refresh_account_balances`.

## 4. Готово, когда

- `scripts\test.bat` проходит; правила проводок покрыты тестами не слабее `legacy/tests/ledger-postings.test.ts`.
- На копии реальной базы: миграции не применяются повторно, `ledger_integrity` → 0 несходящихся записей и 0 расхождений остатков.
- Отчёт `agent-ctx/R1-core.md`.

## 5. Изменения контракта

| Версия | Дата | Что изменено |
|---|---|---|
| 1 | 30.11.2026 | Первая редакция |
