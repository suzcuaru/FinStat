# 04. Контракт API

Назначение: маршруты HTTP и действия, которые понимает сервер. Версия 5 · 2026-12-12 ·
статус: черновик, сверен с кодом 01.12.2026 (разделы 1–3); действия копий и маршрут скачивания
дополнены по реализации R4 02.12.2026; раздел 5 (IPC) дополнен по реализации R5-1a 03.12.2026
и R5-1c 11.12.2026; по R5-5 — cookie `finstat_session` (все пользователи входят заново),
события `finstat-*` (раздел 1).
Источники: `legacy/src/app/api/**`, `legacy/src/lib/finance/auth.ts`,
`legacy/src/lib/finance/backups/**`, `legacy/src/lib/finance/api.ts`.
Статус сверки: все маршруты и все 57 действий `POST /api/data` сверены построчно с
`legacy/src/app/api/data/route.ts`, маршрутами `auth/*`, `currency`, `ai-chat`, `ai-tools`,
`backups/[backupId]/download` и `legacy/src/lib/finance/backups/actions.ts` 01.12.2026.

## 1. Общие правила

- Тела — JSON. Успешный ответ — `200`. Ошибка — `{ "error": "<текст на русском>" }` с HTTP-статусом.
- Без сессии — `401` «Требуется вход» (`legacy/src/lib/finance/auth.ts`, `requireSession`).
- Действие администратора под обычным пользователем — `403` «Нужны права администратора» (`requireAdmin`).
- Чужой или несуществующий идентификатор объекта — `404` («Счёт не найден», «Бюджет не найден» и т. п.);
  чужой счёт или категория в полях новой операции — `400` («Указанный счёт не найден»,
  «Указанная категория не найдена»).
- Неизвестное действие — `400` «Неизвестное действие: <action>» (`legacy/src/app/api/data/route.ts`).
- Необработанное исключение — `500` с текстом исключения либо общим текстом маршрута
  («Ошибка при загрузке данных», «Не удалось выполнить вход» и т. д.).
- Режим обслуживания (идёт восстановление из копии): каждый маршрут `/api/**`, кроме `GET /api`
  (заглушка без обращения к базе), отвечает `503` «Идёт восстановление из резервной копии»
  (`legacy/src/lib/finance/backups/maintenance.ts`). В `POST /api/data` исключения — `getAuth`
  (отвечает и добавляет `maintenance: true`) и `restoreBackup` (сам выполняет восстановление).
- Клиент при `401` сбрасывает вход (событие `finstat-session-expired`), при `503` показывает
  заглушку обслуживания (`finstat-maintenance`) — `legacy/src/lib/finance/api.ts`.
- Сессия — cookie `finstat_session`: HttpOnly, SameSite=Lax, 30 дней, secure только по HTTPS;
  в базе хранится только SHA-256 токена (`legacy/src/lib/finance/auth.ts`). До 12.12.2026 cookie
  называлась `finflow_session`; после переименования все пользователи входят заново — принято
  (R5-5, совместимость).
- Сериализация дат — строки ISO (`transactionDateToISO`, `legacy/src/lib/finance/db-utils.ts`).

## 2. Отдельные маршруты

| Метод и путь | Доступ | Запрос | Ответ | Статусы |
|---|---|---|---|---|
| `GET /api` | анонимно | — | `{ message: "Hello, world!" }` | 200 |
| `POST /api/auth/login` | анонимно; лимит 10 неудачных попыток за 15 мин | `{ name, password }` | `{ user: { id, name, role, onboardingCompleted, createdAt } }` + cookie | 400, 401, 429, 500; 503 в обслуживании |
| `POST /api/auth/register` | анонимно; лимит 20 запросов в час | `{ name, password }` | тот же `{ user }` + cookie; первый пользователь — `admin` | 400, 409, 429, 500; 503 |
| `POST /api/auth/logout` | анонимно | — | `{ success: true }`, cookie сбрасывается | 500; 503 |
| `GET /api/auth/me` | сессия | — | `{ user }` | 401; 500; 503 |
| `GET /api/data` | сессия | — | `{ accounts[], transactions[], categories[], budgets[], goals[], recurring[], auth }` | 401, 500; 503 |
| `GET /api/currency` | анонимно | query-параметры, см. ниже | курсы и показатели ЦБ | 200; 503 |
| `POST /api/ai-chat` | сессия | `{ messages, tools?, systemOverride? }` | ответ провайдера в формате OpenAI | 400, 401, 500; 503 |
| `POST /api/ai-tools` | сессия | `{ tool, params? }` | `{ tool, result }` | 400, 401, 500; 503 |
| `GET /api/backups/{backupId}/download` | сессия + администратор | — | файл копии как вложение | 401, 403, 404, 500; 503 |

