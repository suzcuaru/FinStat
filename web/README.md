# FinFlow — веб-интерфейс (Vite SPA)

Интерфейс персонального финансового дашборда FinFlow: React 19 + TypeScript +
Tailwind 4 + shadcn/ui + Zustand. Перенесён из старого приложения Next.js
(`legacy/src`) без изменений дизайна и поведения.

## Команды

Менеджер пакетов — Bun.

```bash
bun install        # установить зависимости
bun run dev        # сервер разработки (Vite, порт 5173)
bun run build      # проверка типов + сборка в dist/
bun run preview    # локальный просмотр собранной сборки
bun run lint       # ESLint
bun run typecheck  # tsc --noEmit
bun run test       # тесты (bun test, каталог tests/)
```

## Подключение к бэкенду

Интерфейс общается с сервером по HTTP через `src/lib/finance/api.ts`:

- `VITE_API_BASE_URL` — базовый адрес API. Пустое значение (по умолчанию) —
  тот же источник, что и страница: запросы идут на `/api/...`.
- В режиме разработки путь `/api` проксируется на `VITE_DEV_API_TARGET`
  (по умолчанию `http://localhost:3100`, где слушает сервер legacy).

Пример: сервер на другом хосте —

```bash
echo 'VITE_API_BASE_URL=https://finflow.example.com' > .env.local
bun run build
```

Сессия хранится в HttpOnly-cookie; при ответе `401` интерфейс сбрасывает вход,
при `503` показывает заглушку «идёт восстановление из копии».

## Структура

- `src/App.tsx` — корневой компонент (экран запуска, вход, вкладки), из `legacy/src/app/page.tsx`
- `src/components/finance/**` — вкладки и элементы дашборда
- `src/components/ui/**` — базовые компоненты (shadcn/ui, стиль `new-york`)
- `src/lib/finance/**` — состояние (Zustand), помощники API, утилиты
- `src/hooks/**` — общие хуки
- `tests/**` — тесты утилит (`bun test`)
