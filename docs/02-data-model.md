# 02. Модель данных

Назначение: схема базы, миграции и целевые добавления. Версия 5 · 2026-12-12 · статус: на проверке (сверен с кодом 03.12.2026; по R5-0 — принятие базы старого формата, журнал сразу после миграций; по R5-1c — принятие старого формата двух видов, раздел 4; по R5-5 — журнал `_finstat_migrations` и переименование старого журнала, раздел 4).
«Как есть» — по `legacy/prisma/schema.prisma`, `legacy/prisma/migrations/` и `legacy/src/lib/finance/ledger.ts`;
целевая миграция, журнал миграций и код ядра сверены с `migrations/`, `crates/finstat-core/src/` и
`crates/finstat-app/src/` 03.12.2026.

## 1. Общие положения

- СУБД — SQLite, один файл. Режим WAL, внешние ключи включены.
- Все данные пользователя имеют `userId`. Без владельца — только общие строки (раздел 4).
- Деньги: в строках пользователя — дробные (рубли, `Float` в legacy); в журнале — целые копейки (`INTEGER`).
- Дата-время в реальной базе хранится в двух видах: числом миллисекунд с 1970 года (строки, записанные
  Prisma) и текстом ISO (строки, записанные SQL-миграциями через `CURRENT_TIMESTAMP`). Код читает оба вида
  (`stored_date_ms` в `crates/finstat-core/src/ledger.rs`), пишет в формате Prisma (миллисекунды),
  наружу отдаёт строки ISO (`DateValue::to_iso` в `crates/finstat-app/src/ctx.rs`).
- JSON в текстовых колонках: `User.aiProviders`, `Setting.value`; новое — `ReceiptDraft.items`, `OutboxItem.action`.

## 2. Таблицы «как есть»

### Пользователи и сессии

| Таблица | Колонка | Тип | NULL | По умолчанию | Назначение |
|---|---|---|---|---|---|
| `User` | `id` | TEXT PK | нет | | Идентификатор |
| | `name` | TEXT UNIQUE | нет | | Имя входа, 2–40 символов |
| | `passwordHash` | TEXT | нет | | `scrypt$N$r$p$<соль>$<хеш>` или `legacy$…` |
| | `role` | TEXT | нет | `user` | `admin` \| `user` |
| | `onboardingCompleted` | BOOLEAN | нет | false | Введение показано |
| | `aiEnabled` | BOOLEAN | нет | false | AI-помощник включён |
| | `transactionPeriod` | TEXT | нет | `this-month` | Период по умолчанию |
| | `aiProviders` | TEXT | нет | `[]` | JSON: пользовательские AI-провайдеры (с ключами) |
| | `activeAiProvider` | TEXT | нет | `""` | Имя активного провайдера |
| | `createdAt`, `updatedAt` | DATETIME | нет | | |
| `Session` | `id` | TEXT PK | нет | | SHA-256 токена cookie |
| | `userId` | TEXT FK → User, CASCADE | нет | | |
| | `expiresAt`, `createdAt` | DATETIME | нет | | Срок 30 дней |

### Данные пользователя

