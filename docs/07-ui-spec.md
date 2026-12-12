# 07 — Спецификация интерфейса

Назначение: полное описание интерфейса FinStat «как есть» (по `legacy/`; до 12.12.2026 продукт
назывался FinFlow — имена legacy-ключей, существующих только там, сохранены) и целевых изменений интерфейса —
экраны, вкладки, диалоги, состояния, события `window`, настройки, правила вёрстки. Перенос интерфейса
в `web/` (Vite) выполнен; документ служит основанием для последующих правок без чтения всего кода.

Версия: 5
Дата: 2026-12-12
Статус: на проверке (сверен с кодом 03.12.2026; правки W1–W3 по разделу 11 контракта внесены 03.12.2026; в R5-1c — импорт базы прежней версии на экране первой регистрации, раздел 2.1; в R5-5 — переименование FinFlow → FinStat: события и ключи хранилища `finstat-*`, разделы 1.6 и 4.1)

Источники: `legacy/src/app/`, `legacy/src/components/`, `legacy/src/hooks/`, `legacy/src/lib/finance/`,
`legacy/agent-setup/skills/finflow-ui-conventions/SKILL.md`, `legacy/agent-setup/skills/finflow-feature-dev/SKILL.md`.
Перенос интерфейса в `web/` выполнен (задача E этапа Д0): тот же код без изменения поведения живёт в
`web/src/**`. Для последующих правок истина целевого состояния — `web/src/`; раскладка путей та же
(`legacy/src/components/**` → `web/src/components/**`, `legacy/src/hooks` → `web/src/hooks`,
`legacy/src/lib/finance` → `web/src/lib/finance`), кроме: `app/page.tsx` → `web/src/App.tsx`,
`app/layout.tsx` → `web/src/main.tsx` + `web/index.html`. Ссылки ниже сохранены на `legacy/` как на
источник «как есть». Разделы «как есть» снабжены ссылками на файлы в `legacy/`. Целевые решения
помечены «новое решение» и берутся из контракта этапа (`agent-ctx/D0-DOCS-CONTRACT.md`, раздел 4 и раздел 7).
Маршруты API и полный список действий — `docs/04-api-contract.md`; здесь перечислены только действия,
которые вызывает интерфейс.

---

## 1. Общее устройство («как есть»)

### 1.1. Одностраничное приложение без маршрутизатора

- Приложение — одна страница без маршрутизатора. Корневой компонент `Home` в `legacy/src/app/page.tsx`
  (в `web/` — корневой компонент `App` в `web/src/App.tsx`) держит состояние `activeTab` типа `TabId`
  и переключает вкладки обычным `switch` в `renderTabContent()` (`legacy/src/app/page.tsx`,
  `web/src/App.tsx`).
- `TabId = 'dashboard' | 'transactions' | 'accounts' | 'analytics' | 'budgets' | 'rates' | 'settings'`
  объявлен в `legacy/src/components/finance/layout/app-layout.tsx`. Вкладка «Курсы валют» (`rates`)
  появляется в навигации только при `finstat-currency-enabled === 'true'` (хук `useNavItems`,
  `legacy/src/components/finance/layout/app-layout.tsx`).
- Вкладки не получают данные через props — читают сторы напрямую (`legacy/agent-setup/skills/finflow-feature-dev/SKILL.md`,
  раздел 2). Единственный способ связи между вкладками — события `window` с префиксом `finstat-` (раздел 1.6).

### 1.2. Последовательность запуска

Порядок экранов: заставка → вход → (онбординг) → главная раскладка (`legacy/src/app/page.tsx`).

1. **Заставка** (пока `!hydrated || splashVisible`). Хук `useHydrated` (`legacy/src/hooks/use-hydrated.ts`)
   сигнализирует о монтировании на клиенте. Заставка рисует логотип, прогресс и четыре проверки
   `SYSTEM_CHECKS`: «Интерфейс», «База данных», «Настройки», «Курсы валют»; минимальное время показа
   `MIN_SPLASH_DURATION_MS = 4000`. Только «База данных» — настоящий вызов `apiPost('healthCheck')`;
   остальные проверки имитируются задержками (`legacy/src/app/page.tsx`).
2. **Ошибка проверки базы.** Если `healthCheck` не прошёл, заставка не исчезает и показывает блок
   «Загрузка остановлена» с тремя действиями: «Восстановить из резервной копии» (открывает
   `RestoreBackupDialog`, после успешного восстановления проверки запускаются заново), «Попробовать
   исправить автоматически» (перезапуск проверок) и неактивная кнопка «Приложение заблокировано»
   (`legacy/src/app/page.tsx`). Диалог восстановления — `legacy/src/components/finance/settings/restore-backup-dialog.tsx`;
   без сессии он сначала показывает вход администратора.
3. **Вход.** После заставки, если `!isAuthenticated`, показывается `LoginScreen`
   (`legacy/src/components/finance/auth/login-screen.tsx`). Состояние входа определяется на монтировании
   вызовом `loadAuth()` → `apiPost('getAuth')`; сессия живёт в HttpOnly-cookie (`legacy/src/lib/finance/auth-store.ts`).
4. **Загрузка данных.** После входа `initializeFromDB()` (`apiGet`) заполняет стор финансов
   (`legacy/src/app/page.tsx`, `legacy/src/lib/finance/store.ts`). Пока `isLoading` — экран
   «Загрузка данных...» с пульсирующей иконкой. Параллельно запускается разовая миграция настроек
   `migrateLocalStorageToDB()` (`legacy/src/lib/finance/settings-utils.ts`) и генерация повторяющихся
   транзакций `generateRecurringTransactions()`; если созданы новые операции, показывается toast
   «Повторяющиеся транзакции» (`legacy/src/app/page.tsx`). В legacy замысел не работал: клиент читал
   поле ответа `count`, сервер отдаёт `createdCount`; в `web/` исправлено правкой W1 (03.12.2026):
   клиент читает `createdCount`, тост показывается и данные перечитываются
   (раздел 7, пункт 15).
5. **Онбординг.** Если `hydrated && isAuthenticated && !onboardingCompleted`, поверх раскладки
   открывается `OnboardingModal` — 5 шагов-слайдов с кнопками «Назад/Далее/Пропустить»; закрытие
   («Начать использование», пропуск или клик по фону) вызывает `completeOnboarding()` →
   `apiPost('completeOnboarding')` (`legacy/src/components/finance/auth/onboarding-modal.tsx`,
   `legacy/src/lib/finance/auth-store.ts`).
6. **Главная раскладка.** `AppLayout` + содержимое активной вкладки + глобальный диалог
   `TransactionFormDialog` + `OnboardingModal` (`legacy/src/app/page.tsx`).

**Режим обслуживания.** Ответ `503` на любой запрос `/api/data` (сервер восстанавливается из копии)
не сбрасывает вход: интерфейс показывает полноэкранную заглушку «Идёт восстановление из резервной копии»
с пояснением, что сессия сохранена, и опрашивает `healthCheck` каждые 3 секунды; после ответа данные
перечитываются (`legacy/src/app/page.tsx`, `legacy/src/lib/finance/api.ts`).

### 1.3. Провайдеры и тема

- `Providers` (`legacy/src/components/providers/providers.tsx`) оборачивает приложение в
  `ThemeProvider` из `next-themes`: `attribute="class"`, `defaultTheme="system"`, `enableSystem`.
  Класс `dark` ставится на `<html>`. Переключение темы — `setTheme('light' | 'dark')`
  (кнопка в сайдбаре `ThemeToggle` и карточка в «Настройки → Внешний вид»).
- `layout.tsx` (`legacy/src/app/layout.tsx`) подключает шрифты Geist/Geist Mono через `next/font/google`
  (покрывают только латиницу), задаёт `lang="ru"` и монтирует `Toaster`
  (`legacy/src/components/ui/toaster.tsx`) поверх всего.
- HTML-метаданные (`metadata`, иконка) задаются в `legacy/src/app/layout.tsx` средствами Next.js.

### 1.4. Состояние: два Zustand-стора

**`useFinanceStore`** — `legacy/src/lib/finance/store.ts`. Данные пользователя и действия над ними.

| Поле состояния | Тип | Содержание |
|---|---|---|
| `accounts` | `Account[]` | Счета (`legacy/src/lib/finance/types.ts`) |
| `transactions` | `Transaction[]` | Операции, отсортированы по дате по убыванию |
| `categories` | `Category[]` | Категории |
| `budgets` | `Budget[]` | Бюджеты по месяцам `yyyy-MM` |
| `goals` | `Goal[]` | Цели |
| `recurringTransactions` | `RecurringTransaction[]` | Регулярные платежи |
| `transactionPeriod` | `TransactionPeriod` | `this-month` (по умолчанию), `this-year`, `all-time` |
| `isInitialized`, `isLoading` | `boolean` | Служебные флаги |

Действия (все ходят через `apiPost`, обновление оптимистичное — сначала `set`, затем запрос;
при сбое локальное состояние сохраняется): `initializeFromDB` (GET `/api/data`), `initializeDemoData`
(действие `initializeDemo`; объявлено, из интерфейса не вызывается — см. раздел 7), `addAccount`,
`updateAccount`, `deleteAccount`, `addTransaction` (после ответа перечитывает все данные ради балансов),
`updateTransaction`, `deleteTransaction`, `addBudget`, `updateBudget`, `deleteBudget`, `addGoal`,
`updateGoal`, `deleteGoal`, `addToGoal`, `addRecurringTransaction`, `updateRecurringTransaction`,
`deleteRecurringTransaction`, `toggleRecurringTransaction`, `generateRecurringTransactions` (действие
`generateRecurring`; сервер возвращает `createdCount` — раньше клиент читал `count`, исправлено
правкой W1, раздел 7, пункт 15), `importData` (сервер отвечает `{ success, skipped }` — после
импорта клиент перечитывает данные, правка W1), `resetData`, `clearAllData`,
`addCategory`, `updateCategory`, `deleteCategory`, `setTransactionPeriod`
(`legacy/src/lib/finance/store.ts`).

**`useAuthStore`** — `legacy/src/lib/finance/auth-store.ts`. Вход, сессия и настройки пользователя.

