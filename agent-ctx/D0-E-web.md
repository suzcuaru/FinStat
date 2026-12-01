# Д0-E — отчёт: перенос интерфейса в `web/` (Vite SPA)

Дата: 01.12.2026 · Исполнитель: сессия задачи E · Контракт: `agent-ctx/D0-DOCS-CONTRACT.md` (версия 1)

## Summary

Интерфейс перенесён из `legacy/src` (Next.js 16) в `web/` — Vite + React 19 + TypeScript + Tailwind 4,
менеджер Bun. Перенесены только файлы, которые импортирует интерфейс (построен граф импортов от
`app/page.tsx` и `app/layout.tsx`); дизайн, тексты и поведение не менялись. Всё Next-специфичное
удалено: `next/font/google` заменён локальными файлами Geist/Geist Mono с теми же CSS-переменными,
`metadata` переехал в `index.html`, `'use client'` снят. Все запросы идут через базовый адрес
`VITE_API_BASE_URL` (пусто — тот же источник), dev-сервер проксирует `/api` на `VITE_DEV_API_TARGET`
(по умолчанию `http://localhost:3100`). Проверки: lint, typecheck, 35 тестов, сборка `dist/` — проходят.

## Files Modified

Создано в `web/` (78 файлов, без `node_modules/` и `dist/`):

- Конфигурация: `web/package.json`, `web/tsconfig.json`, `web/vite.config.ts`, `web/eslint.config.js`,
  `web/index.html`, `web/.gitignore`, `web/README.md`, `web/bun.lock`
- Точка входа: `web/src/main.tsx` (замена `layout.tsx`), `web/src/App.tsx` (содержимое `app/page.tsx`,
  экспорт переименован `Home` → `App`), `web/src/fonts.css`, `web/src/vite-env.d.ts`
- Шрифты: `web/src/fonts/geist-latin-wght-normal.woff2`, `web/src/fonts/geist-mono-latin-wght-normal.woff2`
  (скопированы из пакетов `@fontsource-variable/geist` и `@fontsource-variable/geist-mono` 5.2.8, OFL)
- Скопировано дословно из `legacy/src`: `src/globals.css`; `src/components/finance/**` — 22 файла
  (accounts 1, analytics 1, auth 3, budgets 1, currency 1, dashboard 1, goals 1, layout 1, recurring 1,
  settings 6, transactions 2, ui 3); `src/components/providers/providers.tsx`; `src/components/ui/**` —
  23 файла; `src/hooks/**` — 3 файла; `src/lib/utils.ts`; `src/lib/finance/**` — 8 файлов
- Тест: `web/tests/finance-utils.test.ts` (из `legacy/tests`, без изменений)
- Публичные файлы: `web/public/logo.svg`, `web/public/robots.txt`, `web/public/financial-facts.json`

Изменены после копирования (минимально необходимые правки переноса):

- `web/src/lib/finance/api.ts` — добавлен экспорт `API_BASE_URL` из `import.meta.env.VITE_API_BASE_URL`;
  `fetch` использует `${API_BASE_URL}/api/data`
- `web/src/lib/finance/auth-store.ts` — `login`/`register`/`logout` используют `API_BASE_URL` вместо
  захардкоженного `/api/auth/...`
- `web/src/lib/finance/backup-utils.ts` — `backupDownloadUrl` использует `API_BASE_URL`
- `web/src/components/finance/currency/currency-rates-tab.tsx` — два запроса `/api/currency` через `API_BASE_URL`
- `web/src/components/finance/dashboard/dashboard-tab.tsx` — запрос `/api/currency` через `API_BASE_URL`
- Во всех скопированных `.ts`/`.tsx` удалена первая строка `'use client'` (остальное дословно,
  проверено diff против legacy — отличия только в удалённой директиве и перечисленных правках)

## Key Changes

1. Построен граф импортов от `app/page.tsx` и `app/layout.tsx`; перенесены только достигаемые файлы.
2. Next.js полностью убран: ни `next`, ни `next/font`, ни `next/image`/`next/link`, ни API-маршруты не
   присутствуют в `web/`; в графе интерфейса единственными Next-зависимостями были `next-themes`,
   шрифты и `Metadata` (проверено grep по графу).
