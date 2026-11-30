---
name: finflow-data-layer
description: "Use when touching FinFlow data: editing prisma/schema.prisma, creating or applying a migration, adding or changing an action in src/app/api/data/route.ts, anything that writes transactions or moves account balances (the ledger), user-owned data and admin-only actions, seeding, backups and restore, or running anything that writes to db/custom.db. Includes the safety rules for the live database."
when_to_use: "Схема Prisma и миграции, действия /api/data, журнал проводок и остатки, данные по владельцам, права администратора, сиды, резервные копии, любые операции с db/custom.db."
---

# FinFlow: слой данных

## ⚠️ Сначала о безопасности базы

`db/custom.db` — настоящая рабочая база, не одноразовая. В ней данные пользователя и его резервные копии.

- Перед изменением кода или сборкой выполни `scripts\backup.bat` (владелец требует это всегда).
- **Не вызывай** действия `resetData`, `clearAllData`, `initializeDemo`, `importData`, `restoreBackup` и не запускай ничего, что меняет схему или содержимое базы, без явного разрешения пользователя в текущей задаче.
- Для проверок, где что-то пишется, работай на копии: скопируй файл, примени к копии те же миграции (`DATABASE_URL=file:<копия> bun run db:deploy`), укажи копию в `DATABASE_URL`.
- Разрешение из прошлой задачи не переносится на другую.
- Смотреть содержимое можно только чтением (`mode=ro`).

## Устройство

| Часть | Файл | Заметки |
|---|---|---|
| Схема | `prisma/schema.prisma` | SQLite |
| Миграции | `prisma/migrations/` | `baseline` — схема до журнала; далее по одной на изменение |
| Клиент Prisma | `src/lib/db.ts` | Синглтон на `globalThis` |
| Вход и сессии | `src/lib/finance/auth.ts` | scrypt, cookie сессии, `requireSession`, `requireAdmin` |
| Учётные записи и права | `src/lib/finance/admin-rules.ts` | последний администратор, допустимые роли |
| Журнал проводок | `src/lib/finance/ledger.ts` | Запись операций, сторно, пересчёт остатков, пересборка, целостность |
| Правила проводок | `src/lib/finance/ledger-postings.ts` | Чистые функции без базы; покрыты тестами |
| Утилиты | `src/lib/finance/db-utils.ts` | `generateId`, `transactionDateToISO`, `LEGACY_OWNER_ID`, `userCategoryId` |
| Сиды | `src/lib/finance/db-seed.ts` | Все функции принимают `userId` |
| API данных | `src/app/api/data/route.ts` | `GET` отдаёт данные вошедшего; `POST` — `switch` по `action` |
| API входа | `src/app/api/auth/**` | `register`, `login`, `logout`, `me` |

**Модели:** `User`, `Session`, а также `Account`, `Category`, `Transaction`, `Budget`, `Goal`, `RecurringTransaction`, `Setting`, `Backup`, `LedgerAccount`, `Entry`, `Posting` — у всех данных пользователя есть `userId`.

## Вход и права

| Маршрут | Что |
|---|---|
| `POST /api/auth/register` | Открытая регистрация: имя 2–40 символов, пароль от 8 |
| `POST /api/auth/login` | Вход: 10 неудач за 15 минут с адреса, затем 429 |
| `POST /api/auth/logout` | Выход |
| `GET /api/auth/me` | Данные вошедшего или 401 |

- Пароли — `scrypt` (`node:crypto`), формат `scrypt$N$r$p$<соль>$<хеш>`. Устаревший формат `legacy$…` принимается только для перенесённого владельца и при первом успешном входе заменяется.
- `getSessionUser(request)` → пользователь или `null`; `requireSession` → 401; `requireAdmin` → 403.
- Первая учётная запись — администратор. Последний администратор не может быть удалён или лишён роли (`admin-rules.ts`).
- За обратным прокси, который перезаписывает `X-Forwarded-For`, установи `TRUST_PROXY=1`; иначе все клиенты делят один лимит попыток входа.

## Данные по владельцам

- `userId` обязателен у `Account`, `Category`, `Transaction`, `Budget`, `Goal`, `RecurringTransaction`, `Backup`, а также у `LedgerAccount` и `Entry` (кроме системных счетов журнала и общего флага `ledger-built`).
- Каждый обработчик начинается с пользователя из `requireSession`. Чтение — с фильтром `userId`; создание — с `userId` из сессии; изменение и удаление — с проверкой `id` **и** `userId`. Ссылки на счёт или категорию проверяются на принадлежность пользователю.
- Категории по умолчанию заводятся на каждого пользователя при регистрации: `cat-<userId>-<ключ>`; у владельца, перенесённого из старой базы, идентификаторы остаются прежними (`cat-food`).
- `resetData`, `initializeDemo`, `clearAllData`, `importData`, `restoreBackup` действуют только на данные вошедшего.
- Настройки (`Setting`) личные; системный флаг `ledger-built` общий.
- Резервные копии (`Backup`) содержат данные одного пользователя; создавать, просматривать и восстанавливать может только администратор.
- `AiChatMessage` — неиспользуемая модель без владельца; не пиши в неё, пока не добавишь `userId`.

## Журнал проводок — источник истины для остатков

