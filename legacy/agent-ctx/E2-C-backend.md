# Э2-С — данные по владельцам и права администратора (backend)

## Summary

Реализованы разделы 5 и 6 контракта E2-AUTH-CONTRACT (кроме changePassword — он был готов в Э2-А). `userId` добавлен в Account, Category, Transaction, Budget, Goal, RecurringTransaction, Setting, LedgerAccount, Entry, Backup (миграция `20261125110000_data_ownership` переносит существующие строки владельцу `user-admin`; системные счета плана счетов и флаг `ledger-built` остаются общими, userId = NULL). Все обработчики `/api/data` и `/api/ai-tools` работают только с данными вошедшего: чтение — фильтр `userId`, создание — владелец из сессии, изменение/удаление — по `id` + `userId` (404 на чужой id), ссылки на счёт/категорию проверяются на принадлежность. Категории по умолчанию заводятся при регистрации (`cat-<userId>-<ключ>`; у `user-admin` исторические `cat-food`...). Журнал по-пользовательский: `rebuildLedger(tx, userId)` пересобирает только журнал владельца. Административные действия: `listUsers`, `setUserRole`, `setUserPassword`, `deleteUser`, бэкапы — только admin (403 остальным); удаление последнего администратора и смена собственной роли запрещены.

## Files Modified

- `prisma/schema.prisma` — `userId` (FK → User, Cascade) в 10 моделях; Setting сменил PK на `id` (cuid) + уникальная пара (userId, key), userId nullable для системного флага; LedgerAccount/Entry — userId (NULL только у системных строк плана счетов).
- `prisma/migrations/20261125110000_data_ownership/migration.sql` — пересоздание таблиц SQLite с ручным переносом: существующие строки → `user-admin`; Setting получает `id = 'set-' || key`, `ledger-built` → NULL; LedgerAccount `ownerType='system'` → NULL.
- `src/lib/finance/ledger.ts` — `OperationRecord.userId` и `EntryInput.userId`; `writeLedgerEntry`, `recordOperation`, `reverseOperation` пишут владельца; `ensureSystemLedgerAccounts`; `ensureAccountLedgerAccount`/`ensureCategoryLedgerAccount` принимают userId; `refreshAccountBalances(tx, ids?, userId?)`; `rebuildLedger(tx, userId)` и `rebuildLedgerNow(userId)` — по-пользовательская пересборка; `ensureLedger(userId)` определяет «журнал не построен» по отсутствию счетов плана счетов у счетов/категорий пользователя; `ledgerIntegrity(userId?)` со скоупом; `ledger-built` больше не управляет пересборкой (остаётся общим флагом-меткой).
- `src/lib/finance/db-utils.ts` — `LEGACY_OWNER_ID` и `userCategoryId(userId, defaultId)`.
- `src/lib/finance/db-seed.ts` — все функции принимают `userId` (и клиент транзакции для `seedDefaultCategories`); счета/операции/бюджеты/цели/шаблоны демо-данных получают свежие `generateId`; `clearAllUserData`/`resetAndSeedDemoData` удаляют только данные владельца.
- `src/lib/finance/constants.ts` — `generateMockTransactions(idMapping?)` принимает подстановку реальных id пользователя.
- `src/app/api/data/route.ts` — скоуп всех обработчиков на `sessionUser`; проверка принадлежности ссылок (400/404); админ-действия `listUsers`/`setUserRole`/`setUserPassword`/`deleteUser`; бэкапыdump/восстановление только своих данных; `checkIntegrity` без сессии — глобально, с сессией — только свой журнал; настройки личные; dispatch переведён на `return await handle…` (иначе HttpError из транзакции уходил в Next как 500 без тела); ответ `resetData`/`clearAllData`/`initializeDemo` дополнен актуальными данными пользователя (форма `DataResponse`, как ждёт стор).
- `src/app/api/ai-tools/route.ts` — все пять выборок фильтруются по `userId` сессии.
- `src/app/api/auth/register/route.ts` — дефолтные категории заводятся в транзакции регистрации.
- `src/lib/finance/admin-rules.ts` (новый) — чистые `isLastAdmin(role, adminCount)`, `isValidRole(role)`.
- `tests/ownership.test.ts` (новый) — уникальность `cat-<userId>-<ключ>`, исторические id владельца, isLastAdmin, isValidRole.

## Key Changes

- Обнаружено и исправлено: `return handle…` внутри `try` не ловит отклонение промиса — HttpError из интерактивной транзакции уходил мимо catch как «голый» 500. Все вызовы обработчиков в POST-диспетчере теперь `return await`.
- Setting больше не глобальный key-value: PK `id`, уникальность (userId, key); NULL userId зарезервирован за системным флагом `ledger-built` (контракт, раздел 5).
- `ensureLedger(userId)` решает по факту наличия счетов плана счетов, а не по флагу: у нового пользователя журнал строится на первом запросе, у существующего не пересобирается.
- Миграция «from» — не `HEAD`, а состояние после непопавшей в HEAD миграции Э2-А (сохранённая копия схемы до правок); иначе diff дублировал бы создание User/Session.
- Кастомные категории получают id `cat-<userId>-<hex>` (generateId с префиксом владельца) — гарантия уникальности между пользователями.

## Status

Done. Проверки: `scripts\test.bat` — ALL CHECKS PASSED (lint, typecheck, 89 тестов), `scripts\build.bat` — BUILD OK, миграции применены к копии `db/custom.verify.db`, curl-сценарий пройден полностью (изоляция данных и чужих id: 404/400 без изменений у владельца; 403 Б на все админ-действия; listUsers без хешей; смена ролей в обе стороны + защита своей роли; сброс пароля Б: старый 401, новый 200; initializeDemo/resetData/clearAllData/generateRecurring/checkIntegrity — только свои данные; бэкап: свой дамп, чужие копии невидимы (403), восстановление возвращает исходные остатки и не трогает Б; deleteUser каскадом удаляет все строки и сессии Б; смена пароля себе). Прямая проверка базы копии (mode=ro): все записи журнала сходятся в ноль, остатки совпадают с журналом, строк удалённого пользователя 0, системные счета и `ledger-built` с userId = NULL, foreign_key_check пуст. Настоящая база не тронута, копия удалена, сервер остановлен.
