# Д0-W — отчёт: правки интерфейса по итогам сверки V2 (W1–W3)

Дата: 03.12.2026 · Исполнитель: задача W этапа Д0 · Контракт: `agent-ctx/D0-DOCS-CONTRACT.md` (версия 4)

## Summary

Выполнены правки интерфейса W1–W3 из раздела 11 контракта. W1: проведена полная сверка полей
ответов действий между `web/src`, таблицей действий `docs/04-api-contract.md` и фактическими
ответами `crates/finflow-app/src/actions.rs` (и `backups/actions.rs`, `dispatch.rs`); подтверждён
дефект `generateRecurring` (`count` вместо `createdCount`) и найдено ещё четыре расхождения
(см. Key Changes, п. 2–5). Логика разбора ответов вынесена в чистые функции
`getCreatedCount` / `getRecurringList` (`web/src/lib/finance/utils.ts`) и покрыта тестами.
W2: возвращена отрисовка иконок `custom:` на «Обзоре». W3: иконка в `web/index.html` заменена
на локальный `/logo.svg`, `description` очищен от упоминания Next.js. `docs/07-ui-spec.md`
обновлён только в местах, относящихся к W1–W3 (версия 3).

## Files Modified

- `web/src/lib/finance/store.ts` — исправления W1 (чтение полей ответов).
- `web/src/lib/finance/utils.ts` — новые чистые функции `getCreatedCount`, `getRecurringList` (W1).
- `web/src/components/finance/dashboard/dashboard-tab.tsx` — поддержка `custom:`-иконок (W2).
- `web/index.html` — локальная иконка и нейтральный `description` (W3).
- `web/tests/finance-utils.test.ts` — блок «action response fields», 7 новых тестов (W1).
- `docs/07-ui-spec.md` — версия 2 → 3, отметки об исправлении (пункты 1.2.4, 1.4, 1.6, 2.3, 3.4, 7.15, 8.1, 9.8).
- `agent-ctx/D0-W-ui-fixes.md` — этот отчёт (создан).

## Key Changes

1. **W1, главное (подтверждено):** `generateRecurringTransactions` в `store.ts` читала
   `data.count`, тогда как и контракт (`docs/04-api-contract.md`), и сервер
   (`crates/finflow-app/src/actions.rs:879`, legacy `route.ts:1286`) отвечают `{ createdCount }` —
   тост «Повторяющиеся транзакции» не показывался и данные после генерации не перечитывались.
   Теперь ответ разбирает `getCreatedCount()`; тост и перечитывание работают.
2. **W1, дополнительное расхождение:** `deleteTransaction` читала `result.accounts` — сервер
   отвечает только `{ success: true }`; мёртвое чтение удалено (балансы и так пересчитываются
   локально до запроса).
3. **W1, дополнительное расхождение:** `updateTransaction` читала `result.accounts` — сервер
   отвечает `{ transaction }`; мёртвое чтение удалено, применяется только `result.transaction`.
4. **W1, дополнительное расхождение:** `importData` применяла из ответа `accounts`,
   `transactions`, `categories`, `budgets`, `goals`, `recurringTransactions` — сервер (Rust и
   legacy) отвечает только `{ success, skipped }`, поэтому после импорта стор оставался старым.
   Теперь после успешного импорта данные перечитываются (`initializeFromDB()`); локальный
   резерв при сбое запроса сохранён.
5. **W1, дополнительное расхождение:** `resetData` читала `data.recurringTransactions` — в
   ответе сервера поле называется `recurring`, поэтому после сброса список регулярных платежей
   обнулялся. Теперь ответ разбирает `getRecurringList()`. Мёртвое поле
   `recurringTransactions` удалено из типа `DataResponse` (в ответах его нет ни у одного
   действия; в теле запроса `importData` оно сохранено).
6. **W1, сверено без расхождений:** `initializeFromDB` (GET `/api/data`), `initializeDemoData`,
   `addAccount` (`account`), `addTransaction` (`transaction`), `addBudget` (`budget`),
   `addGoal` (`goal`), `addCategory` (`category`), `addRecurringTransaction` (`recurring`),
   `clearAllData` (`categories` из полного payload), `getSettings` (`settings`), `getAuth`
   (все поля), backup-действия (`settings`, `ok`, `backups/nextRunAt/dataDir`, `backup`,
   `restored` — сверено с `crates/finflow-app/src/backups/actions.rs`), `listUsers` (`users`),
   `healthCheck` (`ok`). `deleteCategoryWithAction`: клиент полей ответа не читает
   (`transactionCount`/`budgetCount` не используются, после удаления данные перечитываются) —
   расхождения чтения нет, замечание не подтвердилось как дефект.