Детали:

- `POST /api/auth/login` (`legacy/src/app/api/auth/login/route.ts`): 400 «Укажите имя и пароль»;
  401 «Неверное имя или пароль» — один текст и для неверного имени, и для неверного пароля;
  429 «Слишком много попыток. Попробуйте позже» (счётчик сбрасывается успешным входом);
  500 «Не удалось выполнить вход». Хэш прежнего формата `legacy$` перехэшируется при первом
  успешном входе.
- `POST /api/auth/register` (`legacy/src/app/api/auth/register/route.ts`): 400 «Неверные данные
  запроса» либо текст проверки имени или пароля; 409 «Это имя уже занято»; 429 «Слишком много
  попыток. Попробуйте позже» (лимитируются все запросы, не только неудачные); 500 «Не удалось
  создать учётную запись». В той же транзакции создаются категории по умолчанию
  (`legacy/src/lib/finance/db-seed.ts`, `seedDefaultCategories`).
- `POST /api/auth/logout`: удаляет сессию, сбрасывает cookie (`maxAge: 0`);
  500 «Не удалось выйти из системы».
- `GET /api/auth/me`: 401 «Требуется вход»; 500 «Ошибка при получении данных пользователя».
- `GET /api/data`: перед отдачей досоздаются категории по умолчанию и журнал пользователя;
  `auth` = `{ isFirstLaunch: false, onboardingCompleted, aiEnabled, transactionPeriod,
  aiProviders, activeAiProvider, userName, user }`; 500 «Ошибка при загрузке данных»
  (`legacy/src/app/api/data/route.ts`, `GET`-обработчик).
- `GET /api/currency` (`legacy/src/app/api/currency/route.ts`): параметры — `history=true`,
  `currency` (по умолчанию `USD`), `days` (по умолчанию 30), `indicators=false` (выключает
  показатели, по умолчанию включены), `keyRateHistory=true`, `ruoniaHistory=true`. Ответ:
  `{ baseCurrency: "RUB", rates: [{ code, name, symbol, rate, previousRate, direction, updatedAt }],
  source: "cbr" | "fallback", indicators?, currencyHistory?, historyCurrency?, keyRateHistory?,
  ruoniaHistory? }`. Курсы USD, EUR, CNY — из SOAP-сервиса ЦБ; при недоступности — запасные
  курсы и `source: "fallback"`.
- `POST /api/ai-chat` (`legacy/src/app/api/ai-chat/route.ts`): 400 «Поле messages обязательно
  и должно быть массивом»; 401 «Требуется вход». Системный промпт подставляется на сервере;
  `systemOverride` заменяет его и убирает инструменты. Провайдер — из настроек пользователя
  (OpenAI-совместимый), при его сбое — встроенный z.ai; 500 с текстом исключения.
- `POST /api/ai-tools` (`legacy/src/app/api/ai-tools/route.ts`): 400 «Поле tool обязательно
  и должно быть строкой», 400 «Неизвестный инструмент: <tool>. Доступные: …»; 401 «Требуется
  вход». Данные пользователя сервер читает из базы сам; 500 с текстом исключения.
- `GET /api/backups/{backupId}/download`
  (`legacy/src/app/api/backups/[backupId]/download/route.ts`): 200, `Content-Type:
  application/json`, `Content-Disposition: attachment`; 404, если копии нет;
  500 «Не удалось отдать файл копии».

Инструменты `/api/ai-tools`: `get_accounts`, `get_transactions`, `get_budgets`, `get_goals`,
`get_summary`, `get_category_breakdown`, `create_chart_data`, `create_report`.

## 3. `POST /api/data`

Тело: `{ "action": "<имя>", …поля }`. Всего 57 действий: `getAuth`, `healthCheck`,
`checkIntegrity` — до сессии; остальные 54 — с сессией, из них 12 только администратору
(`requireAdmin`). Неизвестное действие — `400` «Неизвестное действие: <action>».

### До сессии и профиль

