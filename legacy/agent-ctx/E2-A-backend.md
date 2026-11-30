# Э2-А — серверное ядро входа (backend)

## Summary

Реализованы разделы 2, 3, 4 контракта E2-AUTH-CONTRACT и `changePassword` из раздела 6: модели `User`/`Session` вместо `Auth`, миграция с переносом владельца, модуль `src/lib/finance/auth.ts` (scrypt-хеши, сессии в БД, rate limit, валидация), маршруты `/api/auth/*`, перевод `/api/data` на сессии (401 без входа, `getAuth`/`healthCheck`/`checkIntegrity` публичные, `changePassword`), проверка сессии в `ai-chat`/`ai-tools`, удалён `simpleHash`. Колонки `userId` у данных (раздел 5) и интерфейс (раздел 7) не тронуты — за них отвечает Э2-B.

## Files Modified

- `prisma/schema.prisma` — модели `User` (name @unique, role, настройки AI/onboarding) и `Session` (id = SHA-256 токена); модель `Auth` удалена.
- `prisma/migrations/20261125100000_users_sessions/migration.sql` — разница схем + ручной перенос: строка `Auth` → владелец `user-admin` (имя из `Auth.userName` или `admin`, роль `admin`, хеш `legacy$…`; при пустом хеше — `legacy$*`, не совпадает ни с чем), затем `DROP TABLE "Auth"`.
- `src/lib/finance/auth.ts` (новый) — `hashPassword`/`verifyPassword` (scrypt N=16384,r=8,p=1, 64 байта, формат `scrypt$N$r$p$<соль>$<хеш>`; поддержка `legacy$`), сессии (токен 32 байта, в БД SHA-256, 30 дней, чистка устаревших при входе), cookie `finflow_session` (HttpOnly, SameSite=Lax, secure только по HTTPS), `getSessionUser`/`requireSession` (401 «Требуется вход»)/`requireAdmin` (403 «Нужны права администратора»), чистый `RateLimiter` (логин 10/15 мин, регистрация 20/час), `validateName` (2–40, буквы/цифры/`_`/`-`), `validatePassword` (8–128), `HttpError`.
- `src/app/api/auth/register|login|logout|me/route.ts` (новые) — по разделу 3 контракта; первая учётная запись получает `admin`; при входе устаревший хеш заменяется на scrypt; ошибки входа — одно сообщение.
- `src/app/api/data/route.ts` — убраны `setPassword`/`login`/`createNewProfile`; `getAuth`/`healthCheck`/`checkIntegrity` публичные, остальное и `GET` — 401 без сессии; `getAuth` с сессией — ответ по разделу 6; настройки пользователя пишутся в `User`; добавлен `changePassword` (400 при неверном текущем); `auth` в бэкапе больше не дампится и не восстанавливается (User/Session в бэкап не входят).
- `src/app/api/ai-chat/route.ts` — 401 без сессии, конфиг AI-провайдеров из `User` вошедшего.
- `src/app/api/ai-tools/route.ts` — только 401 без сессии.
- `src/lib/finance/db-utils.ts` — удалён `simpleHash`.
- `tests/password.test.ts`, `tests/auth-rules.test.ts` (новые) — хеши, legacy-формат, соли, валидация, RateLimiter (окно, блок, reset, независимые ключи).

## Key Changes

- Перенос данных сделан в миграции (INSERT…SELECT до DROP), а не в рантайме: контрактный сценарий «при первом обращении» покрыт детерминированно.
- Бонус-находка тестов: невалидный hex в scrypt-хеше давал пустые буферы и «принимал» любой пароль — `verifyScryptPassword` теперь требует непустой чётный hex и положительные N/r/p.
- `setUserName` валидируется теми же правилами имени и проверяет занятость (409).

## Status

Done. Проверки: `scripts\test.bat` — ALL CHECKS PASSED (lint, typecheck, 81 тест), `scripts\build.bat` — BUILD OK, миграция применена к копии `db/custom.verify.db`, curl-сценарий контракта пройден полностью (вход legacy → перехеш в scrypt, 401/429/400/409 по сценарию, logout/me, ai-роуты 401). Рабочая база `db/custom.db` не тронута, копия удалена, сервер остановлен.
