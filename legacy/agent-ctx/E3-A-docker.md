# E3-A — Docker: один контейнер приложения

## Summary

Выполнен раздел 1 контракта `E3-E4-CONTRACT.md`: многостадийный `Dockerfile` (установка зависимостей bun, сборка Next standalone, отдельный комплект Prisma CLI для миграций), сценарий запуска `deploy/entrypoint.sh` (каталоги данных, секрет, базирование старой базы, `migrate deploy`, сервер), `docker-compose.yml` с томом данных, публикацией на `${FINFLOW_BIND:-127.0.0.1}:${FINFLOW_PORT:-3000}`, healthcheck и необязательным сервисом Caddy (профиль `https`), `deploy/Caddyfile`, пример `.env.docker.example`, `docs/DEPLOY.md`, удалён `.zscripts/`. Все проверки раздела 6 пройдены локально на временном каталоге данных, порту 3200; настоящая база не затронута.

## Files Modified

- `Dockerfile` — новый; 4 стадии: deps (bun install + prisma generate под linux), build (next build + postbuild + движок клиента в standalone), migrator (Prisma CLI 6.19.2 с движками), runtime (node:22-bookworm-slim + sqlite3 + openssl, USER node, HEALTHCHECK).
- `.dockerignore` — новый; `db`, `backups`, `.env*`, данные, настольное приложение, тесты и служебные каталоги в образ не попадают.
- `deploy/entrypoint.sh` — новый; LF: каталоги `${DATA_DIR}` (`db`, `backups/app`), генерация/чтение `${DATA_DIR}/.finflow-secret`, распознавание базы старого формата, `migrate deploy`, понятные ошибки и `exit 1`, `exec node server.js`.
- `docker-compose.yml` — новый; сервис `app` (том `${FINFLOW_DATA:-./data}:/data`, порт `${FINFLOW_BIND:-127.0.0.1}:${FINFLOW_PORT:-3000}:3000`, `unless-stopped`, healthcheck, переменные контракта) и сервис `caddy` (профиль `https`, порты 80/443, свои тома для сертификатов).
- `deploy/Caddyfile` — новый; сайт `{$FINFLOW_DOMAIN:localhost}`, прокси на `app:3000`, HSTS.
- `.env.docker.example` — новый; пример всех переменных compose с комментариями (включая `TRUST_PROXY=1` для профиля https).
- `docs/DEPLOY.md` — новый; требования, первый запуск, перенос базы, домашний сервер (VPN/домен+HTTPS), VPS, обновление, перенос машины, копия тома, утерянный пароль администратора, `FINFLOW_SECRET`, диагностика, пометка старого корневого `Caddyfile` устаревшим.
- `.gitignore` — добавлены `/data/`, `.env.docker`, исключение `!.env.docker.example`.
- `.zscripts/*` — удалены из индекса (`git rm -r --cached`) и с диска, без коммита (готово к коммиту координатором).

## Key Changes

- Миграции выполняются при старте контейнера Prisma CLI, скопированным в образ отдельной стадией через `npm install --omit=dev prisma@6.19.2` (версия разрешена в `bun.lock`); каталог копируется с `--chown=node:node`, потому что CLI при запуске делает chmod своих движков — от root-владельца падал с «Can't write to …/@prisma/engines».
- `openssl` установлен в стадиях deps и migrator до обращения к Prisma: без него Prisma не определяет OpenSSL 3 и скачивает движки `debian-openssl-1.1.x`, неработающие на bookworm (проверено на практике, ошибка воспроизведена и исправлена). В финальной стадии `openssl` (libssl3) нужен движкам при исполнении, `sqlite3` — entrypoint для распознавания старой базы.
- База старого формата (таблица `Auth` есть, `_prisma_migrations` нет): entrypoint выполняет `prisma migrate resolve --applied 20261124000000_baseline`, затем обычный `migrate deploy` накатывает ledger, users_sessions, data_ownership. Без этого `migrate deploy` падает с P3005.
- `FINFLOW_SECRET` при незаданной переменной генерируется entrypoint'ом в `${DATA_DIR}/.finflow-secret` (права 600) и читается оттуда при последующих запусках.
- Ошибки миграций, повреждённой базы и недоступного каталога данных — понятное сообщение на русском и выход с кодом 1; сервер не стартует.
- `TRUST_PROXY=1` для профиля https включается строкой в `.env.docker` (профили compose не могут менять окружение другого сервиса); продокументировано в примере и DEPLOY.md.

## Verification

Всё на копиях данных во временных каталогах, порт 3200/3201, база `db/custom.db` не открывалась. Контекст сборки — `git archive HEAD` + новые файлы (чистое состояние, чужие правки не попадали).

1. Сборка `docker build -t finflow:local` из чистого контекста — успешно, образ 758 МБ (первая сборка ~7 мин, повторная из кэша ~2 мин).
2. Пустой том: все 4 миграции применены, контейнер healthy; `GET /` → 200; `POST /api/data {action:"getAuth"}` → `{"isFirstLaunch": true}`; `POST /api/auth/register` → роль `admin` (проверено и по API, и чтением базы тома).
3. Старая база `backups/custom-20261124-193648.db` как `db/custom.db`: «обнаружена база старого формата», baseline помечен применённой, 3 миграции применены; в базе 4 счёта и 87 операций, пользователь `admin` (роль admin, legacy-пароль), таблица `Auth` удалена; `getAuth` → `isFirstLaunch: false`; приложение отвечает 200.
4. `docker restart` — healthy, данные на месте (4/87). Пересоздание контейнера на том же каталоге — секрет прочитан из тома, «No pending migrations», данные на месте.
5. Повреждённый файл базы — сообщение «Файл базы … повреждён или не читается», код выхода 1. Read-only том — «Каталог /data недоступен для записи…», код выхода 1.
6. Чистота образа: `find / -name "*.db" -o -name ".env"` — пусто.
7. Не root: `whoami` → `node`, `Uid` процесса сервера `1000` (next-server v16.1.3). HEALTHCHECK → healthy.
8. `docker compose config` — валиден без профиля и с `--profile https`; сквозной запуск `docker compose up -d` в чистом контексте: `.env.docker` подхвачен (порт 3201), каталог данных создан (`db`, `backups/app`), healthy, `isFirstLaunch: true`.
9. `caddy validate --config /etc/caddy/Caddyfile` — Valid configuration (с `FINFLOW_DOMAIN` и с дефолтом).

Не проверено: HTTPS с настоящим доменом и Let's Encrypt (нужен публичный домен — проверена только валидность конфига); работа на arm64 (образ собран для linux/amd64); планировщик копий и FTP — их код в HEAD ещё отсутствует (задача Б).

## Status

Готово. `finflow:local` оставлен на машине. Коммитов нет; `package.json`/`bun.lock` для Docker-команд не менялись — команды описаны в `docs/DEPLOY.md` (`docker compose up -d --build`), добавление npm-скриптов за координатором.