3. Шрифты Geist подключены локально (`src/fonts.css`, `@font-face` с `unicode-range` латиницы — как
   `subsets: ["latin"]` в next/font); имена переменных `--font-geist-sans` / `--font-geist-mono` сохранены,
   `@theme inline` в `globals.css` работает без изменений.
4. `metadata` из `layout.tsx` перенесён в `index.html`: `lang="ru"`, title, description, keywords, favicon.
5. `app/page.tsx` стал `src/App.tsx`; `layout.tsx` — `src/main.tsx` с теми же обёртками
   (`Providers` → `App`, рядом `Toaster`) и `StrictMode` (в App Router Next он включён по умолчанию).
6. `src/lib/finance/api.ts`: `apiPost`, `apiGet`, `ApiError`, события — без изменений логики; добавлен
   базовый адрес `VITE_API_BASE_URL`; ни один компонент не содержит захардкоженного `/api`.
7. Dev-сервер Vite проксирует `/api` на `VITE_DEV_API_TARGET` (по умолчанию `http://localhost:3100`).
8. Из зависимостей оставлены только реально импортируемые: react 19, 15 пакетов radix, cva, clsx,
   date-fns, framer-motion, keep-react, lucide-react, next-themes, recharts, tailwind-merge, zustand;
   dev: tailwindcss 4 + `@tailwindcss/vite`, tw-animate-css, eslint 9 + typescript-eslint +
   eslint-plugin-react-hooks, vite, typescript, bun-types. Серверные (`next`, prisma, electron,
   basic-ftp, z-ai-web-dev-sdk, sharp) и неиспользуемые интерфейсом (zod, react-hook-form, sonner, uuid,
   cmdk, vaul, embla, input-otp, react-day-picker, react-resizable-panels, `radix-ui`) не переносились.
9. `tailwind.config.ts` legacy не переносился: Tailwind 4 его не читал (в `globals.css` нет `@config`),
   поэтому он был мёртвым конфигом; генерация классов keep-react в Vite работает так же — по
   автодетекту исходников.
10. `globals.css` скопирован дословно (токены oklch, тёмная тема, `.dark #tableScrollBar`, скролл-индикаторы).
11. Тесты серверной логики (`ledger-postings`, `auth-rules`, `password`, `ownership`, `backup-*`) и
    `db-utils.test.ts` остались в `legacy/tests`; перенесён только `finance-utils.test.ts`.

## Verification

Команды в `web/` (вывод не сокращён до выводов — фактический хвост вывода):

- `bun install` → `318 packages installed [83.35s]` (после исключения fontsource: `Checked 316 installs
  across 392 packages (no changes)`).
- `bun run lint` → `$ eslint .`, код возврата 0, предупреждений и ошибок нет.
- `bun run typecheck` → `$ tsc --noEmit -p tsconfig.json`, ошибок нет.
- `bun run test` → `35 pass, 0 fail, 52 expect() calls, Ran 35 tests across 1 file [625.00ms]`.
- `bun run build` → `tsc --noEmit && vite build` … `✓ built in 23.22s`; собран `web/dist/`
  (`index.html`, `assets/index-*.css` 120.43 kB, `assets/index-*.js` 1659.89 kB, два woff2 — только
  латинские начертания Geist, а также `logo.svg`, `robots.txt`, `financial-facts.json`). Сеть при сборке
  не нужна: шрифты локальные, CDN-адрес иконки — только атрибут в HTML. Предупреждение Vite о чанке
  > 500 kB (после минификации) — не ошибка, код-сплиттинг не делал (это было бы изменение поведения).
- Проверка переноса «как есть»: для каждого скопированного файла выполнен diff против `legacy/src`
  после нормализации переводов строк — отличия только: удалённая строка `'use client'` и пять правок
  из списка «Files Modified».
- Кириллица проверена чтением файлов (не консолью): `index.html`, `api.ts`, `App.tsx`, `constants.ts`,
  `backup-utils.ts`, `auth-store.ts` — UTF-8, строки на месте (`file` подтверждает UTF-8).