| Поле состояния | Тип / значение по умолчанию | Содержание |
|---|---|---|
| `isAuthenticated` | `false` | Есть сессия |
| `user` | `null` | `SessionUser { id, name, role: 'admin' \| 'user' }` |
| `isAdmin` | `false` | `user.role === 'admin'` |
| `isFirstLaunch` | `true` | Нет ни одной учётной записи (из `getAuth`) |
| `onboardingCompleted` | `false` | Онбординг пройден |
| `aiEnabled` | `false` | AI включён |
| `transactionPeriod` | `'this-month'` | Период операций (серверная копия) |
| `aiProviders`, `activeAiProvider` | `[]`, `''` | Провайдеры AI (JSON-строка с сервера) |
| `userName` | `''` | Имя пользователя |
| `skipDemoData` | `false` | Ставится `true` при регистрации новой записи |
| `isLoading` | `true` | Идёт `loadAuth` |

Действия: `loadAuth` (действие `getAuth`), `login` / `register` (`POST /api/auth/login`, `/api/auth/register`),
`logout` (`POST /api/auth/logout`, затем событие `finstat-session-expired`), `changePassword`
(действие `changePassword`), `sessionExpired` (вызывается из `api.ts` при 401), `completeOnboarding`,
`setAiEnabled`, `setTransactionPeriod`, `setAiProviders`, `setUserName` — последние пять обновляют
состояние оптимистично и подтверждают серверными действиями `completeOnboarding`, `setAiEnabled`,
`setTransactionPeriod`, `setAiProviders`, `setUserName` (`legacy/src/lib/finance/auth-store.ts`).

### 1.5. Помощники API и показ ошибок

Все запросы данных идут через `legacy/src/lib/finance/api.ts` (прямые `fetch('/api/data')` запрещены —
`legacy/agent-setup/skills/finflow-feature-dev/SKILL.md`, раздел «Вход и владелец данных»):

| Помощник | Запрос | Поведение |
|---|---|---|
| `apiPost(action, data?, options?)` | `POST /api/data`, тело `{ action, ...data }` | Разбор ответа, бросает `ApiError` при не-2xx |
| `apiGet()` | `GET /api/data` | Все данные пользователя |

Обработка ответов (`parseResponse`):

- `401` — сессии нет или истекла: вызывается `useAuthStore.getState().sessionExpired()` (сброс входа)
  и отправляется событие `finstat-session-expired`; бросается `ApiError(401, message)`. Опция
  `keepSessionOn401` отменяет сброс — используется только для `restoreBackup`, где `401` означает
  неверный пароль администратора при действующей сессии (`legacy/src/lib/finance/api.ts`,
  `legacy/src/lib/finance/backup-utils.ts`).
- `503` — режим обслуживания: вход сохраняется, отправляется событие `finstat-maintenance`
  с `detail: { message }`; бросается `ApiError(503, message)`.
- Прочие статусы — `ApiError(status, message)`; текст берётся из поля `error` JSON-ответа сервера,
  при непарсируемом теле — «Ошибка запроса (статус)».

`ApiError { name: 'ApiError', status: number, message: string }` (`legacy/src/lib/finance/api.ts`).

**Показ ошибок в интерфейсе:** компоненты ловят `ApiError` и показывают текст через toast
(`useToast`, `variant: 'destructive'`) — так сделано в администрировании и разделе копий
(`legacy/src/components/finance/settings/admin-tab.tsx`, `legacy/src/components/finance/settings/backup-section.tsx`,
помощник `getErrorMessage(e, fallback)`); в формах (вход, смена пароля, сброс пароля, восстановление)
текст ошибки выводится в самом диалоге (`legacy/src/components/finance/auth/login-screen.tsx`,
`legacy/src/components/finance/auth/change-password-dialog.tsx`). Данные вкладок при сбое не показывают
отдельных экранов ошибки — стор сохраняет оптимистичное состояние.

### 1.6. Глобальные события `window` (префикс `finstat-`)

В legacy события носили префикс `finflow-`; при переименовании (R5-5) события переименованы
с обеих сторон — отправляющих и слушающих, прежних имён не осталось. Исключение — строка
`finflow-custom-icons-changed` в таблице: это событие существует только в legacy и не переносится.

| Событие | `detail` | Кто отправляет | Кто слушает |
|---|---|---|---|
| `finstat-navigate` | `TabId` | `legacy/src/components/finance/ui/notification-bell.tsx` (переход к «Бюджет»/«Счета»), `legacy/src/components/finance/dashboard/dashboard-tab.tsx` (карточки приветствия, инсайты, «Все»), `legacy/src/components/finance/accounts/accounts-tab.tsx` (клик по счёту) | `legacy/src/app/page.tsx` — смена вкладки |
| `finstat-status-content` | `{ content: ReactNode \| null }` | `legacy/src/components/finance/transactions/transactions-tab.tsx` (итоги фильтра), `legacy/src/components/finance/budgets/budgets-tab.tsx` (навигация по месяцам), `legacy/src/components/finance/analytics/analytics-tab.tsx` (переключатель периода) | `legacy/src/app/page.tsx` — содержимое строки состояния в шапке |
| `finstat-filter-account` | `{ accountId }` | `legacy/src/components/finance/accounts/accounts-tab.tsx` (клик по счёту) | `legacy/src/components/finance/transactions/transactions-tab.tsx` — устанавливает фильтр по счёту |
| `finstat-session-expired` | — | `legacy/src/lib/finance/api.ts` (ответ 401), `legacy/src/lib/finance/auth-store.ts` (`logout`, `sessionExpired`) | `legacy/src/app/page.tsx` — очистка данных предыдущего пользователя в `useFinanceStore` и возврат на «Обзор» |
| `finstat-maintenance` | `{ message }` | `legacy/src/lib/finance/api.ts` (ответ 503) | `legacy/src/app/page.tsx` — полноэкранная заглушка обслуживания |
| `finflow-custom-icons-changed` | — | `saveCustomIcon` в `legacy/src/lib/finance/category-icon.tsx` | `CustomSvgIcon` в том же файле — перерисовка пользовательских иконок; в `web/` события нет — иконки `custom:` хранятся в самой категории, отрисовка через локальный `CategoryIcon` в `settings-tab.tsx` и ветку `custom:` в `dashboard-tab.tsx` (правка W2) |

Правило: вкладка, кладущая содержимое в строку состояния, обязана вернуть очистку (`content: null`)
в `useEffect` при уходе со вкладки (`legacy/agent-setup/skills/finflow-feature-dev/SKILL.md`, раздел 3;
образцы — `transactions-tab.tsx`, `analytics-tab.tsx`).

Кроме именованных событий, включение конвертера валют (`finstat-currency-enabled`) перечитывается по
нативным событиям `storage` и `focus` в `useNavItems` (`legacy/src/components/finance/layout/app-layout.tsx`)
и в `CurrencyBalanceCard` (`legacy/src/components/finance/dashboard/dashboard-tab.tsx`).

### 1.7. Хуки

| Хук | Файл | Назначение |
|---|---|---|
| `useHydrated` | `legacy/src/hooks/use-hydrated.ts` | `true` после первого кадра на клиенте; до этого вкладки показывают скелетоны |
| `useIsMobile` | `legacy/src/hooks/use-mobile.ts` | `window.innerWidth < 768` (`MOBILE_BREAKPOINT`); переключение сайдбар/нижняя панель |
| `useToast` | `legacy/src/hooks/use-toast.ts` | Очередь toast (лимит 1); рендер — `Toaster` в `layout.tsx` (в `web/` — в `web/src/main.tsx`) |

---

## 2. Экраны («как есть»)

### 2.1. Вход и регистрация

- **Назначение:** вход по имени и паролю, регистрация новой учётной записи, при первом запуске —
  создание первой записи (она получает роль администратора на сервере).
- **Компонент:** `LoginScreen` — `legacy/src/components/finance/auth/login-screen.tsx`.
- **Данные:** `isFirstLaunch`, `isLoading` из `useAuthStore`.
- **Действия:** `login(name, password)` / `register(name, password)` — `POST /api/auth/login`,
  `/api/auth/register` (`legacy/src/lib/finance/auth-store.ts`); после успеха `loadAuth()` дозагружает
  настройки сессии.
- **Поля и проверки:** имя (при создании — от 2 до 40 символов), пароль (при создании — минимум
  8 символов), подтверждение пароля (только при создании); `autoComplete="username"`,
  `"new-password"` / `"current-password"`; отправка по Enter; показ/скрытие пароля.
- **Состояния:** ошибка — текст красным и «тряска» карточки (`isShaking`); при `isLoading` — скелетон;
  под карточкой подпись «Данные хранятся локально в базе данных SQLite». Режим «Создать запись»
  доступен переключением, кроме первого запуска; возврат к входу — кнопкой.
- **Особенность вёрстки:** фон и поля используют буквальные цвета `white/*` и `slate-*` — карточка
  всегда тёмная, независимо от темы (отклонение от токенов, см. разделы 5 и 7).

**Импорт базы прежней версии (новое решение, R5-1c, только в окне Tauri):** на экране первой регистрации
(`isCreateAdmin`) под основной кнопкой — вторичная ghost-кнопка «Импортировать из прежней версии»
с иконкой; показывается только при `isDesktop()` (`web/src/lib/finance/api.ts`), в браузере её нет.
- **Компонент и вызов:** `LoginScreen` — `web/src/components/finance/auth/login-screen.tsx`;
  обращение через `importLegacyDatabase()` из `web/src/lib/finance/api.ts` — в окне команда IPC
  `import_legacy_database` (`docs/04-api-contract.md`, раздел 5), файл прежней базы (`*.db`)
  выбирает нативный диалог десктопа.
- **Подтверждение:** `AlertDialog` «Импортировать базу прежней версии?» — выбирается файл базы
  прежней версии, пустая база приложения заменяется данными прежней версии (учётные записи, счета
  и операции сохранятся), вход после импорта — под учётной записью и паролем прежней версии;
  исходный файл не изменяется, действие нельзя отменить. Пока импорт идёт, диалог не закрывается
  (крутится спиннер); «Отмена» и закрытие недоступны во время импорта.
- **Результат:** успех — сообщение над формой («База прежней версии импортирована: пользователей
  N, счетов M, операций K. Войдите под учётной записью прежней версии»), форма очищается,
  `loadAuth()` снимает признак первого запуска — остаётся экран входа. Ошибка — существующая красная
  строка и «тряска» карточки. Отмена выбора файла в диалоге десктопа — не ошибка: подтверждение
  молча закрывается.

### 2.2. Главная раскладка

