---
name: finflow-feature-dev
description: "Use when adding or changing any feature in FinFlow: a new field on accounts or transactions, a new dialog or tab, a settings option, a new action on the data API. Walks the four layers every change touches — Zustand store, /api/data action, tab component, event wiring — in the order the codebase expects, with a checklist before finishing."
when_to_use: "Любая задача вида «добавить/изменить/убрать» в FinFlow: поле, вкладку, модалку, настройку, действие API."
---

# FinFlow: разработка фичи

Общую карту проекта и правила смотри в `AGENTS.md` — здесь только порядок действий.

## 1. Найди, какие слои затронуты

| Слой | Где | Что искать |
|---|---|---|
| Доменные типы | `src/lib/finance/types.ts` | интерфейсы `Account`, `Transaction`, `FinanceState` и т. п. |
| Схема БД | `prisma/schema.prisma` | модель и её связи |
| API | `src/app/api/data/route.ts` | нужный `case '<action>'` в `POST` и функцию `serialize*` для этой сущности |
| Стор | `src/lib/finance/store.ts` | действие `useFinanceStore`, оптимистичное обновление |
| UI | `src/components/finance/<tab>/` | вкладка и её дочерние компоненты |
| Общая обвязка | `src/app/page.tsx`, `layout/app-layout.tsx` | диалоги, события `window`, навигация |

Данные идут по одной цепочке: **вкладка → стор → `POST /api/data` → `switch` по `action` → Prisma**. Новых маршрутов для данных домена проект не заводит (кроме `currency`, `ai-*`, `import-tinkoff`).

## 2. Вноси изменения сверху вниз по цепочке

1. **Схема.** Добавь поле в модель → `bun run db:generate`. Как применять к базе без потери данных — скилл `finflow-data-layer`.
2. **Типы.** Отрази поле в `types.ts`. Поля дат на клиенте — строки ISO, не `Date`.
3. **API.** В обработчике действия читай новые поля из `data`, обновляй сериализатор, чтобы поле ушло на клиент.
4. **Стор.** Стор обновляется оптимистично: сначала `set(...)`, затем `fetch` в `try/catch`. Верни интерфейс к согласованному виду при ошибке, если изменение затрагивает деньги (балансы, транзакции).
5. **UI.** Вкладки не получают props — берут данные из стора напрямую. Правила оформления — скилл `finflow-ui-conventions`.

## 3. Частые случаи

**Новая вкладка**
- Расширь `TabId` в `src/components/finance/layout/app-layout.tsx`, добавь пункт в массив навигации, записи в `TAB_TITLES` и `TAB_SECTIONS`.
- Добавь `case` в функцию рендера вкладок в `src/app/page.tsx`.
- Реши, входит ли вкладка в `PRIMARY_IDS` (нижняя панель на мобильных — там только три пункта).

**Диалог из шапки или сайдбара** — глобальный диалог `TransactionFormDialog` живёт в `page.tsx`. Новый глобальный диалог заводи так же и открывай событием `window`.

**События `window` (единственный способ связи между вкладками):**

| Событие | `detail` | Кто слушает |
|---|---|---|
| `finflow-navigate` | `TabId` | `page.tsx` |
| `finflow-status-content` | `{ content: ReactNode \| null }` | `page.tsx` — содержимое строки состояния |
| `finflow-filter-account` | `{ accountId }` | `transactions-tab.tsx` |
| `finflow-session-expired` | — | `page.tsx`: очистка данных предыдущего пользователя и возврат на «Обзор» |

Отправка: `window.dispatchEvent(new CustomEvent('finflow-navigate', { detail: 'transactions' }))`.

Вкладка, которая кладёт что-то в строку состояния, делает это в `useEffect` и **обязана вернуть очистку с `content: null`** — иначе содержимое остаётся при уходе на другую вкладку (образец: `budgets-tab.tsx`, `analytics-tab.tsx`).

**Настройка пользователя** — пиши через `persistSetting(key, value)` из `src/lib/finance/settings-utils.ts` (кладёт в localStorage с префиксом `finflow-` и в таблицу `Setting`). Читай через `getLocalSetting` / `loadAllSettings`. Не используй `localStorage` напрямую.

## Вход и владелец данных

- Сервер проверяет сессию у каждого запроса. Клиент ходит только через `apiPost` / `apiGet` из `src/lib/finance/api.ts`: при ответе 401 они сбрасывают состояние входа (событие `finflow-session-expired`), и приложение показывает экран входа. Не вызывай `fetch('/api/data')` напрямую.
- Экран входа `login-screen.tsx` обращается к `/api/auth/login` и `/api/auth/register`.
- Сервер работает только с записями вошедшего пользователя: чтение — с фильтром `userId`, изменение и удаление — с проверкой `id` **и** `userId`. Новая сущность с данными пользователя обязана иметь `userId`.
- Что доступно только администратору (резервные копии, управление учётными записями), решает сервер; в интерфейсе используй `isAdmin` из `useAuthStore`.
- Демо-данные не создаются автоматически — только по кнопке в «Настройки → Данные».

## 4. Перед завершением

- [ ] Поле есть во всех слоях цепочки, включая сериализатор.
- [ ] Внешний вид построен на семантических токенах — работает в тёмной теме.
- [ ] Интерфейс не разваливается на мобильной ширине.
- [ ] Пройден скилл `finflow-verify` (lint, типы, прогон в браузере).
- [ ] Сделана запись в `worklog.md` в принятом формате.
