# Э2-В — интерфейс входа и меню пользователя (frontend)

## Summary

Реализован раздел 7 контракта `E2-AUTH-CONTRACT.md`: экран входа с тремя режимами по ответу `getAuth`, настоящий auth-store поверх `/api/auth/*`, помощник `api.ts` с обработкой 401 от `/api/data`, меню пользователя в сайдбаре (роль, смена пароля, выход) и ролевые настройки («Данные» — копии только для администратора, подраздел «Администрирование» — список пользователей, роли, сброс пароля, удаление). Серверная часть ещё не готова — интерфейс проверен только статически.

## Files Modified

- `src/lib/finance/api.ts` — **новый**: `apiPost`/`apiGet`, `ApiError`, при 401 сброс входа + событие `finflow-session-expired`.
- `src/lib/finance/auth-store.ts` — переписан: `login`/`register`/`logout`/`changePassword`/`loadAuth`, `user { id, name, role }`, `isAdmin`; sessionStorage-флаг и `setPassword`/`createNewProfile` удалены.
- `src/components/finance/auth/login-screen.tsx` — переписана форма: первый запуск → создание администратора, вход, регистрация; ошибки сервера текстом; внешний вид сохранён.
- `src/components/finance/auth/change-password-dialog.tsx` — **новый**: смена своего пароля (текущий/новый/подтверждение).
- `src/components/finance/settings/admin-tab.tsx` — **новый**: «Администрирование» (`listUsers`, `setUserRole`, `setUserPassword`, `deleteUser`; для своей строки — только метка «Это вы»).
- `src/components/finance/layout/app-layout.tsx` — меню пользователя в сайдбаре (имя, роль, «Сменить пароль», «Выйти»).
- `src/components/finance/settings/settings-tab.tsx` — «Данные» по роли (копии — админ; экспорт JSON/CSV, «Демо-данные», «Сбросить мои данные» — всем), подраздел «Администрирование», обработчики копий через `apiPost`.
- `src/lib/finance/store.ts`, `src/lib/finance/settings-utils.ts`, `src/app/page.tsx` — прямые `fetch('/api/data')` заменены на `apiPost`/`apiGet`; оптимистичные обновления сохранены; sendBeacon не тронут.

## Key Changes

- Состояние входа определяется ответом сервера (HttpOnly-cookie), а не sessionStorage: `loadAuth()` при старте вызывает `getAuth` и считает пользователя вошедшим, если вернулся `user`.
- 401 от `/api/data` в любом месте приложения сбрасывает вход и показывает экран входа; сетевые ошибки ведут себя как раньше (оптимистичные апдейты).
- Первый запуск (`isFirstLaunch`) — форма создания администратора уходит в `POST /api/auth/register` (первая запись получает `admin` на сервере).
- Скрытие админских пунктов — только удобство: права проверяет сервер.

## Status

- `cmd //c "scripts\\test.bat"` (из Git Bash): линтер — чисто, `tsc --noEmit` — 0 ошибок, `bun test` — 81 pass / 0 fail.
- В браузере не прогонялось (серверная часть Э2 ещё не готова; проверит координатор). База данных не трогалась, коммитов нет.
- Известные остатки: подсказка с именем администратора на экране входа не добавлена (имя неизвестно клиенту до входа); 401 от `/api/ai-chat`, `/api/ai-tools` обрабатывается только текстом ошибки в самом AI-табе (вне задачи); неиспользуемый `splash/splash-screen.tsx` оставлен как есть.