- **Назначение:** каркас приложения — навигация, шапка, строка состояния, мобильная панель.
- **Компонент:** `AppLayout` — `legacy/src/components/finance/layout/app-layout.tsx`; переключение
  десктоп/мобильный — `useIsMobile` (768 px).

**Десктоп (сайдбар `DesktopSidebar`, фиксированный, ширина 216 px, `bg-sidebar` + `sidebar-gradient`):**

- Шапка с логотипом «FinStat» («Stat» — цветом `text-primary`; в legacy было «FinFlow»/«Flow»)
  и подписью «Финансовый трекер».
- Раздел «Навигация»: пункты из `ALL_NAV_ITEMS` — Обзор, Транзакции, Счета, Бюджет, Аналитика,
  Курсы валют (последний — только при включённом конвертере валют). Активный пункт — `bg-primary/10`,
  `text-primary` и вертикальная полоса-индикатор.
- Блок действий: меню «Экспорт» (Экспорт JSON / Экспорт CSV — `exportToJSON` / `exportToCSV` +
  `downloadFile` из `legacy/src/lib/finance/utils.ts`), кнопка «Настройки» (`onTabChange('settings')`),
  `ThemeToggle` — переключатель тёмной/светлой темы.
- Меню пользователя: аватар с инициалами (`UserAvatar`), имя и роль («Администратор»/«Пользователь»);
  пункты «Сменить пароль» (открывает `ChangePasswordDialog`) и «Выйти» (`logout()`; полная перезагрузка
  страницы не используется — экран входа показывается по состоянию стора).
- Прокрутка навигации — `OverlayScrollContainer` (`legacy/src/components/ui/overlay-scroll-container.tsx`),
  нативные скроллбары скрыты глобально (`legacy/src/app/globals.css`).

**Шапка содержимого `ContentHeader` (`sticky top-0 z-20`, высота 56 px, непрозрачный `bg-background`):**

- Слева — раздел-«хлебная крошка» из `TAB_SECTIONS` (Главная / Финансы / Планирование / Аналитика /
  Система) и анимированный заголовок вкладки из `TAB_TITLES`.
- Справа — `statusContent` из события `finstat-status-content`, `NotificationBell` (только десктоп),
  меню экспорта (только мобильный), кнопка «Добавить» — открывает глобальный `TransactionFormDialog`
  (`legacy/src/app/page.tsx`).

**Строка состояния `StatusBar` (только десктоп, `sticky bottom-0 z-20`):**

- Стеклянный фон (`bg-card/50 backdrop-blur-2xl`, класс `status-bar-glass`); справа дата и время
  `ru-RU`, обновление каждую секунду.

**Мобильный (`MobileBottomBar`, `fixed bottom-0`, стеклянная панель + `pb-safe` для выреза):**

- Основные вкладки `PRIMARY_IDS = ['dashboard', 'transactions', 'analytics']` — иконка + подпись,
  активная — полоса-индикатор сверху (`layoutId="mobile-tab-indicator"`).
- Кнопка «Ещё» — выпадающее меню со второстепенными вкладками (Счета, Бюджет и, при включении,
  Курсы валют). Пункта «Настройки» там нет — см. раздел 7.
- Контент: `ContentHeader` + прокручиваемая область с анимацией смены вкладки + нижняя панель;
  строка состояния на мобильных отсутствует.

### 2.3. Обзор

- **Назначение:** сводка финансов за месяц: балансы, динамика, категории, цели, последние операции.
- **Компонент:** `DashboardTab` — `legacy/src/components/finance/dashboard/dashboard-tab.tsx`.
- **Данные:** `accounts`, `transactions`, `categories`, `budgets`, `goals`, `recurringTransactions`
  из `useFinanceStore`; тема — `useTheme` (цвета сетки и подписей осей графиков).
- **Блоки:**
  - Карточка приветствия (если нет счетов и операций): три шага-кнопки «Добавьте счёт»,
    «Запишите транзакцию», «Установите бюджет» — переходы событием `finstat-navigate`.
  - Три сводные карточки: «Общий баланс» (`CurrencyBalanceCard`, `getTotalBalance`; при включённом
    конвертере клик циклически меняет валюту RUB → USD → EUR → CNY, курсы — `fetch('/api/currency')`),
    «Доходы за месяц» и «Расходы за месяц» с изменением в процентах к прошлому месяцу
    (`getMonthlyIncome` / `getMonthlyExpenses`, `AnimatedCounter`). Если за текущий месяц операций нет,
    показатели берутся за последний месяц с данными (`activeMonthDate`) и показывается жёлтая
    информационная полоса «Нет данных за текущий месяц…».
  - «Инсайты» (5 плиток): топ категория (`getTopSpendingCategory`), средний расход в день
    (`getDailyAverageSpend`), статус бюджетов (`getBudgetStatus`, клик — переход к «Бюджету»),
    «Без крупных трат» (`getDaysSinceLastLargeExpense`, порог 5 000 ₽), ближайший автоплатёж
    (расчёт по активным `recurringTransactions`, клик открывает `RecurringTransactionsDialog`).
  - «Динамика баланса» — `AreaChart` из Recharts за 6 месяцев (`getMonthlyData`), подпись «Сегодня»
    на текущем месяце, свой tooltip.
  - «Категории расходов» — `DonutChart` (`legacy/src/components/ui/donut-chart.tsx`) по
    `getCategoryTotals` + интерактивная легенда (6 пунктов).
  - «Финансовые цели»: карточки с кольцом прогресса и дедлайном; диалоги `GoalFormDialog`,
    `AddFundsDialog`, `DeleteGoalDialog` (`legacy/src/components/finance/goals/goal-dialog.tsx`;
    действия `addGoal`, `updateGoal`, `addToGoal`, `deleteGoal`).
  - «Последние транзакции» (5 записей, `formatTransactionAmount`) и «Норма сбережений»
    (кольцевой индикатор, порты цвета 10 % / 30 %). Иконка категории — Lucide-имя или
    `custom:`-иконка (data URL из самой категории, `<img>`, правка W2; в legacy — `CategoryIcon`).
- **Состояния:** до гидратации — `DashboardSkeleton` (скелетоны всех блоков).
- **Мобильные отличия:** сетки перестраиваются (`sm:`, `lg:`); кнопка «Добавить» (средства цели)
  всегда видна на мобильных (`sm:hidden` на десктопе обратный).

### 2.4. Операции

- **Назначение:** список операций с фильтрами, поиском, группировкой по датам, массовым удалением.
- **Компонент:** `TransactionsTab` — `legacy/src/components/finance/transactions/transactions-tab.tsx`.
- **Данные:** `transactions`, `categories`, `accounts`, `transactionPeriod` из `useFinanceStore`.
- **Фильтры (закреплённая панель `sticky top-0 z-20`):** поиск по описанию; тип (все/доходы/расходы/
  переводы); категория; счёт (учитывает и счёт получателя перевода); период — `this-month`,
  `last-month`, `last-3-months`, `this-year`, `all-time`, `custom` (свой диапазон через `PeriodSelector`
  в `Popover`). По умолчанию применяется `transactionPeriod` из стора; ручное изменение фильтра
  его перекрывает. Кнопка «Сбросить» при активных фильтрах; счётчик «N из M».
- **Список:** группировка по датам (`groupByDate`) с подписями «Сегодня, 12 марта» и итогом группы
  (`computeGroupTotal` — переводы не влияют на итог). Десктоп — таблица из `keep-react`
  (Описание / Категория / Счёт / Сумма + действия), пагинация по 25 записей (`PAGE_SIZE`) с номерами
  и многоточием. Мобильный — карточки `TransactionCard` с разделителями `DateSeparatorMobile` и
  компактной пагинацией.
- **Действия:** копирование операции (`addTransaction` с новой датой + toast «Транзакция скопирована»),
  редактирование (`TransactionFormDialog`), удаление одной (`AlertDialog` + `deleteTransaction`),
  режим множественного выбора (чекбоксы, «Выбрать все/Снять все»), массовое удаление
  (`AlertDialog` + последовательный `deleteTransaction` для каждого выбранного) с плавающей панелью
  «Выбрано: N».
- **Диалог:** `TransactionFormDialog` — `legacy/src/components/finance/transactions/transaction-form-dialog.tsx`;
  тип (Расход/Доход/Перевод — три кнопки), сумма (число, больше 0), описание, категория (фильтруется
  по типу; для перевода — расходные), счёт, счёт получения (для перевода, должен отличаться), дата
  (`PeriodSelector mode="single"` в `Popover`). Ошибки валидации — под полями.
- **Строка состояния:** итоги фильтра «Доходы · Расходы · Итого» через `finstat-status-content`.
- **События:** слушает `finstat-filter-account` (фильтр по счёту из вкладки «Счета»).
- **Состояния:** пустой результат — `EmptyState` «Нет транзакций / Попробуйте изменить фильтры…»;
  до гидратации — скелетон.
- **Особенность:** таблица и бейджи — из `keep-react`, с классами `metal-*`, для которых в тёмной теме
  есть точечные переопределения (разделы 5 и 7).

### 2.5. Счета

- **Назначение:** список счетов с балансами, кредитные карты с полями платежа, переход к операциям счёта.
- **Компонент:** `AccountsTab` — `legacy/src/components/finance/accounts/accounts-tab.tsx`.
- **Данные:** `accounts`, `transactions` (для сводки), `useFinanceStore`; цвета — `ACCOUNT_COLORS`
  из `legacy/src/lib/finance/constants.ts`.
- **Блоки:** сводка (общий баланс `getTotalBalance`, изменение `getBalanceChange`, состав по типам
  `getAccountTypeSummary`); переключатель вида «карточки/список» (сохраняется в
  `finstat-accounts-view`, значения `card` | `list`, по умолчанию `list`); сортировка по имени,
  балансу, типу.
- **Карточка счёта:** иконка и подпись типа (`cash`, `bank`, `card`, `savings`, `investment`, `credit`),
  баланс, признак «исключён из баланса» (`excludeFromBalance`); для кредита — лимит, процентная ставка,
  льготный период (`gracePeriodDays`, предупреждение при остатке ≤ 7 дней), «Платёж N-го числа»
  (`paymentDueDay`), минимальный платёж, полоса использования лимита. Клик по карточке —
  `finstat-navigate` на «Транзакции» + `finstat-filter-account`.