| Таблица | Колонки | Связи |
|---|---|---|
| `Account` | `id` PK; `name`; `type` (`cash` \| `bank` \| `card` \| `savings` \| `investment` \| `credit`); `balance` Float, 0 — производное; `currency`, `RUB`; `color`, `#3b82f6`; `excludeFromBalance`, false; `creditLimit`, `interestRate`, `gracePeriodDays`, `paymentDueDay`, `minimumPayment` — NULL; `createdAt`, `updatedAt`; `userId` FK CASCADE | → User |
| `Category` | `id` PK; `name`; `type` (`income` \| `expense`); `icon`; `color`; `userId` FK CASCADE | → User |
| `Transaction` | `id` PK; `type` (`income` \| `expense` \| `transfer`); `amount` Float; `description`, `""`; `categoryId` FK → Category RESTRICT; `accountId` FK → Account CASCADE; `toAccountId` NULL FK → Account SET NULL; `date`; `createdAt`, `updatedAt`; `userId` FK CASCADE | → User, Category, Account |
| `Budget` | `id` PK; `categoryId` FK CASCADE; `amount` Float; `month` TEXT `yyyy-MM`; `userId` FK CASCADE | → User, Category |
| `Goal` | `id` PK; `name`; `targetAmount` Float; `currentAmount` Float, 0; `deadline` NULL; `color`, `#3b82f6`; `createdAt`, `updatedAt`; `userId` FK CASCADE | → User |
| `RecurringTransaction` | `id` PK; `type`; `amount` Float; `description`; `categoryId` FK RESTRICT; `accountId` FK CASCADE; `frequency` (`daily` \| `weekly` \| `monthly` \| `yearly`); `dayOfWeek`, `dayOfMonth` NULL; `startDate`; `endDate` NULL; `lastGenerated` NULL; `isActive`, true; `createdAt`, `updatedAt`; `userId` FK CASCADE | → User, Category, Account |
| `Setting` | `id` PK (cuid); `key`; `value` TEXT (JSON); `updatedAt`; `userId` NULL FK CASCADE | UNIQUE (`userId`, `key`); NULL — общий флаг |
| `Backup` | `id` PK (cuid); `data` TEXT (JSON прежнего формата); `createdAt`; `userId` FK CASCADE | → User; не используется с Э4 |

### Журнал

| Таблица | Колонки | Связи |
|---|---|---|
| `LedgerAccount` | `id` PK — совпадает с `Account.id` или `Category.id`; `kind` (`asset` \| `expense` \| `income` \| `equity`); `ownerType` (`account` \| `category` \| `system`); `currency`, `RUB`; `archived`, false; `createdAt`; `userId` NULL FK CASCADE | NULL только у системных строк |
| `Entry` | `id` PK; `kind` (`transaction` \| `reversal` \| `opening` \| `adjustment`); `date`; `description`; `source`, `manual` (также `legacy`); `transactionId` NULL FK → Transaction SET NULL; `relatedEntryId` NULL; `createdAt`; `userId` FK CASCADE | индекс `transactionId` |
| `Posting` | `id` PK (cuid); `entryId` FK → Entry CASCADE; `ledgerAccountId` FK → LedgerAccount RESTRICT; `amountMinor` INTEGER со знаком | индексы `entryId`, `ledgerAccountId` |

Системные счета плана счетов (общие, `userId` NULL): `equity-opening` (equity), `uncategorized-expense` (expense), `uncategorized-income` (income).

### Прочее

| Таблица | Состояние |
|---|---|
| `AiChatMessage` | Без владельца, не используется; история чата в браузере |
| `CurrencyRate` | Без владельца, не используется (кэш курсов) |
| `Auth` | Удалена миграцией `users_sessions` |

## 3. Миграции «как есть»

| Имя | Что делает |
|---|---|
| `20261124000000_baseline` | Схема до журнала: `Auth` (одна строка), счета, категории, операции, бюджеты, цели, регулярные, `AiChatMessage`, `Setting` (ключ — PK), `CurrencyRate`, `Backup` |
| `20261124120000_ledger` | Добавляет `LedgerAccount`, `Entry`, `Posting` и их индексы |
| `20261125100000_users_sessions` | Создаёт `User`, `Session`; строку `Auth` превращает в пользователя `user-admin` (администратор) с хешем `legacy$…`; удаляет `Auth` |
| `20261125110000_data_ownership` | Добавляет `userId` во все таблицы данных пользователя, в `LedgerAccount`, `Entry` и `Setting`; таблицы пересозданы (`Posting`, `AiChatMessage`, `CurrencyRate` — без владельца — не меняются); существующие строки отданы `user-admin`; системные счета плана и флаг `ledger-built` остаются с `userId` NULL; уникальный индекс `Setting (userId, key)` |

