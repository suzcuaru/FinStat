# Шрифты FinFlow

В репозитории **нет файлов шрифтов**. Этот файл описывает, как шрифты устроены в проекте.

## Какие шрифты используются

| Шрифт | Как подключён | Где применяется |
|---|---|---|
| Системный (`system-ui, -apple-system, sans-serif`) | по умолчанию | Интерфейс целиком, пока пользователь не выбрал другой |
| Geist Sans | `next/font/google`, переменная `--font-geist-sans`, подмножество `latin` | Задаёт `--font-sans` в `globals.css` |
| Geist Mono | `next/font/google`, переменная `--font-geist-mono`, подмножество `latin` | Задаёт `--font-mono` в `globals.css` |
| Inter, Roboto, Open Sans, Nunito, Montserrat | CSS с `fonts.googleapis.com`, ссылка добавляется на страницу при выборе | По выбору пользователя |
| Собственный файл пользователя | загружается в настройках | По выбору пользователя |

Место в коде: подключение Geist — `src/app/layout.tsx`; список вариантов и ссылки Google Fonts — константы `FONT_FAMILY_OPTIONS` и `GOOGLE_FONT_URLS` в `src/components/finance/settings/settings-tab.tsx`.

## Что важно знать

- **Geist покрывает только латиницу.** Для русского текста, даже если выбран Geist, работает системный шрифт.
- **Пять шрифтов из списка подгружаются из сети** при первом выборе. Без доступа к Google Fonts интерфейс останется на системном шрифте.
- **Загруженный пользователем шрифт хранится в браузере**, в localStorage (`finflow-custom-font-data`, `finflow-custom-font-name`). В файлах проекта и в базе данных его нет: в другом браузере или на другом устройстве его нужно загрузить заново.

## Если понадобятся сами файлы шрифтов

- **Geist** — открытый шрифт, распространяется через npm-пакет `geist` и через репозиторий vercel/geist-font. В сборке Next.js файлы появляются в `.next/static/media/` после `bun run build`.
- **Inter, Roboto, Open Sans, Nunito, Montserrat** — открытые шрифты Google Fonts; их можно скачать с fonts.google.com или получить через пакеты `@fontsource/<имя>`.

Чтобы проект не зависел от сети, шрифты стоит перенести в проект через `next/font/local` или `@fontsource`. Сейчас это не сделано.

Машинчитаемое описание — `fonts` в `../styles/design-tokens.json`.