- **Диалоги:** `AccountFormDialog` (внутри `accounts-tab.tsx`) — название, тип из шести, начальный
  баланс, цвет из `ACCOUNT_COLORS`, переключатель «Не учитывать в балансе»; при типе `credit` —
  кредитный лимит, ставка, льготный период, день платежа (приводится к 1…31), минимальный платёж.
  Удаление — `AlertDialog` (`deleteAccount`).
- **Действия стора:** `addAccount`, `updateAccount`, `deleteAccount`.
- **Состояния:** до гидратации — скелетон; пустой список — приглашение создать первый счёт.
- **Мобильные отличия:** сетка карточек в одну колонку; действия карточки доступны без наведения.

### 2.6. Бюджет

- **Назначение:** лимиты расходов по категориям на месяц и контроль исполнения.
- **Компонент:** `BudgetsTab` — `legacy/src/components/finance/budgets/budgets-tab.tsx`.
- **Данные:** `budgets`, `transactions`, `categories` из `useFinanceStore`; расходы по категории за
  месяц — `getExpensesByCategoryForMonth`.
- **Блоки:** навигация по месяцам (стрелки ← →, подпись месяца; передаётся в строку состояния через
  `finstat-status-content`); сводка; карточки бюджетов с прогрессом: цвет 70 % — зелёный, 70–89 % —
  жёлтый, ≥ 90 % — красный; подписи «В норме / Внимание / Почти лимит / Превышен!»
  (`getProgressColor`, `getProgressLabel`); сортировка по сумме, тратам, остатку.
- **Диалоги:** `BudgetFormDialog` — категория (только расходные без бюджета на выбранный месяц при
  создании), сумма больше 0; удаление — `AlertDialog`.
- **Календарь месяца:** открывается в портал (`createPortal`, `legacy/src/components/finance/budgets/budgets-tab.tsx`,
  строка 980).
- **Действия стора:** `addBudget`, `updateBudget`, `deleteBudget`.
- **Мобильные отличия:** карточки в одну колонку, навигация месяцами остаётся в строке состояния
  (в шапке).

### 2.7. Аналитика

- **Назначение:** сводные графики за выбранный период.
- **Компонент:** `AnalyticsTab` — `legacy/src/components/finance/analytics/analytics-tab.tsx`.
- **Данные:** `transactions`, `categories`, `accounts`; периоды `Period`: `this-month`, `last-month`,
  `3months`, `6months` (по умолчанию), `year`, `all`.
- **Переключатель периода** живёт в строке состояния (событие `finstat-status-content`); если за
  текущий месяц операций нет, период автоматически меняется на 6 месяцев.
- **Блоки:** «Доходы vs Расходы» — `BarChart` (месячные агрегаты `getMonthlyData`; для месячных
  периодов — дневные столбцы); «Расходы по категориям» и «Источники доходов» — `DonutChart` с
  легендами; «Динамика расходов» — `AreaChart` со скользящим средним; «Крупнейшие расходы» — список;
  «Финансовое здоровье» — сводная карточка. Свой tooltip для каждого типа графика.
- **Состояния:** пустой период — заглушки с иконкой внутри карточек; до гидратации — скелетон.

### 2.8. Курсы валют

- **Назначение:** курсы валют и показатели ЦБ РФ; видно только при включённом конвертере
  (`finstat-currency-enabled === 'true'`, `useNavItems` в `legacy/src/components/finance/layout/app-layout.tsx`).
- **Компонент:** `CurrencyRatesTab` — `legacy/src/components/finance/currency/currency-rates-tab.tsx`.
- **Данные:** `fetch('/api/currency?indicators=true')` — курсы, `source: 'cbr' | 'fallback'`,
  показатели ЦБ; история — `fetch('/api/currency?history=true&currency=...&days=30...')`.
  Запросы идут напрямую через `fetch`, не через `apiPost` (в `web/` — с префиксом `API_BASE_URL`,
  раздел 8.2; маршрут не требует сессии — не проверено, см. раздел 9).
- **Блоки:** карточки курсов (USD, EUR, CNY) с изменением; «Показатели ЦБ РФ» (ключевая ставка и др.);
  график с вкладками «Валюты / Ставка / RUONIA» (история за 30 дней, цвет по вкладке);
  блок «Источники данных» (ЦБ РФ, cbr.ru/DailyInfoWebServ).
- **Состояния:** загрузка — `RatesSkeleton`; ошибка и нет данных — `OfflineState` с кнопкой
  «Повторить попытку»; автоматическое обновление каждые 10 минут; при `source === 'fallback'`
  показывается предупреждение.

### 2.9. Настройки

- **Назначение:** все пользовательские настройки, категории, данные, копии, администрирование.
- **Компонент:** `SettingsTab` — `legacy/src/components/finance/settings/settings-tab.tsx`.
- **Навигация:** закреплённая панель подвкладок (`sticky top-0 z-10 bg-background`); на десктопе —
  `Tabs`, на мобильных — выпадающий `Select`. Подвкладки (`SETTINGS_SUB_TABS`): Категории, Общие,
  Внешний вид, Уведомления, Данные, Валюта, Администрирование (только при `isAdmin`), О приложении.
- **Загрузка:** при монтировании `loadAllSettings()` — значения из таблицы `Setting` перекрывают
  `localStorage`, затем применяются к DOM (`legacy/src/components/finance/settings/settings-tab.tsx`,
  `legacy/src/lib/finance/settings-utils.ts`).

Подвкладки:

| Подвкладка | Содержание | Ключи настроек / действия |
|---|---|---|
| Категории | Два списка (расходы/доходы) с поиском; создание, правка, удаление | `addCategory`, `updateCategory`, `deleteCategoryWithAction` (режим `move` — перенос операций в другую категорию, `delete` — удаление данных; после — `initializeFromDB`) |
| Общие | Вкладка при запуске; период операций по умолчанию; формат чисел; формат даты; начало недели; подтверждение удаления | `default-tab`, `transaction-period` (дополнительно `setTransactionPeriod` стора), `number-format`, `date-format`, `week-start`, `confirm-delete` |
| Внешний вид | Акцентный цвет (11 пресетов `ACCENT_COLORS`), тема светлая/тёмная, размер шрифта, масштаб интерфейса, шрифт | `accent-color`, тема — `next-themes` (ключ `theme`), `font-size`, `ui-scale`, `font-family`, `custom-font-name`, `custom-font-data` |
| Уведомления | Уведомления о бюджете; напоминания о платежах; за сколько дней; звук | `budget-notifications`, `credit-reminders`, `reminder-days`, `notification-sound` |
| Данные | Статистика (счётчики всех сущностей); экспорт JSON/CSV; «Сбросить данные» (администратору) / «Демо-данные»; «Очистить все данные» (администратору) / «Сбросить мои данные»; настройки отображения; раздел копий (администратору) | `resetData`, `clearAllData` (действия API), `display-*` (5 ключей), `BackupSection` |
| Валюта | Базовая валюта (RUB/USD/EUR/CNY); включение конвертера | `base-currency`, `currency-enabled` |
| Администрирование | Управление учётными записями (раздел 2.10) | `listUsers`, `setUserRole`, `setUserPassword`, `deleteUser` |
| О приложении | Версия v1.0.0, сведения о стеке; переключатель «Показывать прогресс» бюджетов | `display-showBudgetProgress` |

- **Диалоги категорий:** создание/правка — название, тип, иконка (20 имён Lucide из `ICON_OPTIONS`
  или файл `.png/.ico/.svg` → data URL с префиксом `custom:`), цвет из `COLOR_OPTIONS` (16 цветов),
  предпросмотр; удаление — `DeleteCategoryDialog` с выбором «Перенести в другую категорию» /
  «Удалить данные» (`legacy/src/components/finance/settings/settings-tab.tsx`); менеджер категорий
  `CategoryManagementModal` с поиском и счётчиками операций.
- **Состояния:** до гидратации — `SettingsSkeleton`.

### 2.10. Администрирование

- **Назначение:** управление учётными записями (только администратор; сервер проверяет права,
  интерфейс скрывает подвкладку при `!isAdmin`).
- **Компонент:** `AdminSection` — `legacy/src/components/finance/settings/admin-tab.tsx`.
- **Данные и действия:** `listUsers` (список `{ id, name, role, createdAt }`), `setUserRole`
  (смена роли селектом; у себя роль менять нельзя — «Роль нельзя изменить у себя», бейдж «Это вы»),
  `setUserPassword` (диалог `ResetPasswordDialog`: новый пароль минимум 8 символов и подтверждение),
  `deleteUser` (подтверждение `AlertDialog`; сама запись и все её данные удаляются).
- **Состояния:** загрузка («Загрузка списка…»), пустой список («Список пользователей пуст»), ошибки —
  toast `destructive` с текстом сервера. Подпись «Последний администратор не может быть удалён или
  лишён роли»; после каждой операции список перечитывается.

### 2.11. Резервные копии и восстановление

- **Назначение:** создание копий, расписание, FTP, скачивание, восстановление. Действия сервера
  доступны только администратору; пароль FTP никогда не возвращается — только признак `passwordSet`.
- **Компоненты:** `BackupSection` — `legacy/src/components/finance/settings/backup-section.tsx`;
  `BackupSettingsForm` — `legacy/src/components/finance/settings/backup-settings-form.tsx`;
  `BackupList` — `legacy/src/components/finance/settings/backup-list.tsx`;
  `RestoreBackupDialog` — `legacy/src/components/finance/settings/restore-backup-dialog.tsx`.
  Клиентские помощники — `legacy/src/lib/finance/backup-utils.ts` (типы `BackupItem`, `BackupSettings`,
  `BackupKind = 'scheduled' | 'manual' | 'safety'`, `BackupFtpStatus`, `FtpSecureMode`, подписи
  `BACKUP_KIND_LABELS`, `BACKUP_FTP_STATUS_LABELS`, `formatBackupSize`).
- **Действия API:** `getBackupSettings`, `setBackupSettings` (частичное обновление; `ftp.password`:
  строка — задать новый, пустая строка — удалить, отсутствие — не менять), `testFtpConnection`
  (проверяет сохранённые параметры — перед проверкой настройки нужно сохранить), `listBackups`
  (список + `nextRunAt` + каталог копий `dataDir`), `createBackupNow`, `retryBackupUpload`
  (статус обновляется асинхронно — список перечитывается сразу и через 3 секунды), `deleteBackup`
  (удаляет только локальный файл, FTP-копия не трогается), `restoreBackup(backupId, password)` с
  опцией `keepSessionOn401` (`legacy/src/lib/finance/backup-utils.ts`).
