# R5-5 — отчёт: переименование FinFlow → FinStat (интерфейс)

Дата: 12.12.2026 · Исполнитель: координатор (агент не запускался — работа выполнена координатором по решению владельца «работай сам») · Контракт: `agent-ctx/R5-DESKTOP-CONTRACT.md` (версия 8, раздел 3л)

## Summary

Ключи хранилища, события, CSS-переменная, названия и строки интерфейса переименованы в FinStat. Значения старых ключей `finflow-*` один раз копируются в `finstat-*` при запуске (правило 7); старые ключи не удаляются. Ключи, существующие только в прежнем приложении (чат AI, пользовательские иконки), не переносятся.

## Files Modified

- `web/src/lib/finance/storage-migration.ts` (новый) — `migrateLegacyStorageKeys()`: копирование `finflow-*` → `finstat-*` один раз; `LEGACY_ONLY_KEYS` не переносятся.
- `web/src/main.tsx` — вызов `migrateLegacyStorageKeys()` до отрисовки приложения.
- `web/src/lib/finance/api.ts` — `FINSTAT_SESSION_EXPIRED_EVENT`, `FINSTAT_MAINTENANCE_EVENT`, строки FinStat.
- `web/src/lib/finance/auth-store.ts`, `App.tsx` — события `finstat-session-expired`.
- `web/src/globals.css` — `--finstat-titlebar-h`.
- `web/src/components/finance/layout/{app-layout,title-bar}.tsx` — CSS-переменная, бренд «FinStat».
- `web/src/components/finance/settings/settings-tab.tsx` — ключи `finstat-*`, `data-finstat-font`, имена файлов экспорта `finstat-export-*`, шрифт `FinStatCustom`.
- `web/src/components/finance/{accounts,analytics,budgets,transactions,dashboard}/…`, `ui/notification-bell.tsx` — события `finstat-navigate`, `finstat-filter-account`, `finstat-status-content`, ключ `finstat-currency-enabled`, `finstat-accounts-view`.
- `web/src/components/finance/auth/{login-screen,onboarding-modal}.tsx` — бренд и строки FinStat.
- `web/src/components/finance/settings/backup-settings-form.tsx` — placeholder `/finstat-backups`.
- `web/index.html`, `web/package.json`, `web/README.md`, `web/public/{icon,favicon}.svg` — название FinStat.
- `web/tests/storage-migration.test.ts` (новый) — тесты переноса ключей.
- `web/tests/legacy-import-transport.test.ts` — текст ошибки импорта без прежнего имени.

## Key Changes

1. **Ключи хранилища (правило 7).** Все чтения/записи настроек используют префикс `finstat-`; при запуске (`main.tsx`) старые ключи `finflow-*` копируются в новые, если новых ещё нет; старые не удаляются. Резервный чтение в `settings-tab.tsx` (`finstat-${key}`) согласован с переносом.
2. **События.** Все кастомные события и их константы — префикс `finstat-` с обеих сторон (отправка и обработка).
3. **CSS-переменная.** `--finstat-titlebar-h` во всех местах (globals.css, раскладка, панель заголовка, экран входа).
4. **Названия.** BRAND «FinStat», заголовок страницы, description/keywords, имя пакета `finstat-web`, идентификаторы градиентов в SVG, файлы экспорта.
5. **Спека 4.1.** Ключи `finflow-ai-chat-messages`, `finflow-ai-chat-pdfs`, `finflow-custom-icons` не переносятся (читателей в `web/` нет).

## Verification

- `bun run lint`, `bun run typecheck` — чисто; `bun run test` — 49 тестов (47 прежних + 2 новых о переносе ключей); `bun run build` — зелёный.
- `scripts/test.bat` — «OK checks passed».

## Deviations from contract

- Частичные правки остановленной попытки (App.tsx, main.tsx, settings-utils.ts, storage-migration.ts) не откатывались — доделаны и включены в этот отчёт (правило «не откатывать чужую работу»).

## Open questions

- Владелец проверит в окне: настройки (тема, периоды, акцент) после переноса ключей читаются верно; старый каталог данных и профиль окна — в отчёте R5-5-rename-rust.md.

## Status

готово — на проверке владельцем