## 4. Целевое решение

- Четыре миграции перенесены в `migrations/` без изменений; пятая — `20261130120000_sync_and_receipts` (R1).
  Порядок применения задаёт список в `crates/finstat-core/src/db.rs` (раннер). Миграции выполняются вне
  транзакции, так как переключают `PRAGMA foreign_keys`; при несовпадении контрольной суммы уже применённой
  миграции раннер завершается ошибкой.
- Журнал миграций — `_finstat_migrations` (`name` TEXT PK, `checksum` TEXT NOT NULL, `applied_at` TEXT NOT NULL);
  таблицу создаёт сам раннер (`CREATE TABLE IF NOT EXISTS`, `crates/finstat-core/src/db.rs`), а не файл миграции.
- Переименование журнала (R5-5, совместимость): до чтения журнала раннер переименовывает
  `_finflow_migrations` в `_finstat_migrations`, если старая таблица есть, а новой нет.
  Контрольные суммы и файлы миграций при этом не меняются.
- Распознавание прежней базы: миграция считается применённой, если она есть в `_prisma_migrations`
  с заполненным `finished_at` и пустым `rolled_back_at`; она вносится в `_finstat_migrations` без повторного
  выполнения. Проверено на копии реальной базы (R1).
- База старого формата без журнала миграций (R5, новое решение): в `_finstat_migrations` нет ни одной записи,
  `_prisma_migrations` отсутствует или пуста, но таблицы прежнего приложения есть. Так выглядели базы,
  созданные `prisma db push`; прежняя реализация принимала их вслепую: отмечала базовую миграцию
  применённой и выполняла остальные (`legacy/deploy/entrypoint.sh`, шаг 3 раздела 1.2 `docs/11-deploy.md`).
  Новая принимает её со сверкой схемы, в двух видах (`legacy_adoption`, `crates/finstat-core/src/db.rs`;
  расширено в R5-1c):
  - **Исходная схема** — база доведена только до базовой миграции `20261124000000_baseline`: она выполняется
    в памяти, каждая её таблица и каждый столбец должны быть в базе. При совпадении в журнал вносится
    одна миграция (без выполнения), остальные применяются как обычно — как `legacy/deploy/entrypoint.sh`.
  - **Итоговая схема прежнего приложения** — база создана `prisma db push` по схеме после всех четырёх
    прежних миграций: сверяется со схемой, построенной в памяти по всем четырём; при совпадении в журнал
    без выполнения вносятся четыре миграции, новых (пятая и далее) это не касается — они применяются
    как обычно.
  Ни с одной схемой не совпало — отказ с перечислением недостающих таблиц и столбцов; база не меняется,
  миграции не применяются. Отчёт мигратора получает признак «принята база старого формата»
  (`legacy_adopted`) и список внесённых в журнал миграций. Проверка на копии настоящей базы старого
  формата — выполнена координатором 03.12.2026 (`docs/PROGRESS.md`); вид итоговой схемы закрыт тестами
  импорта R5-1c.
- Идентификаторы новых строк создаёт сторона действия: `<префикс>-<32 hex>` (`new_id`,
  `crates/finstat-core/src/ledger.rs`); прежние идентификаторы действительны. Журнальные строки получают
  префиксы `ent` (запись), `pos` (проводка), `set` (настройка).
- Новая миграция R1 добавляет:

| Объект | Колонки | Индексы | Зачем |
|---|---|---|---|
| `OutboxItem` | `id` INTEGER PK AUTOINCREMENT; `userId` FK CASCADE; `clientId` TEXT; `action` TEXT (JSON: имя и поля); `createdAt` | (`userId`, `id`) | Очередь синхронизации (`docs/05-sync.md`) — запись и отправка планируется (R6) |
| `ReceiptDraft` | `id` TEXT PK; `userId` FK CASCADE; `source` (`qr` \| `ocr` \| `manual`); `qrPayload` NULL; `fn` TEXT NULL; `fd` INTEGER NULL; `fp` INTEGER NULL; `receiptDate` NULL; `sumMinor` INTEGER NULL; `merchant` NULL; `items` TEXT NOT NULL DEFAULT `[]` (JSON); `status` (`draft` \| `pending` \| `confirmed` \| `discarded`), DEFAULT `draft`; `createdAt` | UNIQUE (`userId`, `fn`, `fd`, `fp`) | Черновики чеков и защита от дублей (`docs/08-receipts-qr-ocr.md`) — планируется (R7) |
| `Entry.seq` | INTEGER NULL | (`userId`, `seq`) | Инкрементальная выгрузка журнала — планируется (после R6); колонка и индекс применены |
| `Transaction.dedupeKey` | TEXT NULL | UNIQUE (`userId`, `dedupeKey`) | Дубли регулярных платежей — присвоение ключа планируется (R6) |
| `Setting.scope` | TEXT NOT NULL, `synced` | — | `synced` \| `local`; применяется: пользовательские настройки — `synced`, настройки копий — `local` |
| `SyncState` | `userId` PK FK CASCADE; `serverUrl` TEXT NOT NULL, `""`; `cursor` INTEGER NOT NULL, 0; `epoch` INTEGER NOT NULL, 0 | — | Состояние привязки устройства — планируется (R6) |
| `_finstat_migrations` | см. выше | — | Журнал миграций |

- Журнал строится сразу после миграций, а не при первой загрузке данных (R5, новое решение):
  `prepare_ledgers` (`crates/finstat-app/src/store.rs`) строит журнал всем пользователям и вызывается
  в командах `migrate` и `serve` (в `serve` — до планировщика копий). У пользователя со счетами
  и категориями вводные остатки становятся записями журнала (`ensure_ledger`, повторный вызов ничего
  не меняет). Так база согласована до первой загрузки данных и до первой резервной копии; раньше
  журнал строился лениво, при первой загрузке, как в прежнем приложении.
- Восстановление копии без журнала не обнуляет остатки (R5, новое решение): если копия снята до первой
  загрузки данных, журнала в ней нет, и вводные остатки берутся из `Account.balance` копии. После вставки
  строк и до пересчёта остатков журнал строится пользователям копии (`ensure_ledger_tx`,
  `crates/finstat-app/src/backups/mod.rs`, шаг 4а) — внутри той же транзакции. Подробности —
  `docs/10-backups.md`, раздел 4.
- Колонка `Account.balance` остаётся производным значением (кэш журнала). Её удаление — отдельное решение.

## 5. Что проверить при переносе

- Формат даты-времени в строках реальной базы — проверено: встречаются оба вида (число миллисекунд
  и текст ISO), читаются через `stored_date_ms` (проверено на копии, R1; сверено с кодом 03.12.2026).
- Имя `Transaction` — зарезервированное слово SQLite: в SQL имя таблицы берётся в кавычки
  (`"Transaction"`, например `ALTER TABLE "Transaction"` в `20261130120000_sync_and_receipts`).
- `PRAGMA foreign_keys` при пересоздании таблиц в старых миграциях.
- Таблица `Backup`: данные прежних копий не переносятся в новый формат (файлы).

## 6. Открытые вопросы

- Уникальный индекс `ReceiptDraft (userId, fn, fd, fp)` не отсеивает строки с NULL в `fn`/`fd`/`fp`
  (в SQLite NULL не равен NULL): черновики без полных реквизитов дубликатом не считаются.
  Достаточно ли этого для защиты от дублей — решить в R7.
- Убрать ли неиспользуемые `AiChatMessage`, `CurrencyRate`, `Backup` новой миграцией.
- Одновременная работа двух устройств с одной базой файла — не поддерживается, подтвердить запретом в коде.