- **`BackupSection`:** кнопка «Создать копию сейчас»; карточки «Следующая копия по расписанию»
  и «Каталог копий»; форма настроек; история копий. Загрузка и ошибка списка показываются внутри
  карточки, ошибка — с кнопкой «Повторить».
- **`BackupSettingsForm`:** расписание (`scheduleEnabled`, время `HH:MM`, часовой пояс), локальные
  копии (`localEnabled`, `localKeepDays` — целое ≥ 0), FTP (`ftpEnabled`, хост, порт, пользователь,
  пароль, режим `FtpSecureMode = 'none' | 'explicit' | 'implicit'`, удалённый путь; плейсхолдер
  `/finstat-backups`).
- **`BackupList`:** строка копии — дата, время, размер (`formatBackupSize`), вид (подписи
  «По расписанию / Вручную / Перед восстановлением»), статус FTP («FTP выключен / Ожидает отправки /
  Отправляется / Отправлено на FTP / Ошибка FTP», цвета по статусу); действия: скачать
  (`downloadBackupFile` — blob-загрузка, чтобы показать текст ошибки сервера), повторить отправку,
  удалить (подтверждение), восстановить (открывает `RestoreBackupDialog`). Пустой список —
  «Резервных копий пока нет».
- **`RestoreBackupDialog`:** шаги `login` → `pick` → `success`. Без сессии — вход администратора
  (не-администратор сразу выходит с текстом «Восстановление доступно только администратору»).
  Шаг выбора: список копий (дата · размер · вид), пароль администратора; перед восстановлением
  сервер сохраняет текущее состояние в отдельную копию. Ошибки — текст сервера: `401` — неверный
  пароль, `400` — копия другой версии, `500` — причина на русском. После успеха — шаг `success`
  со счётчиками (пользователи/счета/транзакции из `RestoreBackupResult`), затем
  `initializeFromDB()` и `loadAllSettings()` — повторный вход не требуется. Тот же диалог открывается
  с экрана блокировки запуска (`legacy/src/app/page.tsx`), там `onRestored` перезапускает проверки.

### 2.12. Смена пароля

- **Назначение:** смена собственного пароля.
- **Компонент:** `ChangePasswordDialog` — `legacy/src/components/finance/auth/change-password-dialog.tsx`;
  открывается из меню пользователя в сайдбаре (`legacy/src/components/finance/layout/app-layout.tsx`).
- **Действие:** `changePassword(currentPassword, newPassword)` из `useAuthStore` → действие API
  `changePassword`.
- **Поля и проверки:** текущий пароль, новый (минимум 8 символов), подтверждение; показ/скрытие;
  `autoComplete`. Успех — toast «Пароль изменён» и закрытие; ошибка — текст в диалоге.
- **Особенность:** компонент пересоздаётся при каждом открытии (`key`), чтобы сбросить форму.

---

## 3. Диалоги и общие компоненты

### 3.1. Общие компоненты `src/components/finance/ui`

| Компонент | Файл | Назначение |
|---|---|---|
| `AnimatedCounter` | `legacy/src/components/finance/ui/animated-counter.tsx` | Анимированный счётчик сумм (ease-out cubic, 1500 мс, формат `formatCurrency`) |
| `NotificationBell` | `legacy/src/components/finance/ui/notification-bell.tsx` | Колокол уведомлений в шапке (раздел 6) |
| `PeriodSelector` | `legacy/src/components/finance/ui/period-selector.tsx` | Календарь выбора даты (`mode: 'single' | 'range'`, пресеты «Сегодня/Эта неделя/Этот месяц…», русские названия, неделя с понедельника) |
| `ScrollIndicator` | `legacy/src/components/finance/ui/scroll-indicator.tsx` | Индикаторы прокрутки; из интерфейса не используется (см. раздел 7); в `web/` не переносится |

### 3.2. Диалоги приложения

| Диалог | Файл | Кто открывает |
|---|---|---|
| `TransactionFormDialog` | `legacy/src/components/finance/transactions/transaction-form-dialog.tsx` | Глобально — кнопка «Добавить» в шапке (`page.tsx`); локально — вкладка «Операции» |
| `GoalFormDialog`, `AddFundsDialog`, `DeleteGoalDialog` | `legacy/src/components/finance/goals/goal-dialog.tsx` | Вкладка «Обзор» |
| `RecurringTransactionsDialog` (и форма/удаление внутри) | `legacy/src/components/finance/recurring/recurring-tab.tsx` | Вкладка «Обзор» (плитка «Ближайший автоплатёж») |
| `ChangePasswordDialog` | `legacy/src/components/finance/auth/change-password-dialog.tsx` | Меню пользователя в сайдбаре |
| `OnboardingModal` | `legacy/src/components/finance/auth/onboarding-modal.tsx` | `page.tsx` после первого входа |
| `AccountFormDialog` (внутри файла) | `legacy/src/components/finance/accounts/accounts-tab.tsx` | Вкладка «Счета» |
| `BudgetFormDialog` (внутри файла) | `legacy/src/components/finance/budgets/budgets-tab.tsx` | Вкладка «Бюджет» |
| Диалоги категорий (внутри файла) | `legacy/src/components/finance/settings/settings-tab.tsx` | Настройки → Категории |
| `ResetPasswordDialog` (внутри файла) | `legacy/src/components/finance/settings/admin-tab.tsx` | Администрирование |
| `BackupSettingsForm`, `BackupList` | `legacy/src/components/finance/settings/backup-settings-form.tsx`, `backup-list.tsx` | Настройки → Данные (копии) |
| `RestoreBackupDialog` | `legacy/src/components/finance/settings/restore-backup-dialog.tsx` | Список копий; экран блокировки запуска |

Единое оформление диалогов: `Dialog` из `legacy/src/components/ui/dialog.tsx` — затемнение фона с блюром
и свечение по границе заданы в `globals.css` (селекторы `[data-radix-dialog-overlay]`,
`[data-radix-dialog-content]`, `--primary-rgb`); новые диалоги берут существующий стиль как образец
(`legacy/agent-setup/skills/finflow-ui-conventions/SKILL.md`, раздел «Модальные окна»).

### 3.3. Примитивы `src/components/ui`, фактически используемые интерфейсом

Список — по импортам в `legacy/src/components/finance/**`, `page.tsx`, `layout.tsx`:

| Файл | Где используется |
|---|---|
| `button.tsx` | Везде (22 файла) |
| `input.tsx`, `label.tsx` | Формы (вход, диалоги, настройки) |
| `card.tsx` | Все вкладки |
| `badge.tsx` | Операции, счета, уведомления, копии |
| `select.tsx` | Фильтры, формы, настройки |
| `dialog.tsx`, `alert-dialog.tsx` | Все диалоги и подтверждения удаления |
| `skeleton.tsx` | Скелетоны загрузки |
| `tooltip.tsx` | Инсайты, подсказки |
| `switch.tsx` | Настройки-переключатели |
| `popover.tsx` | Выбор даты, уведомления |
| `tabs.tsx` | Настройки, категории |
| `progress.tsx` | Цели, норма сбережений |
| `donut-chart.tsx` | Обзор, Аналитика (свой донат на framer-motion) |
| `toaster.tsx` (+ `toast.tsx`, `use-toast.ts`) | Уведомления-тосты |
| `table.tsx` | Счета (список) |
| `slider.tsx` | Настройки (размер шрифта, масштаб) |
| `separator.tsx` | Сайдбар |
| `overlay-scroll-container.tsx` | Сайдбар, контент раскладки |
| `dropdown-menu.tsx` | Экспорт, меню пользователя |
| `checkbox.tsx` | Массовый выбор операций |

Остальные примитивы из `src/components/ui` (accordion, calendar, carousel, chart, command, drawer,
form, sheet, sidebar, sonner и т. д.) интерфейсом не импортируются и при переносе не нужны
(контракт, раздел 7: переносятся только файлы, которые импортирует интерфейс).

### 3.4. Сторонние наборы

- `keep-react` — только во вкладке «Операции»: `Table`, `TableHeader`, `TableBody`, `TableRow`,
  `TableHead`, `TableCell`, `Badge`, `Pagination`, `PaginationItem`, `PaginationList`,
  `PaginationNavigator` (`legacy/src/components/finance/transactions/transactions-tab.tsx`).
- Графики — Recharts напрямую (`AreaChart`, `BarChart`, `PieChart` внутри `DonutChart`), анимации —
  framer-motion (`motion`, `AnimatePresence`), иконки — `lucide-react`, иконки категорий —
  `legacy/src/lib/finance/category-icon.tsx` (`CategoryIcon`, поддержка `custom:` иконок в
  `localStorage`, ключ `finflow-custom-icons`). В `web/` этого файла нет: `custom:`-иконка — data URL
  в самой категории; отрисовка — локальный `CategoryIcon` в
  `web/src/components/finance/settings/settings-tab.tsx` и ветка `custom:` в
  `web/src/components/finance/dashboard/dashboard-tab.tsx` (правка W2, как в legacy); событие
  `finflow-custom-icons-changed` и ключ `finflow-custom-icons` не переносятся.

---

## 4. Настройки

### 4.1. Механизм («как есть»)

- Запись: `persistSetting(key, value)` (`legacy/src/lib/finance/settings-utils.ts`) — пишет в
  `localStorage` ключ `finstat-<key>` и в серверную таблицу `Setting` действием `setSetting`.
  Прямой доступ к `localStorage` для настроек запрещён скиллом (`legacy/agent-setup/skills/finflow-feature-dev/SKILL.md`).
- Переход с FinFlow (R5-5, совместимость): в legacy ключи имели префикс `finflow-`. При запуске
  интерфейса значения ключей `finflow-*` один раз копируются в `finstat-*` (если новых ещё нет),
  старые ключи не удаляются. Ключи, существующие только в legacy (`finflow-ai-chat-*`,
  `finflow-custom-icons`), не переносятся.
- Чтение: `getLocalSetting(key)` (синхронно, localStorage), `loadSettingsFromDB()` (действие
  `getSettings`), `loadAllSettings()` (база → localStorage → возврат карты).
- Разовая миграция `migrateLocalStorageToDB()`: переносит перечисленные в `MIGRATABLE_KEYS` ключи из
  `localStorage` в базу; повтор защищён флагом `finstat-settings-migrated` (`legacy/src/lib/finance/settings-utils.ts`).
  В `MIGRATABLE_KEYS` входит также `finflow-target-currencies`, который больше нигде не читается
  (пробел, раздел 7).