| Действие | Тело | Ответ | Ошибки и заметки |
|---|---|---|---|
| `getAuth` | — | Без сессии: `{ isFirstLaunch, maintenance }` (`isFirstLaunch` = нет ни одного пользователя). С сессией: `{ isFirstLaunch: false, onboardingCompleted, aiEnabled, transactionPeriod, aiProviders, activeAiProvider, userName, user, maintenance }` | Работает в режиме обслуживания |
| `healthCheck` | — | `{ ok: true }` | База недоступна — 500 `{ ok: false, error: "Ошибка подключения к базе данных" }` |
| `checkIntegrity` | — | `{ ok: true, ledger: { correctedBalances, unbalancedEntries } }` | Без сессии проверяет всех пользователей, с сессией — только своего; исправляет остатки из журнала; 500 при недоступности базы |
| `changePassword` | `{ currentPassword, newPassword }` | `{ success: true }` | 400 «Укажите текущий и новый пароль»; 400 — требования к паролю; 400 «Неверный текущий пароль» |
| `completeOnboarding` | — | `{ success: true }` | |
| `setAiEnabled` | `{ enabled }` | `{ success: true }` | |
| `setTransactionPeriod` | `{ period }` | `{ success: true }` | |
| `setAiProviders` | `{ providers, activeProvider }` | `{ success: true }` | |
| `setUserName` | `{ name }` | `{ success: true }` | 400 — требования к имени; 409 «Это имя уже занято» |

### Категории, счета, операции

| Действие | Тело | Ответ | Ошибки и заметки |
|---|---|---|---|
| `getCategories` | — | `{ categories[] }` | Сортировка по имени |
| `addCategory` | `{ name, type, icon, color }` | `{ category }` | Идентификатор `cat-<userId>-<8 hex>` |
| `updateCategory` | `{ id, name?, color?, icon? }` | `{ category }` | `type` изменить нельзя; 404 «Категория не найдена» |
| `deleteCategory` | `{ id }` | `{ success: true }` | 400 «Нельзя удалить стандартную категорию»; 404 «Категория не найдена»; счёт плана счетов удаляется, только если у него нет проводок; при операциях или регулярных платежах в категории — сбой внешнего ключа (500) |
| `deleteCategoryWithAction` | `{ id, deleteMode: "delete" \| "move", targetCategoryId? }` | `{ success: true, transactionCount, budgetCount }` | 400 «Не указана целевая категория для переноса»; 404 «Категория не найдена»; 400 «Целевая категория не найдена» |
| `getAccounts` | — | `{ accounts[] }` | |
| `addAccount` | `{ name, type, balance, currency, color, excludeFromBalance?, creditLimit?, interestRate?, gracePeriodDays?, paymentDueDay?, minimumPayment? }` | `{ account }` | При `balance ≠ 0` — запись `opening` |
| `updateAccount` | `{ id, name?, type?, balance?, currency?, color?, excludeFromBalance?, creditLimit?, interestRate?, gracePeriodDays?, paymentDueDay?, minimumPayment? }` | `{ account }` | 404 «Счёт не найден»; `balance` — запись `adjustment` на разницу |
| `deleteAccount` | `{ id }` | `{ success: true }` | 404 «Счёт не найден»; счёт плана счетов архивируется |
| `getTransactions` | — | `{ transactions[] }` | Сортировка по дате по убыванию |
| `addTransaction` | `{ type, amount, description, categoryId, accountId, toAccountId?, date }` | `{ transaction }` | 400 «Указанный счёт не найден» / «Указанный счёт получателя не найден» / «Указанная категория не найдена» |
| `updateTransaction` | `{ id, type?, amount?, description?, categoryId?, accountId?, toAccountId?, date? }` | `{ transaction }` | 404 «Транзакция не найдена»; те же 400; изменение денежных полей — сторно и новая запись |
| `deleteTransaction` | `{ id }` | `{ success: true }` | 404 «Транзакция не найдена»; запись-сторно |

### Бюджеты, цели, регулярные

