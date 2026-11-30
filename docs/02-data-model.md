# 02. Модель данных

Назначение: схема базы, миграции и целевые добавления. Версия 1 · 2026-11-30 · статус: черновик.
«Как есть» сверено с `legacy/prisma/schema.prisma`, `legacy/prisma/migrations/` и `legacy/src/lib/finance/ledger.ts`.

## 1. Общие положения

- СУБД — SQLite, один файл. Режим WAL, внешние ключи включены.
- Все данные пользователя имеют `userId`. Без владельца — только общие строки (раздел 4).
- Деньги: в строках пользователя — дробные (рубли, `Float` в legacy); в журнале — целые копейки (`INTEGER`).
- Дата-время хранится в формате Prisma (текст ISO-8601 UTC). При переносе в Rust формат сохраняется,
  чтобы старая база читалась без преобразования.
- JSON в текстовых колонках: `User.aiProviders`, новое — `ReceiptDraft.items`, `OutboxItem.action`.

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
| `Goal` | `id` PK; `name`; `targetAmount` Float; `currentAmount` Float, 0; `deadline` NULL; `color`; `createdAt`, `updatedAt`; `userId` FK CASCADE | → User |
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
| `20261125110000_data_ownership` | Добавляет `userId` во все таблицы данных, журнала и `Setting`; таблицы пересозданы; существующие строки отданы `user-admin`; уникальный индекс `Setting (userId, key)` |

## 4. Целевое решение

- Четыре миграции переносятся в `migrations/` без изменений. Их применяет раннер Rust.
- Журнал миграций — `_finflow_migrations(name TEXT PK, checksum TEXT, appliedAt)`.
- Распознавание прежней базы: миграция считается применённой, если она есть в `_prisma_migrations`
  с заполненным `finished_at`. Проверяется на копии реальной базы (R1).
- Новая миграция R1 добавляет:

| Объект | Колонки | Индексы | Зачем |
|---|---|---|---|
| `OutboxItem` | `id` INTEGER PK AUTOINCREMENT; `userId` FK CASCADE; `clientId` TEXT; `action` TEXT (JSON: имя и поля); `createdAt` | (`userId`, `id`) | Очередь синхронизации (`docs/05-sync.md`) |
| `ReceiptDraft` | `id` PK; `userId` FK CASCADE; `source` (`qr` \| `ocr` \| `manual`); `qrPayload` NULL; `fn` TEXT NULL; `fd` INTEGER NULL; `fp` INTEGER NULL; `receiptDate` NULL; `sumMinor` INTEGER NULL; `merchant` NULL; `items` TEXT (JSON); `status` (`draft` \| `pending` \| `confirmed` \| `discarded`); `createdAt` | UNIQUE (`userId`, `fn`, `fd`, `fp`) | Черновики чеков и защита от дублей (`docs/08-receipts-qr-ocr.md`) |
| `Entry.seq` | INTEGER NULL | (`userId`, `seq`) | Инкрементальная выгрузка журнала |
| `Transaction.dedupeKey` | TEXT NULL | UNIQUE (`userId`, `dedupeKey`) | Дубли регулярных платежей |
| `Setting.scope` | TEXT, `synced` | — | `synced` \| `local` |
| `SyncState` | `userId` PK FK CASCADE; `serverUrl`; `cursor` INTEGER; `epoch` INTEGER | — | Состояние привязки устройства |
| `_finflow_migrations` | см. выше | — | Журнал миграций |

- Колонка `Account.balance` остаётся производным значением (кэш журнала). Её удаление — отдельное решение.

## 5. Что проверить при переносе

- Формат даты-времени в строках реальной базы и его чтение в Rust.
- `PRAGMA foreign_keys` при пересоздании таблиц в старых миграциях.
- Таблица `Backup`: данные прежних копий не переносятся в новый формат (файлы).

## 6. Открытые вопросы

- Убрать ли неиспользуемые `AiChatMessage`, `CurrencyRate`, `Backup` новой миграцией.
- Одновременная работа двух устройств с одной базой файла — не поддерживается, подтвердить запретом в коде.
