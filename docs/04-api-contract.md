# 04. Контракт API

Назначение: маршруты HTTP и действия, которые понимает сервер. Версия 1 · 2026-11-30 · статус: черновик.
Источники: `legacy/src/app/api/**`, `legacy/src/lib/finance/api.ts`, `auth.ts`, `backup-utils.ts`.
Статус сверки: маршруты входа и помощники клиента — по коду; таблица действий — по разведке,
построчная сверка с `legacy/src/app/api/data/route.ts` — чекпоинт координатора.

## 1. Общие правила

- Тела — JSON. Ошибка — `{ "error": "<текст на русском>" }` с HTTP-статусом.
- Без сессии — `401`. Не администратору на действие администратора — `403`. Чужой идентификатор — `404` или `400`.
- Режим обслуживания (восстановление из копии): каждый `/api/**` отвечает `503` `{ error: "Идёт восстановление из резервной копии" }`,
  кроме `getAuth` (отвечает и добавляет `maintenance: true`) и самого восстановления.
- Сериализация дат — строки ISO.

## 2. Отдельные маршруты

| Метод и путь | Вход | Запрос | Ответ | Статусы |
|---|---|---|---|---|
| `GET /api` | анонимно | — | `{ message }` | 200 |
| `POST /api/auth/login` | анонимно, лимит | `{ name, password }` | `{ user: { id, name, role, onboardingCompleted, createdAt } }` + cookie | 400, 401, 429, 503 |
| `POST /api/auth/register` | анонимно, лимит | `{ name, password }` | `{ user }` + cookie; первый пользователь — администратор | 400, 409, 429, 503 |
| `POST /api/auth/logout` | анонимно | — | `{ success: true }`, cookie сброшен | 503 |
| `GET /api/auth/me` | сессия | — | `{ user }` | 401 |
| `GET /api/data` | сессия | — | Данные пользователя: `{ accounts[], transactions[], categories[], budgets[], goals[], recurring[], auth }` | 401 |
| `GET /api/currency` | анонимно | `history`, `currency`, `days`, `indicators`, `keyRateHistory`, `ruoniaHistory` | `{ baseCurrency, rates[], source, indicators, currencyHistory, … }`; при недоступности ЦБ — запасные курсы | 200, 503 |
| `POST /api/ai-chat` | сессия | `{ messages[], tools?, systemOverride? }` | Ответ провайдера в формате OpenAI | 400, 401, 503 |
| `POST /api/ai-tools` | сессия | `{ tool, params }` | Результат инструмента | 401, 503 |
| `GET /api/backups/{backupId}/download` | администратор | — | Файл копии как вложение | 401, 403, 404 |

Инструменты `/api/ai-tools`: `get_accounts`, `get_transactions`, `get_budgets`, `get_goals`, `get_summary`,
`get_category_breakdown`, `create_chart_data`, `create_report`. Сервер читает данные пользователя из базы сам.

## 3. `POST /api/data`

Тело: `{ "action": "<имя>", …поля }`. Действия до сессии: `getAuth`, `healthCheck`, `checkIntegrity`.
Остальные требуют сессию. Неизвестное действие — `400` «Неизвестное действие».

### До сессии и профиль

| Действие | Тело | Ответ | Заметки |
|---|---|---|---|
| `getAuth` | — | Без пользователей: `{ isFirstLaunch, maintenance }`; с сессией — профиль | |
| `healthCheck` | — | `{ ok: true }` | |
| `checkIntegrity` | — | `{ ok, ledger: { correctedBalances, unbalancedEntries } }` | Исправляет остатки из журнала |
| `changePassword` | `{ currentPassword, newPassword }` | `{ success }` | 400 при неверном текущем |
| `completeOnboarding` | — | `{ success }` | |
| `setAiEnabled` | `{ enabled }` | | |
| `setTransactionPeriod` | `{ period }` | | |
| `setAiProviders` | `{ providers, activeProvider }` | | |
| `setUserName` | `{ name }` | `{ user }` | 409 — имя занято |

### Категории, счета, операции