7. **W2 (подтверждено):** `getCategoryIcon` в `dashboard-tab.tsx` знал только Lucide-имена —
   иконки `custom:` в «Последних транзакциях» «Обзора» рисовались цветной точкой (в legacy —
   `CategoryIcon` с поддержкой `custom:`). Добавлена ветка по образцу `settings-tab.tsx`:
   data URL из самой категории рисуется `<img className="size-4 object-contain">`.
8. **W3 (подтверждено):** в `web/index.html` иконка — внешний CDN (`z-cdn.chatglm.cn`),
   недоступный автономному приложению; `description` упоминал Next.js. Заменено: иконка —
   локальный `/logo.svg` из `web/public/` (он там уже лежал, упомянут в старом комментарии),
   `description` — «Персональный финансовый дашборд FinFlow: учёт расходов и доходов,
   бюджеты, цели и аналитика.», комментарий в шапке обновлён.
9. **Тесты (W1):** в `web/tests/finance-utils.test.ts` добавлен блок «action response fields»
   (7 тестов): `getCreatedCount` читает `createdCount`, игнорирует `count` (регрессия W1),
   возвращает 0 для пустых/невалидных значений; `getRecurringList` читает `recurring`,
   игнорирует `recurringTransactions`, устойчив к не-объектам.
10. **`docs/07-ui-spec.md` (версия 3):** шапка (версия, статус с отметкой о правках W1–W3);
    1.2 п. 4 и 1.4 — дефект `generateRecurring` исправлен в `web/`; 1.4 — `importData`
    перечитывает данные; 1.6 и 3.4 — отрисовка `custom:` и в `dashboard-tab.tsx`; 2.3 —
    иконки категорий в «Последних транзакциях»; 7 п. 15 — помечен исправленным в `web/`
    (в legacy остаётся); 8.1 — фактические значения `web/index.html` (локальная иконка,
    `description` без Next.js); 9.8 — вопрос закрыт решением W1 (целевое поле —
    `createdCount`, закреплено контрактом и сервером).

## Verification

- Бэкап перед правками: `cmd //c "scripts\backup.bat"` из корня репозитория →
  `OK code -> backups\code\code-20261203-145213.zip (545 files, 11702 KB)`.
- `bun run typecheck` (`tsc --noEmit -p tsconfig.json`) — без ошибок.
- `bun run lint` (`eslint .`) — завершён с кодом 0, замечаний нет.
- `bun run test` (`bun test ./tests`) — **40 pass, 0 fail** (67 expect-вызовов; до правок — 33).
- Файлы — UTF-8 без BOM, переводы строк LF (`git ls-files --eol`: `i/lf w/lf` по всем
  изменённым файлам; начальные байты без `EF BB BF`).
- Команды сборки (`bun run build`), `cargo`-проверки и запуск в браузере не выполнялись:
  по правилам задачи требуются только линтер, типы и тесты; Rust-код не менялся.
- Проверка в браузере (тост при генерации, отрисовка `custom:`-иконки, тёмная тема, ширина
  390 px) не проводилась — запуск dev-сервера в задачу не входил; логика покрыта тестами,
  вёрстка W2 повторяет проверенный паттерн `settings-tab.tsx`.

## Deviations from contract

нет. Правились только файлы из списка задачи (`web/src/**`, `web/index.html`, `web/tests/**`,
`docs/07-ui-spec.md`, отчёт); сервер (`crates/`) и `docs/04-api-contract.md` не менялись;
коммитов и отправок нет; чужие документы и незакоммиченные изменения не затронуты.
Внешние библиотеки не добавлялись.

## Open questions

1. **Поведение `importData` при успехе** изменилось: раньше стор формально оставался старым
   (сервер данные в ответе не отдаёт), теперь после импорта выполняется `initializeFromDB()`.
   Это соответствует ответам обоих серверов, но координатору стоит знать о дополнительном
   запросе `GET /api/data` после импорта.
2. **`web/index.html`:** остались Next.js-остатки вне рамок W3 — атрибут `suppressHydrationWarning`
   на `<html>` (безвреден в Vite) и вопрос 9.7 о едином источнике версии (`0.27.3` в заставке /
   `1.0.0` в «О приложении»).
3. **`web/public/financial-facts.json`** — мёртвый файл (никем не читается, раздел 7 п. 4
   документа 07); удалять или восстанавливать «финансовые факты» — решать владельцу (вне W3).
4. **`deleteCategoryWithAction`:** сервер возвращает `transactionCount`/`budgetCount`, клиент
   их не использует (текст тоста статичен). Если хочется показывать «перенесено N операций» —
   небольшое улучшение на будущее, не дефект.

## Status

готово — W1–W3 выполнены, `docs/07-ui-spec.md` обновлён (версия 3), проверки зелёные;
требуется просмотр координатором.