- Настройки, не проходящие через `persistSetting`: тема (`theme` — ключ `next-themes` без префикса),
  вид списка счетов (`finstat-accounts-view`), состояние чата AI (`finflow-ai-chat-messages`,
  `finflow-ai-chat-pdfs` — файл `legacy/src/components/finance/ai/ai-tab.tsx`, из навигации недоступен),
  пользовательские иконки (`finflow-custom-icons`). Ключи `finflow-ai-chat-*` и `finflow-custom-icons`
  существуют только в legacy: в `web/` вкладка AI и модуль `category-icon.tsx` не перенесены
  (раздел 8.1).
- Серверные настройки вне таблицы `Setting`: флаги сессии из `getAuth` (`aiEnabled`, `transactionPeriod`,
  `aiProviders`, `activeAiProvider`, `onboardingCompleted`, `userName`) и настройки копий
  (`getBackupSettings` / `setBackupSettings`) — `legacy/src/lib/finance/auth-store.ts`,
  `legacy/src/lib/finance/backup-utils.ts`.

### 4.2. Таблица настроек

«Ключ localStorage» — ключ с префиксом; «Ключ Setting» — тот же ключ без префикса в серверной таблице
`Setting` (кроме отмеченных).

| Ключ localStorage | Ключ Setting | По умолчанию | Назначение | Где читается |
|---|---|---|---|---|
| `finstat-accent-color` | `accent-color` | `{ hue: 155, chroma: 0.15 }` («Изумруд») | Акцентный цвет (JSON `{hue, chroma}`); применяется как inline-переменные `--primary`, `--ring`, `--chart-1…3`, `--sidebar-*` | `page.tsx` (переприменение при смене темы), `settings-tab.tsx` |
| `finstat-font-size` | `font-size` | `16` | Размер шрифта, px → `documentElement.style.fontSize` | `settings-tab.tsx` |
| `finstat-ui-scale` | `ui-scale` | `100` | Масштаб интерфейса, % → `documentElement.style.zoom` | `settings-tab.tsx` |
| `finstat-font-family` | `font-family` | `'system'` | Шрифт: `system`, `Inter`, `Roboto`, `Open Sans`, `Nunito`, `Montserrat`, `__custom__` | `settings-tab.tsx` |
| `finstat-custom-font-name` | `custom-font-name` | — | Имя загруженного файла шрифта | `settings-tab.tsx` |
| `finstat-custom-font-data` | `custom-font-data` | — | Шрифт как data URL (`@font-face 'FinStatCustom'`) | `settings-tab.tsx` |
| `finstat-base-currency` | `base-currency` | `'RUB'` | Базовая валюта | `settings-tab.tsx` |
| `finstat-currency-enabled` | `currency-enabled` | `'false'` | Конвертер валют; включает вкладку «Курсы валют» и смену валюты на «Обзоре» | `app-layout.tsx` (`useNavItems`), `dashboard-tab.tsx`, `settings-tab.tsx` |
| `finflow-target-currencies` | `target-currencies` | — | Заявлен в миграции, не используется | `settings-utils.ts` (только миграция) |
| `finstat-default-tab` | `default-tab` | `'dashboard'` | Вкладка при запуске | только `settings-tab.tsx` (не применяется при запуске — раздел 7) |
| `finstat-transaction-period` | `transaction-period` | `'this-month'` | Период операций по умолчанию (дублирует серверный `transactionPeriod` из `getAuth`) | `settings-tab.tsx` |
| `finstat-number-format` | `number-format` | `'russian'` | Формат чисел | только `settings-tab.tsx` (не применяется — раздел 7) |
| `finstat-date-format` | `date-format` | `'dd.mm.yyyy'` | Формат даты | только `settings-tab.tsx` (не применяется) |
| `finstat-week-start` | `week-start` | `'monday'` | Начало недели | только `settings-tab.tsx` (не применяется) |
| `finstat-confirm-delete` | `confirm-delete` | `'true'` | Подтверждение удаления | только `settings-tab.tsx` (не применяется) |
| `finstat-budget-notifications` | `budget-notifications` | `'true'` | Уведомления о бюджете | только `settings-tab.tsx` (не подключено к `NotificationBell`) |
| `finstat-credit-reminders` | `credit-reminders` | `'true'` | Напоминания о платежах | только `settings-tab.tsx` (не подключено) |
| `finstat-reminder-days` | `reminder-days` | `'7'` | За сколько дней напоминать (1/3/5/7) | только `settings-tab.tsx` (не подключено) |
| `finstat-notification-sound` | `notification-sound` | `'false'` | Звук уведомлений | только `settings-tab.tsx` (не подключено) |
| `finstat-display-showAccountType` и ещё 4 (`display-showAccountColor`, `display-groupTransactionsByDate`, `display-showTransactionCategory`, `display-showBudgetProgress`) | `display-…` | `'true'` | Настройки отображения списков | только `settings-tab.tsx` (не применяются во вкладках) |
| `finstat-accounts-view` | нет (только localStorage) | `'list'` (`'card' | 'list'`) | Вид списка счетов | `accounts-tab.tsx` |
| `finstat-settings-migrated` | нет | `'true'` после миграции | Флаг разовой миграции | `settings-utils.ts` |
| `finflow-custom-icons` | нет | `{}` | Пользовательские SVG-иконки категорий | `category-icon.tsx`; в `web/` ключа нет |
| `finflow-ai-chat-messages`, `finflow-ai-chat-pdfs` | нет | — | История чата AI и PDF-архивы | `ai-tab.tsx` (вкладка недоступна из навигации); в `web/` ключей нет |
| `theme` | нет | `'system'` | Тема (`next-themes`) | провайдер темы |

### 4.3. Деление на локальные и синхронизируемые («новое решение», контракт раздел 4.3)

В legacy все настройки `persistSetting` синхронизируются через таблицу `Setting`. В целевом решении
у `Setting` появляется поле `scope` (`synced` | `local`, по умолчанию `synced`) и деление такое:

- **Локальные (устройство):** тема (`theme`), шрифт (`font-family`, `custom-font-name`,
  `custom-font-data`), масштаб (`font-size`, `ui-scale`), а также чисто устройствные ключи
  (`finstat-accounts-view`, `finflow-custom-icons`, `finflow-ai-chat-*`).
- **Синхронизируемые:** остальные (`accent-color`, `base-currency`, `currency-enabled`,
  `default-tab`, `transaction-period`, форматы, подтверждения, уведомления, `display-*`).
- Категория `accent-color` (цветовая тема) к локальным или синхронизируемым — открытое решение,
  см. раздел 9.

---

## 5. Правила вёрстки

Источник — `legacy/agent-setup/skills/finflow-ui-conventions/SKILL.md`; значения токенов —
`legacy/src/app/globals.css` (`:root` и `.dark`).

### 5.1. Только семантические токены

Цвета заданы CSS-переменными в oklch; в компонентах разрешены только классы токенов
(`text-foreground`, `bg-card`, `border-border` и т. п.). Причина: акцентный цвет применяется как
inline-переменные на `document.documentElement` (`applyAccentColor` в `legacy/src/components/finance/settings/settings-tab.tsx`,
повтор в `legacy/src/app/page.tsx`), всё буквальное на смену акцента и тёмную тему не реагирует.

### 5.2. Таблица токенов

| Нужно | Класс | Не писать |
|---|---|---|
| Основной текст | `text-foreground` | `text-metal-900`, `text-white`, `text-slate-900` |
| Второстепенный текст | `text-muted-foreground` | `text-metal-500`, `text-gray-400` |
| Поверхность | `bg-card` | `bg-white`, `bg-metal-900` |
| Фон | `bg-background` | `bg-gray-50` |
| Граница | `border-border` (или `/50`, `/60`) | `border-metal-100`, `border-gray-200` |
| Акцент | `bg-primary`, `text-primary`, `bg-sidebar-primary` | конкретный hex / oklch |

Служебные классы и приёмы из `legacy/src/app/globals.css`: `sidebar-gradient`, `logo-glow`,
`sidebar-nav-item`, `status-bar-glass`, `glass-card`, `glass-card-dark` (экран входа),
`mobile-tab-press`, `pb-safe`, `budget-stripe-danger`, `budget-over-limit`, `animate-bell-shake`,
`animate-pulse-ring`, `insight-icon-pulse`, `chart-pattern-overlay`, `area-pulse-stop`;
скроллбары нативно скрыты (`scrollbar-width: none`), прокрутка — через `OverlayScrollContainer`.
(Класс `custom-scrollbar-list`, встречающийся в разметке списков копий и категорий, в `globals.css`
не определён ни в legacy, ни в `web/` — см. отчёт задачи V2.)

### 5.3. Запрещённое

- Буквальные цвета в разметке: `metal-*`, `bg-white`, `text-white`, `gray-*`, `slate-*`, hex,
  `oklch(...)` в классах компонентов (`legacy/agent-setup/skills/finflow-ui-conventions/SKILL.md`,
  чек-лист «Перед завершением»: `grep -nE "metal-|bg-white|text-white|gray-|slate-|#[0-9a-fA-F]{6}|oklch\("`).
- Фиксированные высоты и ширины текстовых блоков в px — только `rem`/`em` и `min-h-*`
  (там же, раздел «Шрифты»).
- Блюр в шапке и панелях фильтров — запрещён (раздел 5.4).
- Прямой `fetch('/api/data')` и прямой `localStorage` для настроек
  (`legacy/agent-setup/skills/finflow-feature-dev/SKILL.md`).
- `font-family` в компонентах — шрифт меняется глобально настройкой.
- Проверка тёмной темы для новых компонентов сторонних библиотек обязательна вручную
  (образец точечного исправления — `.dark #tableScrollBar` в `globals.css`).

### 5.4. Закреплённые панели

- Шапка содержимого (`ContentHeader`) — непрозрачная, без блюра (`legacy/src/components/finance/layout/app-layout.tsx`).
- Панель фильтров «Операций» — `sticky top-0 z-20` с непрозрачным `bg-background`
  (`legacy/src/components/finance/transactions/transactions-tab.tsx`).
- Подвкладки настроек — `sticky top-0 z-10 bg-background` с нижней границей
  (`legacy/src/components/finance/settings/settings-tab.tsx`).
- Исключения (единственные места с блюром): нижняя строка состояния и нижняя мобильная панель —
  `bg-card/50 backdrop-blur-2xl`.