**Модели:** `LedgerAccount` (план счетов: счёт пользователя — `asset`, категория — `expense` или `income`, системные: `equity-opening`, `uncategorized-expense`, `uncategorized-income` — общие, без владельца), `Entry` (запись журнала: `transaction` | `reversal` | `opening` | `adjustment`), `Posting` (проводка: счёт и сумма в копейках со знаком).

Правила:
- Сумма проводок каждой записи равна нулю. Нарушение отбрасывается `writeLedgerEntry`.
- Деньги в журнале — целые копейки (`Int`). `toMinor` / `toMajor` — единственный способ перевода.
- Расход: `−` счёт, `+` категория. Доход: `+` счёт, `−` категория. Перевод: `−` с одного счёта, `+` на другой.
- **Записи журнала не изменяются и не удаляются.** Исправление — запись-сторно и новая запись.
- `Account.balance` — производное значение. Оно пересчитывается из журнала (`refreshAccountBalances`) в той же транзакции БД, что и запись в журнал. **Никогда не пиши в `balance` напрямую.** Сменить остаток можно только записью `opening` или `adjustment`.
- Все функции журнала принимают владельца: передавай `userId` вошедшего. Пересборка одного пользователя (`rebuildLedger(tx, userId)`) не трогает записи другого.

### Как писать новую операцию

```ts
const user = await requireSession(request);            // 401 без сессии
const txn = await db.$transaction(async (tx) => {
  const created = await tx.transaction.create({ data: { ..., userId: user.id } });
  await recordOperation(tx, { ...created, userId: user.id });     // 1. журнал
  await refreshAccountBalances(tx, [created.accountId], user.id); // 2. остаток из журнала
  return created;
});
```

Изменение, которое двигает деньги: `reverseOperation(tx, old)` → обновить строку → `recordOperation(tx, next)` → `refreshAccountBalances`. Изменение только описания или даты журнал не трогает.

Удаление: `reverseOperation`, затем удалить строку. Удаление счёта: пометить его счёт плана счетов `archived: true`. Удаление или перенос категории: сторно каждой операции, при переносе — новая запись с новой категорией; счёт плана счетов помечается `archived`.

### Проверка

`checkIntegrity` сверяет каждый хранимый остаток с журналом **пользователя** и считает записи, не сходящиеся в ноль. Расхождение не блокирует приложение: остаток исправляется из журнала, событие пишется в лог сервера.

## Договор API

Клиент шлёт `POST /api/data` с телом `{ action: string, ...остальные поля }`. Сервер: пользователь из `requireSession`, затем `switch` по `action`.

При добавлении действия:
- Имена — camelCase, в стиле существующих.
- Ставь `case` в группу своего домена.
- Валидируй `data`: он приходит как `Record<string, unknown>`.
- Ответ — `NextResponse.json(...)` в том же виде, что соседние действия.
- Ошибки — `NextResponse.json({ error: '…' }, { status })`, тексты на русском.
- Ссылки на счёт и категорию проверяются на принадлежность пользователю: чужая — `400`.
- Действия только для администратора: `backupDatabase`, `getBackups`, `restoreBackup`, `listUsers`, `setUserRole`, `setUserPassword`, `deleteUser` — начинаются с `requireAdmin(user)`.

**Форма ответа.** `GET /api/data` без сессии — `401`. С сессией — как раньше, только данные пользователя; поле `auth` содержит `user { id, name, role }`.

**Сериализация.** Prisma отдаёт `Date`, клиент ждёт строки ISO: `serialize*` с `transactionDateToISO`.

**ID** — `generateId('txn')` → `txn-a1b2c3d4`.

## Изменение схемы

1. Правка `prisma/schema.prisma`.
2. Разницу сгенерируй от **последнего применённого** состояния, а не от `HEAD`: возьми схему, соответствующую предыдущей миграции (для этапа из нескольких миграций сохрани копию схемы перед правкой), `bunx prisma migrate diff --from-schema-datamodel <та> --to-schema-datamodel prisma/schema.prisma --script` → `prisma/migrations/<дата>_<имя>/migration.sql`.
3. `bun run db:generate`.
4. Применить **к копии** базы: `DATABASE_URL=file:<копия> bun run db:deploy`; проверить данные и журнал.
5. К настоящей базе — только после разрешения пользователя и `scripts\backup.bat`.

Не используй `bun run db:push` и `prisma migrate dev` на рабочей базе.

## Массовая замена данных

`importData`, `restoreBackup`, `resetData`, `clearAllData`, `initializeDemo` действуют только на данные вошедшего и в конце вызывают пересборку его журнала (`rebuildLedger` с `userId`). Пересборка сохраняет каждый остаток счёта: необъяснённая операциями разница становится вводной записью против общего счёта `equity-opening`.

## Регулярные платежи

`generateRecurring` создаёт операции из шаблонов вошедшего и пишет их в журнал одной транзакцией. У шаблона нет счёта получателя, поэтому шаблон с типом `transfer` деньги не двигает.

## Чего не делать

- Не создавай второй PrismaClient — только `db` из `@/lib/db`.
- Не пиши в `Account.balance` и не пересчитывай остатки арифметикой — только через журнал.
- Не изменяй и не удаляй строки `Entry` и `Posting` вне пересборки журнала своего пользователя.
- Не вызывай пересборку журнала после одиночных операций — теряется история сторно.
- Не обходи `requireSession` / `requireAdmin` и не читай и не меняй данные без фильтра по `userId`.
- Новые пароли хешируй только `scrypt`; `simpleHash` и модель `Auth` удалены.