| Действие | Тело | Ответ | Ошибки и заметки |
|---|---|---|---|
| `getBudgets` | — | `{ budgets[] }` | |
| `addBudget` | `{ categoryId, amount, month }` | `{ budget }` | 400 «Указанная категория не найдена» |
| `updateBudget` | `{ id, categoryId?, amount?, month? }` | `{ budget }` | 404 «Бюджет не найден»; 400 «Указанная категория не найдена» |
| `deleteBudget` | `{ id }` | `{ success: true }` | 404 «Бюджет не найден» |
| `getGoals` | — | `{ goals[] }` | |
| `addGoal` | `{ name, targetAmount, currentAmount, deadline?, color }` | `{ goal }` | `color` по умолчанию `#3b82f6`, `currentAmount` — 0 |
| `updateGoal` | `{ id, name?, targetAmount?, currentAmount?, deadline?, color? }` | `{ goal }` | 404 «Цель не найдена» |
| `deleteGoal` | `{ id }` | `{ success: true }` | 404 «Цель не найдена» |
| `addToGoal` | `{ id, amount }` | `{ goal }` | 404 «Цель не найдена»; `currentAmount = min(targetAmount, currentAmount + amount)` |
| `getRecurring` | — | `{ recurring[] }` | |
| `addRecurring` | `{ type, amount, description, categoryId, accountId, frequency, dayOfWeek?, dayOfMonth?, startDate, endDate?, isActive }` | `{ recurring }` | 400 «Указанная категория не найдена» / «Указанный счёт не найден»; `isActive` по умолчанию `true` |
| `updateRecurring` | `{ id, type?, amount?, description?, categoryId?, accountId?, frequency?, dayOfWeek?, dayOfMonth?, startDate?, endDate?, isActive? }` | `{ recurring }` | 404 «Повторяющаяся транзакция не найдена»; 400 на чужие счёт и категорию |
| `deleteRecurring` | `{ id }` | `{ success: true }` | 404 «Повторяющаяся транзакция не найдена» |
| `toggleRecurring` | `{ id }` | `{ recurring }` | Переключает `isActive`; 404 «Повторяющаяся транзакция не найдена» |
| `generateRecurring` | — | `{ createdCount }` | Правила генерации — `docs/03-domain-rules.md` |

### Данные и настройки

| Действие | Тело | Ответ | Заметки |
|---|---|---|---|
| `getAllData` | — | `{ accounts, transactions, categories, budgets, goals, recurring }` | Те же формы, что `GET /api/data`, без `auth` |
| `importData` | `{ accounts?, transactions?, categories?, budgets?, goals?, recurringTransactions? }` | `{ success: true, skipped }` | Своё — обновить, свободный идентификатор — создать, чужой — пропустить; затем пересборка журнала |
| `resetData` | — | `{ success: true, …данные }` | Данные пользователя заменяются демо-набором |
| `clearAllData` | — | `{ success: true, …данные }` | Удаляет всё, кроме категорий по умолчанию |
| `initializeDemo` | — | `{ success: true, …данные }` | Ничего не создаёт, если уже есть счёт или операция |
| `getSettings`, `getAllSettings` | — | `{ settings }` | Один обработчик; `settings` — объект «ключ → значение» |
| `setSetting` | `{ key, value }` | `{ success: true }` | 400 «Нужны ключ и значение» |

### Только администратору (12 действий)

| Действие | Тело | Ответ | Ошибки и заметки |
|---|---|---|---|
| `getBackupSettings` | — | `{ settings }` | Пароль FTP отдаётся признаком «задан» |
| `setBackupSettings` | `{ settings }` | `{ settings }` | 400 при ошибке проверки настроек |
| `testFtpConnection` | — | `{ ok: true }` | 400 «Ошибка FTP: …» |
| `listBackups` | — | `{ backups, nextRunAt, dataDir }` | |
| `createBackupNow` | — | `{ backup }` | |
| `retryBackupUpload` | `{ backupId }` | `{ backup }` | 400 «Укажите идентификатор копии» / «Отправка на FTP выключена в настройках» / «Файл копии отсутствует локально»; 404, если копии нет. Отвечает сразу со статусом `pending` — отправка идёт в фоне (R4) |
| `deleteBackup` | `{ backupId }` | `{ success: true }` | Удаляет только локальный файл; 400, 404 |
| `restoreBackup` | `{ backupId, password }` | `{ success, restored }` | 400 «Укажите идентификатор копии» / «Укажите пароль администратора» / ошибка проверки файла (формат, контрольная сумма, «Копия сделана другой версией приложения: список миграций не совпадает с текущим»); 401 «Неверный пароль администратора»; 404, если копии нет или файла нет локально; 429 «Слишком много попыток. Попробуйте позже» — 10 неудач за 15 минут на администратора (R4); 500 при сбое. Работает в режиме обслуживания. Ответ — после завершения восстановления |
| `listUsers` | — | `{ users: [{ id, name, role, createdAt }] }` | Без хэшей паролей |
| `setUserRole` | `{ userId, role }` | `{ success: true }` | 400 «Роль может быть только admin или user» / «Укажите пользователя» / «Нельзя изменить собственную роль» / «Нельзя лишить роли последнего администратора»; 404 «Пользователь не найден» |
| `setUserPassword` | `{ userId, newPassword }` | `{ success: true }` | 400 — требования к паролю или «Укажите пользователя»; 404 «Пользователь не найден» |
| `deleteUser` | `{ userId }` | `{ success: true }` | 400 «Укажите пользователя» / «Нельзя удалить собственную учётную запись» / «Нельзя удалить последнего администратора»; 404 «Пользователь не найден»; удаляет пользователя со всеми данными и сессиями |