### 5.5. Шрифты и масштабирование

- По умолчанию системный шрифт (`system-ui`): Geist покрывает только латиницу, русский текст —
  системный (`legacy/agent-setup/skills/finflow-ui-conventions/SKILL.md`).
- Выбор пользователя: Inter, Roboto, Open Sans, Nunito, Montserrat (Google Fonts подключаются
  динамической ссылкой `loadGoogleFont`) или свой файл (`finstat-custom-font-data`,
  `@font-face 'FinStatCustom'`) — `legacy/src/components/finance/settings/settings-tab.tsx`
  (`FONT_FAMILY_OPTIONS`, `GOOGLE_FONT_URLS`).
- Размер шрифта (`finstat-font-size`, px на `html`) и масштаб (`finstat-ui-scale`, `zoom`) меняются
  глобально — поэтому запрет фиксированных размеров в px.
- В `web/` выполнено (контракт, раздел 7) — «новое решение»: `next/font/google` убран, Geist и
  Geist Mono подключены локальными файлами (`web/src/fonts.css`, `web/src/fonts/*.woff2`, OFL;
  имена CSS-переменных `--font-geist-sans` / `--font-geist-mono` сохранены, покрытие — только
  латиница, как у `next/font` с `subsets: ["latin"]`), метаданные переезжают в `web/index.html`.
  Google-шрифты выбора пользователя по-прежнему подключаются динамической ссылкой (`loadGoogleFont`),
  `fontsource` не используется.

### 5.6. Акцентный цвет

- 11 пресетов `ACCENT_COLORS` (hue 25…330, chroma 0.15, «Сланец» 0.02); по умолчанию «Изумруд»
  (hue 155, chroma 0.15) — `legacy/src/components/finance/settings/settings-tab.tsx`.
- `applyAccentColor(hue, chroma)` переопределяет `--primary`, `--primary-foreground`, `--ring`,
  `--chart-1…3`, `--sidebar-primary*`, `--sidebar-ring`; светлота зависит от темы: светлый режим
  `primaryLightness 0.527`, тёмный — `0.696`; при смене темы цвет переприменяется (`page.tsx`).
- Базовые значения токенов (без пользовательского акцента): `--primary oklch(0.527 0.15 155.71)` в
  `:root`, `oklch(0.696 0.17 162.48)` в `.dark` (`legacy/src/app/globals.css`).

### 5.7. Мобильная вёрстка

- Граница мобильного — 768 px (`useIsMobile`, `legacy/src/hooks/use-mobile.ts`); каждое изменение
  проверяется на ширине ~390 px (скилл `finflow-ui-conventions`).
- Таблицы имеют карточный мобильный вид (`TransactionCard`, `DateSeparatorMobile`); новая колонка
  таблицы обязана иметь представление в карточке.
- Нижняя панель учитывает вырез (`pb-safe` / `env(safe-area-inset-bottom)`).

---

## 6. Уведомления и напоминания

Всё уведомление-поведение сосредоточено в `NotificationBell`
(`legacy/src/components/finance/ui/notification-bell.tsx`); он показывается в шапке только на десктопе.

- **Бюджетные уведомления.** По каждой расходной категории с тратами за текущий месяц:
  - есть бюджет: процент `spent / budget`; `≥ 100 %` — статус `over` («Превышен», красный бейдж,
    сортировка первой), `≥ 80 %` — `warning` («Внимание», жёлтый бейдж); ниже 80 % — не показывается;
  - бюджета нет, но есть траты — статус `no-budget` («Нет бюджета»).
- **Напоминания о платежах по кредитам.** Счета с `type === 'credit'`, `balance < 0` и заданным
  `paymentDueDay`: `daysUntilDue < 0` — `overdue` («Просрочен»), `≤ 3` — `due-soon` («Скоро»),
  `≤ 7` — `upcoming` («Напоминание»), больше 7 — не показывается. День платежа, ушедший в прошлом,
  переносится на следующий месяц; показываются долг, минимальный платёж и полоса использования лимита.
- **Колокол:** счётчик с числом уведомлений (до «9+»), красный с пульсацией при срочных
  (`over`/`overdue`), иначе жёлтый; тряска при срочных (`animate-bell-shake`). Клик по уведомлению —
  переход событием `finstat-navigate` к «Бюджетам» или «Счетам». Пустое состояние —
  «Нет уведомлений / Все бюджеты и платежи в норме».
- **Toast-уведомления:** создание повторяющихся транзакций при запуске (`page.tsx`), копирование
  операции, смена пароля, действия администратора и копий, пауза/возобновление регулярного платежа.
- **Пороги в настройках** (`finstat-budget-notifications`, `finstat-credit-reminders`,
  `finstat-reminder-days`, `finstat-notification-sound`) сохраняются, но `NotificationBell` их не
  читает — переключатели ни на что не влияют (пробел, раздел 7). Порог «80 %» для предупреждения и
  «7 дней» для напоминания зашиты в код, а не берутся из настроек.

---

## 7. Известные дефекты и пробелы («как есть»)

Каждый пункт подтверждён файлом-источником.

| № | Дефект / пробел | Источник |
|---|---|---|
| 1 | В мобильном меню «Ещё» нет пункта «Настройки»: `settings` отсутствует в `ALL_NAV_ITEMS`, а мобильная шапка не содержит кнопки настроек — на телефоне в «Настройки» попасть нельзя | `legacy/src/components/finance/layout/app-layout.tsx` (`ALL_NAV_ITEMS`, `MobileBottomBar`, `ContentHeader`) |
| 2 | Проценты на донатах не сходятся к 100 %, если у операции удалена категория: знаменатель `total` считает все операции типа, а в карту попадают только операции с существующей категорией | `legacy/src/lib/finance/utils.ts` (`getCategoryTotals`) |
| 3 | Обёртка скроллбара таблицы Keep React (`#tableScrollBar`) не получает фон в тёмной теме — исправлено точечным переопределением `.dark #tableScrollBar`; любые новые компоненты Keep React требуют ручной проверки в тёмной теме | `legacy/agent-setup/skills/finflow-ui-conventions/SKILL.md`, `legacy/src/app/globals.css` |
| 4 | Компонент `SplashScreen` (`legacy/src/components/finance/splash/splash-screen.tsx`) — мёртвый код: никем не импортирован; `page.tsx` использует собственную заставку. Вместе с ним не используется и загрузка `public/financial-facts.json` | `legacy/src/app/page.tsx`, grep по `SplashScreen` |
| 5 | Вкладка AI (`AiTab`, `legacy/src/components/finance/ai/ai-tab.tsx`) недостижима: `TabId` не содержит `ai`, в `renderTabContent` нет ветки | `legacy/src/app/page.tsx`, `legacy/src/components/finance/layout/app-layout.tsx` |
| 6 | `ScrollIndicator` (`legacy/src/components/finance/ui/scroll-indicator.tsx`) не используется ни одним компонентом | grep по `ScrollIndicator` |
| 7 | Несогласованность версий: заставка показывает «v0.27.3», «О приложении» — бейдж «v1.0.0» | `legacy/src/app/page.tsx` (строка 455), `legacy/src/components/finance/settings/settings-tab.tsx` (строка 2326) |
| 8 | Зашитый акцентный цвет вне настроек: спиннер загрузки в `page.tsx` и индикаторы шагов онбординга используют `oklch(0.527 0.15 155.71)` и не следуют пользовательскому акценту | `legacy/src/app/page.tsx` (строка 672), `legacy/src/components/finance/auth/onboarding-modal.tsx` (индикаторы шагов) |
| 9 | Часть настроек сохраняется, но не применяется: `default-tab` (запуск всегда с «Обзора»), `number-format`, `date-format`, `week-start`, `confirm-delete`, все `display-*`, `budget-notifications`, `credit-reminders`, `reminder-days`, `notification-sound` — читаются и пишутся только внутри `settings-tab.tsx`, другие компоненты их не импортируют | `legacy/src/components/finance/settings/settings-tab.tsx`; grep по именам ключей в `legacy/src` |
| 10 | `initializeDemoData` (действие `initializeDemo`) объявлена в сторе и разобрана в `page.tsx`, но не вызывается: кнопка «Демо-данные» вызывает `resetData` | `legacy/src/lib/finance/store.ts`, `legacy/src/app/page.tsx`, `legacy/src/components/finance/settings/settings-tab.tsx` (`handleResetData`) |
| 11 | `finflow-target-currencies` числится в `MIGRATABLE_KEYS`, но нигде не читается и не пишется | `legacy/src/lib/finance/settings-utils.ts` |
| 12 | Отклонения от правила токенов в живом коде: экран входа (`white/*`, `slate-*`) и таблица операций Keep React (`metal-*`) используют буквальные цвета | `legacy/src/components/finance/auth/login-screen.tsx`, `legacy/src/components/finance/transactions/transactions-tab.tsx` |
| 13 | Подписи осей и сетки графиков заданы буквальными `rgba(...)` из `resolvedTheme`, а не токенами; конкретный воспроизводимый дефект подписей в тёмной теме из документов legacy не найден — «не проверено» | `legacy/src/components/finance/dashboard/dashboard-tab.tsx`, `analytics-tab.tsx`, `currency-rates-tab.tsx` (`axisTickFill`) |
| 14 | Курсы валют запрашиваются прямым `fetch('/api/currency')` в обход помощников `api.ts` (так же — `SplashScreen`, мёртвый код) | `legacy/src/components/finance/currency/currency-rates-tab.tsx` |
| 15 | Действие `generateRecurring` отвечает `{ createdCount }`, а клиент `generateRecurringTransactions` читает поле `count` — всегда `undefined`: тост «Повторяющиеся транзакции» не показывается и перечитывание данных после генерации не выполняется. В `web/` исправлено правкой W1 (03.12.2026): клиент читает `createdCount` (`web/src/lib/finance/utils.ts` — `getCreatedCount`); в legacy дефект остаётся | `legacy/src/app/api/data/route.ts` (строка 1286), `legacy/src/lib/finance/store.ts` (строка 380), `web/src/lib/finance/store.ts` (исправлено) |

---

## 8. Целевые изменения

### 8.1. Vite вместо Next.js («новое решение», реализовано в задаче E)