- Dev-сервер: `bun run dev --port 5199` → `VITE v7.3.8 ready in 1233 ms`;
  `curl /` → `200`, HTML-оболочка с `lang="ru"` и `<title>FinFlow — Финансовый дашборd</title>`;
  `curl /api/data` → `500`, в журнале dev-сервера `[vite] http proxy error: /api/data,
  AggregateError [ECONNREFUSED]` — прокси работает, бэкенд на `:3100` не запущен (старое приложение
  не запускалось, как и требуется); ожидаемые `401`/`503` отдаст реальный сервер (раздел 8 контракта —
  при наличии бэкенда).
- Сравнение `components/finance`: legacy — 25 файлов, web — 22. Не перенесены: `ai/ai-tab.tsx`,
  `splash/splash-screen.tsx`, `ui/scroll-indicator.tsx` — ни один не импортируется ни одним файлом
  интерфейса (проверено grep по `legacy/src`: ссылки на `ai-tab` и `splash-screen` отсутствуют,
  `scroll-indicator.tsx` ничем не импортируется; соответствующие CSS-классы `.scroll-indicator-*`
  остались в `globals.css` без изменений). Остальные 22 перенесены полностью.
- Бэкапы перед правками: `scripts\backup.bat` дважды — `backups/code/code-20261201-101743.zip`
  (перед первой записью) и `backups/code/code-20261201-102849.zip`.

## Deviations from contract

1. **Шрифты.** `next/font/google` заменён не пакетом-импортом, а скопированными в `src/fonts/` woff2
   из `@fontsource-variable/geist(-mono)` с собственным `@font-face`: у fontsource нет CSS только с
   латинским подмножеством, а импорт полного пакета подключал бы кириллическое начертание Geist —
   в legacy его не было (`subsets: ["latin"]`), и русский текст показывался системным шрифтом.
   Решение сохраняет поведение; имена CSS-переменных прежние. Отличие внутри отличия: fallback для
   кириллицы — `system-ui` вместо метрически подогнанного «Geist Fallback» next/font (та же система,
   но без подгонки метрик) — на практике неразличимо, отмечаю для полноты.
2. **sonner и uuid не перенесены**, хотя упомянуты в задании среди «keep legacy's versions»: критерий
   «actually imported» — в графе интерфейса их нет (`components/ui/sonner.tsx` ничем не импортируется).
3. **`tsconfig.json`**: то же качество strict, что в legacy (`strict: true`, `noImplicitAny: false`);
   добавлен `vite/client` через `src/vite-env.d.ts`; из `include` убраны Next-специфичные пути.
4. **ESLint**: `eslint-config-next` заменён на `typescript-eslint` + `eslint-plugin-react-hooks`
   с тем же списком отключённых правил (и включённым `react-hooks/rules-of-hooks`, как в legacy);
   правила `@next/next/*` и часть `react/*` (без плагина eslint-plugin-react) неприменимы вне Next.
5. **`index.html` оставляет описание «Построен на Next.js…»** — правило «не менять тексты» важнее
   актуальности упоминания стека; смена формулировки — решение владельца.
6. StrictMode обёртка в `main.tsx` добавлена осознанно (в App Router Next включён по умолчанию);
   на продакшен-сборку не влияет.

## Open questions

- Favicon остался CDN-адресом `https://z-cdn.chatglm.cn/z-ai/static/logo.svg` (так в `layout.tsx`);
  локальная копия `logo.svg` лежит в `web/public/`. Переключить на `/logo.svg` — решение владельца.
- Чанк JS > 500 kB после минификации (recharts + framer-motion): нужен ли код-сплиттинг —
  решение координатора (сейчас это было бы отклонение от «без изменений поведения»).
- `VITE_DEV_API_TARGET` читается из `process.env` при загрузке `vite.config.ts`; если потребуется
  чтение из `.env`-файла именно для прокси — добавить `loadEnv` (сейчас достаточно переменной окружения).
- В legacy существовал мёртвый код (`ai-tab`, `splash-screen`, `scroll-indicator`, `chart-utils`,
  `category-icon`, `sonner.tsx` и пр.): он остался только в `legacy/`. Если он нужен как заготовка
  будущих экранов — решать на следующем этапе (сейчас не переносился по контракту).

## Status

готово
