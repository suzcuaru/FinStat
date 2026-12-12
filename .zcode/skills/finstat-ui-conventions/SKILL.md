---
name: finstat-ui-conventions
description: "Use when writing or restyling FinStat interface code: any component under src/components/finance, a new dialog, table, card, sticky panel, chart or settings control. Covers the token rules that keep light and dark themes working, the sticky header and status bar pattern, modal styling, fonts and the known Keep React pitfalls."
when_to_use: "Любая вёрстка или правка стиля в FinStat: вкладка, диалог, таблица, закреплённая панель, график, настройка внешнего вида."
---

# FinStat: правила интерфейса

> Перенесено из прежнего проекта. Пути вида `src/...` здесь означают `web/src/...`; путь `legacy/src/...` — файл в прежнем приложении. Шрифты и `globals.css` лежат в `web/src/`.

## Токены — только семантические

Цвета заданы CSS-переменными в oklch в `src/app/globals.css` (`:root` и `.dark`). В компонентах — только классы токенов:

| Нужно | Пиши | Не пиши |
|---|---|---|
| Основной текст | `text-foreground` | `text-metal-900`, `text-white`, `text-slate-900` |
| Второстепенный текст | `text-muted-foreground` | `text-metal-500`, `text-gray-400` |
| Поверхность | `bg-card` | `bg-white`, `bg-metal-900` |
| Фон | `bg-background` | `bg-gray-50` |
| Граница | `border-border` (или `/50`, `/60`) | `border-metal-100`, `border-gray-200` |
| Акцент | `bg-primary`, `text-primary`, `bg-sidebar-primary` | конкретный hex / oklch |

Причина практическая: пользователь меняет акцентный цвет в настройках, и он применяется как inline-переменные `--primary`, `--ring`, `--chart-1…3`, `--sidebar-*` на `document.documentElement` (см. `src/app/page.tsx`). Всё, что написано буквальным цветом, на смену акцента и на тёмную тему не отреагирует. В `worklog.md` такая замена уже выполнялась по всем вкладкам — не создавать новых мест.

**Компонент выглядит неправильно только в тёмной теме** → почти наверняка в нём буквальный цвет от сторонней библиотеки. Ищи `metal-`, `white`, `gray-`, `slate-` и заменяй по таблице.

## Набор компонентов

- База — shadcn/ui (стиль `new-york`), около 50 компонентов в `src/components/ui` (`components.json`). Сначала ищи там, потом `keep-react`, и только затем пиши своё.
- Иконки — `lucide-react`. Иконки категорий — через `src/lib/finance/category-icon.tsx`.
- Анимация — `framer-motion` (`motion`, `AnimatePresence`).
- Графики — обёртка `src/components/ui/chart.tsx` над Recharts; свой донат — `src/components/ui/donut-chart.tsx`; утилиты данных графиков — `src/lib/finance/chart-utils.tsx`.
- Суммы — `formatCurrency`, `formatTransactionAmount` из `src/lib/finance/utils.ts` (подпись и цвет по типу операции уже учтены).
- Формы — `react-hook-form` + `zod` (`@hookform/resolvers`).

## Тёмная тема и Keep React

Таблица транзакций сделана на Keep React. Его внутренняя обёртка `#tableScrollBar` не получает фон в тёмной теме — для этого в `globals.css` есть правила `.dark #tableScrollBar`. Если добавляешь компонент Keep React вне таблицы, проверь его в `.dark` вручную.

## Закреплённые панели

В приложении принят один приём, который надо сохранять при правках:

- Шапка содержимого (`ContentHeader`) — непрозрачная, без блюра: при прокрутке под ней не должно быть «сдвига цвета».
- Панель фильтров — `sticky top-0 z-10` с непрозрачным фоном.
- Подвкладки настроек — `sticky top-0 z-10 bg-background` с нижней границей.
- Исключение — нижняя строка состояния и нижняя мобильная панель: они намеренно стеклянные (`bg-card/50 backdrop-blur-2xl`). Это единственные места с блюром, не добавляй его в шапку и фильтры.

Вкладка кладёт своё содержимое в строку состояния событием `finstat-status-content` и очищает его в `useEffect` (подробности — скилл `legacy/agent-setup/skills/finflow-feature-dev/SKILL.md`).

## Модальные окна

Используется `Dialog` из `src/components/ui/dialog.tsx` с единым оформлением для всего приложения: затемнение фона, свечение по границе, согласованные размеры. Новый диалог не стилизуй с нуля — возьми существующий как образец (`src/components/finance/goals/goal-dialog.tsx`, `src/components/finance/transactions/transaction-form-dialog.tsx`). История появления этого стиля — сессия «Modal/Dialog Visual Enhancement» в `worklog.md`.

## Шрифты

- По умолчанию — системный шрифт (`system-ui`). Geist подключён через `next/font` и покрывает только латиницу, поэтому для русского текста рассчитывай на системный.
- Пользователь может выбрать Inter, Roboto, Open Sans, Nunito, Montserrat или загрузить свой файл (`FONT_FAMILY_OPTIONS`, `GOOGLE_FONT_URLS` в `settings-tab.tsx`). Не задавай `font-family` в компонентах — шрифт меняется глобально.
- Пользователь меняет размер шрифта и масштаб интерфейса (`finstat-font-size`, `finstat-ui-scale`). Не фиксируй высоты и ширину текстовых блоков в `px` — используй `rem`/`em` и `min-h-*`.

## Мобильная версия

- На десктопе — сайдбар, на мобильных — нижняя панель только с вкладками из `PRIMARY_IDS` (`dashboard`, `transactions`, `analytics`); остальные — через меню.
- Таблицы имеют карточный мобильный вид (`TransactionCard`, `DateSeparatorMobile`). Новая колонка таблицы должна иметь представление и в карточке.
- Каждое изменение проверяй на ширине ~390 px.

## Перед завершением

- [ ] `grep -nE "metal-|bg-white|text-white|gray-|slate-|#[0-9a-fA-F]{6}|oklch\(" <твой файл>` не даёт новых попаданий в разметке.
- [ ] Проверено в светлой и тёмной теме.
- [ ] Проверено на мобильной ширине.
- [ ] Проверено после смены акцентного цвета в настройках (хотя бы на одном нестандартном цвете).