Интерфейс перенесён в `web/` на Vite + React 19 + TypeScript (контракт, раздел 7). Из Next.js-специфичного
убраны API-маршруты (`legacy/src/app/api/**`), `instrumentation.ts` и `next/font/google`. Точка входа —
`web/src/main.tsx` (StrictMode, `Providers`, `Toaster`, `fonts.css`, `globals.css`), корневой компонент —
`web/src/App.tsx` (замена `page.tsx`), метаданные и иконка — в `web/index.html`: `title` — как в
`metadata` старого `layout.tsx`; иконка — локальный файл `/logo.svg` вместо внешнего CDN и
`description` без упоминания Next.js (правка W3, 03.12.2026). Шрифты Geist и Geist Mono подключены локальными файлами
(`web/src/fonts.css`, `web/src/fonts/*.woff2`, OFL) с прежними CSS-переменными. Переносятся только
файлы, которые импортирует интерфейс: примитивы `ui` — только используемые (раздел 3.3); тесты утилит —
`web/tests/finance-utils.test.ts` (`bun test ./tests`); тесты серверной логики остаются в `legacy/tests`
как спецификация для Rust; Electron, Prisma и серверные модули не перенесены. Сборка `bun run build`,
проверки — линтер, типы, тесты. Мёртвый код из раздела 7 (пункты 4–6, 11) не воспроизведён: в `web/`
нет `splash/`, `ai/`, `scroll-indicator.tsx`, ключей `finflow-ai-chat-*` и `finflow-custom-icons`.

**Решить владельцу:** заставка «финансовых фактов» (`public/financial-facts.json`) не восстановлена
вместе с мёртвым `SplashScreen` — вопрос снят. Осталось снабжение шрифтов: локально поставляются только
Geist (файлами, не `fontsource`); Google-шрифты выбора пользователя подключаются динамической ссылкой на
`fonts.googleapis.com` — переводить ли их на локальные файлы (и какой набор поставлять).

### 8.2. Базовый адрес API («новое решение», реализовано в задаче E)

В `web/` выполнено (контракт, раздел 7): `API_BASE_URL` из `VITE_API_BASE_URL` в
`web/src/lib/finance/api.ts` (по умолчанию пустой — тот же источник, как в legacy, где все запросы
относительные); в режиме разработки `/api` проксируется на `VITE_DEV_API_TARGET` (по умолчанию
`http://localhost:3100`, `web/vite.config.ts`). Прямые `fetch('/api/currency')`
(`web/src/components/finance/currency/currency-rates-tab.tsx`, `dashboard-tab.tsx`) и скачивание копий
`backupDownloadUrl` (`web/src/lib/finance/backup-utils.ts`) используют тот же `API_BASE_URL`.
Семантика `ApiError` (статус + текст `{ "error": message }`, 401 — сброс сессии, 503 — событие
обслуживания) не меняется (контракт, раздел 4.1).

**Решить владельцу:** ничего — поведение закреплено контрактом. Деталь реализации: единого помощника
нет — `/api/currency` и скачивание копий выполняют собственный `fetch` с `API_BASE_URL`; при появлении
второго транспорта (раздел 8.3) их нужно перевести на общий модуль.

### 8.3. Переключатель транспорта («новое решение»)

Позже интерфейс получает два транспорта к одному ядру: HTTP в браузере и Tauri IPC в настольных
приложениях и на Android — команды `api_post { action, payload }`, `api_get`, `auth_*`, `backup_*`,
`sync_*`, `receipt_*`, `model_*`; оба транспорта возвращают ту же пару «статус + `{ "error": message }`»,
поэтому клиентский `ApiError` и обработка 401/503 не меняются (контракт, разделы 4.1–4.2). На уровне
интерфейса это означает: все обращения к данным идут через один модуль-посредник (сейчас `api.ts`),
экраны не знают о транспорте; `keepSessionOn401` сохраняется для восстановления копий; локальный вход
в автономном режиме использует тот же экран, что в legacy. **Статус: планируется (R5 — десктоп и
Android, Tauri IPC); в `web/` пока только HTTP.**

**Решить владельцу:** поведение `finstat-maintenance` в автономном режиме (источник 503 исчезает —
либо событие не отправляется, либо используется для «сервер недоступен»), и нужен ли индикатор
транспорта (HTTP/IPC) в «О приложении».

### 8.4. Экран «Синхронизация» («новое решение»)

Новый экран привязки устройства к учётной записи на сервере и состояния очереди: вход или регистрация
на сервере, слияние данных при первой привязке (совпавшие идентификаторы — одна запись, остальные
переносятся как действия создания; категории по умолчанию сопоставляются по ключу), статус последней
синхронизации, ручной запуск «отправить и забрать», список «Не применено» с причиной по каждому
элементу и решением пользователя (повторить/отменить), полная выравнивающая синхронизация при смене
`syncEpoch` (контракт, раздел 4.3). Экран встраивается в «Настройки» отдельной подвкладкой рядом с
«Валюта» и в навигацию не добавляется. Действия — `sync_*` через IPC/HTTP (`POST /api/sync/push`,
`GET /api/sync/state`). **Статус: планируется (R6 — синхронизация); в интерфейсе такого экрана пока
нет.**

**Решить владельцу:** когда запускать синхронизацию автоматически (при запуске, по кнопке, по таймеру),
что показывать в списке «Не применено» для действия, которое устарело после отката сервера, и можно ли
отвязывать устройство без подтверждения на сервере.

### 8.5. Экран «Чеки» («новое решение»)

Новый экран создания операции по чеку: источники черновика — QR-код (камера через `BarcodeDetector`
или плагин Tauri на Android, либо изображение через `rxing`), фотография/скан через `OcrEngine`,
вручную; черновик `ReceiptDraft` показывает распознанные реквизиты (дата, сумма, продавец, позиции)
и не меняет остатки до подтверждения; дубликат по реквизитам отклоняется; без сети отсканированный код
сохраняется черновиком и обрабатывается при появлении связи (контракт, раздел 4.4). В интерфейсе —
кнопка рядом с «Добавить» и список черновиков со статусами; подтверждение черновика открывает
заполненный `TransactionFormDialog`. **Статус: планируется (R7 — чеки, QR и OCR); в интерфейсе
такого экрана пока нет.**

**Решить владельцу:** сервис фискальных данных (интерфейс `FiscalProvider`, выбор по разведке R7),
хранение пользовательского токена сервиса для автономного режима, и надо ли показывать позиции чека
отдельным списком с правкой перед подтверждением.

### 8.6. Экран «Локальный AI» («новое решение»)

Новый экран управления моделями и чатом: встроенный каталог `models/catalog.json` (идентификатор,
назначение, URL, sha256, размер, минимальная память), загрузка с продолжением и прогрессом, проверка
суммы, атомарная установка, удаление; выбор бэкенда чата `OpenAICompatible` (ключ в настройках
сервера) или `LocalGguf`; без установленной модели функции AI скрыты с пояснением, остальное работает.
Встроенный z.ai-провайдер legacy не переносится (контракт, раздел 4.5). Интерфейс наследует
существующие настройки `aiEnabled`, `aiProviders`, `activeAiProvider` из `useAuthStore`, заменяя их
структуру на выбор бэкенда. **Статус: планируется (R8 — локальный AI и менеджер моделей); в
интерфейсе такого экрана пока нет.**

**Решить владельцу:** какие модели включать в каталог, порог памяти для предупреждения на мобильных,
и остаётся ли чат отдельной вкладкой (в legacy `AiTab` недостижим — раздел 7, пункт 5) или это панель
внутри другой вкладки.

### 8.7. Управление копиями в автономном режиме («новое решение»)

Раздел копий (`BackupSection` и диалог восстановления) работает не только на сервере: те же экраны
обслуживают локальные копии десктопа/Android через `backup_*` IPC-команды ядра (каталоги копий —
по контракту, раздел 4.2: `%APPDATA%\FinStat\backups`, `~/.local/share/finstat/backups`, каталог
приложения на Android). FTP-отправка остаётся серверной функцией; на устройстве без сети остаются
расписание, создание, скачивание и восстановление с локальным входом администратора. Список, статусы
и подписи (`BACKUP_KIND_LABELS`, `BACKUP_FTP_STATUS_LABELS`) переиспользуются без изменений.
**Статус: планируется (R5 — IPC-команды ядра на устройстве); в `web/` раздел копий пока работает
только с сервером.**

**Решить владельцу:** делать ли FTP в автономном режиме (прямой доступ с устройства) или только на
сервере, и где показывать каталог копий на Android (нет файлового менеджера по умолчанию).

---

## 9. Открытые вопросы

1. **Подписи осей в тёмной теме.** В документах legacy упоминается дефект подписей осей в тёмной теме;
   в коде цвет осей вычисляется из `resolvedTheme` буквальным `rgba` (раздел 7, пункт 13).
   Конкретное место воспроизведения не найдено — «не проверено». Нужно подтверждение владельца:
   дефект ещё актуален или уже исправлен.
2. **Категория `accent-color` при делении настроек**: локальная или синхронизируемая? В контракт входит
   только «тема, шрифт, масштаб — локальные» (раздел 4.3).
3. **Отключённые настройки** (раздел 7, пункт 9): применять их в целевой версии (например,
   `default-tab`, `number-format`, `date-format`) или убрать из интерфейса как неработающие?
4. **`/api/currency` и сессия**: маршрут вызывается без помощников `api.ts`; требует ли он сессию в
   целевом сервере (влияет на выбор транспорта) — сверить с `docs/04-api-contract.md`.
5. **Пороги уведомлений**: зашитые 80 % / 7 дней против настроек `reminder-days` — какие пороги
   считать целевыми и подключать ли переключатели уведомлений к `NotificationBell`.
6. **Онбординг при импорте базы прежней версии** (контракт, раздел 4.2): показывать ли онбординг
   пользователю импортированной базы, если `onboardingCompleted` не сохранился.
7. **Версия в заставке и «О приложении»** (раздел 7, пункт 7): единый источник версии для целевой
   сборки (предположительно `index.html`/конфиг сборки — решается в `docs/14-release.md`).
8. **Поле ответа `generateRecurring`** (раздел 7, пункт 15) — решено правкой W1 (03.12.2026):
   целевое поле — `createdCount`, как в `docs/04-api-contract.md` и в
   `crates/finstat-app/src/actions.rs`; клиент в `web/` теперь читает `createdCount`
   (`getCreatedCount` в `web/src/lib/finance/utils.ts`), тост «Повторяющиеся транзакции» и
   перечитывание данных после генерации работают. В legacy дефект остаётся — наследуется
   только при переносе старого кода.