| Действие | Тело | Заметки |
|---|---|---|
| `getCategories` | — | |
| `addCategory` | `{ name, type, icon, color }` | |
| `updateCategory` | `{ id, name?, color?, icon? }` | |
| `deleteCategory` | `{ id }` | 400 для категорий по умолчанию |
| `deleteCategoryWithAction` | `{ id, deleteMode: delete \| move, targetCategoryId? }` | |
| `getAccounts` / `addAccount` / `updateAccount` / `deleteAccount` | `{ … }`, `{ id, … }` | `addAccount` — с `balance` (вводная запись); `updateAccount` — изменение остатка записью-корректировкой; `deleteAccount` — 404 |
| `getTransactions` / `addTransaction` / `updateTransaction` / `deleteTransaction` | `{ type, amount, description, categoryId, accountId, toAccountId?, date }`, `{ id, … }` | 400, если счёт или категория чужие |

### Бюджеты, цели, регулярные

| Действие | Тело |
|---|---|
| `getBudgets` / `addBudget` / `updateBudget` / `deleteBudget` | `{ categoryId, amount, month }`, `{ id, … }` |
| `getGoals` / `addGoal` / `updateGoal` / `deleteGoal` / `addToGoal` | `{ name, targetAmount, currentAmount, deadline?, color }`, `{ id, amount }` |
| `getRecurring` / `addRecurring` / `updateRecurring` / `deleteRecurring` / `toggleRecurring` / `generateRecurring` | `{ … }`, `{ id }` |

### Данные и настройки

| Действие | Тело | Заметки |
|---|---|---|
| `getAllData` | — | Все данные пользователя |
| `importData` | `{ accounts?, transactions?, categories?, budgets?, goals?, recurringTransactions? }` | Чужие идентификаторы пропускаются; затем пересборка журнала |
| `resetData` / `clearAllData` / `initializeDemo` | — | Данные вошедшего пользователя |
| `getSettings` / `getAllSettings` / `setSetting` | `{ key, value }` | |

### Только администратору

| Действие | Тело | Ответ |
|---|---|---|
| `getBackupSettings` | — | `{ settings }` |
| `setBackupSettings` | `{ settings }` | `{ settings }` |
| `testFtpConnection` | — | `{ ok: true }` или 400 |
| `listBackups` | — | `{ backups[], nextRunAt, dataDir }` |
| `createBackupNow` | — | `{ backup }` |
| `retryBackupUpload` | `{ backupId }` | `{ backup }` |
| `deleteBackup` | `{ backupId }` | `{ success }` — только локальный файл |
| `restoreBackup` | `{ backupId, password }` | `{ success, restored }`; 401 при неверном пароле |
| `listUsers` | — | `{ users: [{ id, name, role, createdAt }] }` |
| `setUserRole` | `{ userId, role }` | 400 — себя или последнего администратора |
| `setUserPassword` | `{ userId, newPassword }` | |
| `deleteUser` | `{ userId }` | Удаляет пользователя с данными |

Формы ответов копий — `docs/10-backups.md`.

## 4. Целевое решение

- Сервер (axum) реализует этот контракт один в один. Запрос проверяется типизированной моделью serde вместо `Record<string, unknown>`.
- Добавляются: `GET /api/health` (`{ ok, version }`), `POST /api/sync/push`, `GET /api/sync/state` (`docs/05-sync.md`).
- Действия чеков и моделей (`docs/08-receipts-qr-ocr.md`, `docs/09-local-ai.md`) добавляются на своих этапах.
- Новый идентификатор принимается из запроса; совпадение — `409`.
- Встроенный провайдер z.ai заменяется OpenAI-совместимым с ключом из настроек сервера.

## 5. IPC (Tauri)

Зеркало HTTP: `api_post { action, payload }`, `api_get`, `auth_login`, `auth_register`, `auth_logout`, `auth_me`,
`backup_*`, `sync_*`, `receipt_*`, `model_*`. Ответ — тот же JSON; ошибка — `{ status, message }`.

## 6. Открытые вопросы

- Точное количество действий в `route.ts` и постолбцовая сверка таблиц (после сброса лимита агентов).
- Разделение `/api/data` на маршруты по доменам — отложено; контракт сохраняется.