Формы ответов копий — `docs/10-backups.md`.

## 4. Целевое решение

- Сервер (axum) реализует этот контракт один в один. Запрос проверяется типизированной моделью serde вместо `Record<string, unknown>`.
- Добавляются: `GET /api/health` (`{ ok, version }`), `POST /api/sync/push`, `GET /api/sync/state` (`docs/05-sync.md`).
- Действия чеков и моделей (`docs/08-receipts-qr-ocr.md`, `docs/09-local-ai.md`) добавляются на своих этапах.
- Новый идентификатор принимается из запроса; совпадение — `409`.
- Встроенный провайдер z.ai заменяется OpenAI-совместимым с ключом из настроек сервера.

## 5. IPC (Tauri)

Зеркало HTTP: ответ — тот же JSON, что у серверных маршрутов; ошибка — объект `{ status, message }`
(команда отвергается с этим объектом), клиент строит из него `ApiError` с теми же последствиями
(401 сбрасывает вход — событие `finstat-session-expired`; 503 — заглушка обслуживания).
Исполнитель берётся из сессии в памяти процесса (раздел «Сессия» ниже), а не из cookie.
Реализовано в десктопе R5-1a (`src-tauri/src/lib.rs`, тесты — `src-tauri/tests/ipc.rs`):

| Команда | Соответствие на HTTP | Заметки |
|---|---|---|
| `api_post { action, payload }` | `POST /api/data` | Тот же маршрутизатор действий (`dispatch`): права и принадлежность данных проверяются тем же кодом, что у сервера; неполное или не-объектное тело — те же 400 |
| `api_get { path }` | `GET /api/data` | Отвечает только на `/api/data`; прочий путь — `404` «Неизвестный маршрут: <path>» |
| `auth_login { body }` | `POST /api/auth/login` | 401 «Неверное имя или пароль», 429 после 10 неудачных попыток; неполное тело считается попыткой |
| `auth_register { body }` | `POST /api/auth/register` | Первый пользователь — администратор; 429 — лимитируются все запросы |
| `auth_logout` | `POST /api/auth/logout` | `{ success: true }`; запись сессии в базе удаляется |
| `auth_me` | `GET /api/auth/me` | `{ user }` вошедшего или `401` «Требуется вход» |
| `import_legacy_database { path? }` | — (только в десктопе) | Импорт базы прежней версии (R5-1c, `finstat-app::legacy_import`). Без `path` десктоп сам открывает диалог выбора файла (`tauri-plugin-dialog`); отмена выбора — ответ `null`. Импорт возможен только до первой учётной записи — иначе `409` «Импорт возможен только до создания первой учётной записи»; файл не той схемы или повреждённый — `400`. Ответ — `{ users, accounts, transactions }`; после успеха база приложения заменена, состояние переключено на новый пул, сессии нет — вход под учётной записью прежней базы |

Нереализованные до своих этапов — отвечают `404` тем же текстом, что сервер даёт неизвестному действию
(«Неизвестное действие: <action>» / «Неизвестный маршрут: <path>»):

- действия копий (вся группа `backup_*`: `listBackups`, `createBackupNow`, `restoreBackup`,
  `getBackupSettings` и остальные) — до включения локальных копий (решение — при R5-5);
- `sync_*` — до R6; `receipt_*` — до R7; `model_*` — до R8;
- `GET /api/currency` — как `api_get` вне `/api/data`.

Сессия: в памяти процесса — одна вошедшая учётная запись или ни одной; при запуске сессии нет.
Вход и регистрация — те же функции `finstat-app::auth`, что у сервера (scrypt, приём хеша `legacy$`,
лимиты попыток); запись сессии в базе нужна выходу, на клиент токен не отдаётся.

Транспорт выбирается в `web/src/lib/finance/api.ts` по наличию `window.__TAURI_INTERNALS__`:
в окне Tauri — команды IPC, в браузере — HTTP без изменений. Вход, регистрация и выход
(`auth-store.ts`) с R5-1b идут общим транспортом (в окне — `auth_login` / `auth_register` /
`auth_logout`). Кнопка импорта прежней базы на экране первой регистрации показывается
только в приложении (`isDesktop()`), в браузере её нет.

## 6. Открытые вопросы

- Разделение `/api/data` на маршруты по доменам — отложено; контракт сохраняется.
