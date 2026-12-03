# Д0-V5 — отчёт: построчная сверка `docs/11-deploy.md`

Дата: 03.12.2026 · Исполнитель: задача V5 этапа Д0 · Контракт: `agent-ctx/D0-DOCS-CONTRACT.md` (версия 2)

## Summary

Проведена построчная сверка `docs/11-deploy.md` (кроме раздела «Состояние на 02.12.2026», его ведёт
координатор) с реальными файлами `deploy/`, кодом сервера и источниками legacy. Найдено и исправлено
30 расхождений; самые существенные — в разделе 2.4 (в документе описывались шаги запуска, которых в
коде нет: проверка целостности при старте, проверка секрета и каталога данных) и в разделе 2.8
(таблица манифестов «по одному файлу на ресурс» заменена реальным одним файлом `finflow.yaml`).

## Files Modified

- `docs/11-deploy.md` — правки по всей сверенной части (шапка, 2.1–2.9, «Открытые вопросы»).
- `agent-ctx/D0-V5-deploy.md` — этот отчёт.

## Key Changes

1. Шапка: «Версия 2 · 2026-12-02 · статус: черновик» → «Версия 3 · 2026-12-03 · статус: на проверке
   (сверен с файлами `deploy/` и кодом 03.12.2026, задача V5)».
2. 2.1, вводный абзац и таблица стадий: было «требования к стадиям», где стадия Rust «сначала только
   `Cargo.toml` и `Cargo.lock` — слой зависимостей кэшируется отдельно от кода» → таблица приведена к
   реальному файлу: стадии в порядке `web` → `build` → `runtime`, базовые образы через `ARG`
   (`RUST_IMAGE`, `BUN_IMAGE`), в стадии сборки копируются `Cargo.toml`, `Cargo.lock` и следом
   `crates/`, `migrations/` — без отдельного слоя зависимостей; `cargo build --${PROFILE}`
   (`deploy/Dockerfile:4–23`).
3. 2.1: добавлено, что миграции включаются в бинарник при компиляции (`include_str!`,
   `crates/finflow-core/src/db.rs:11–32`), поэтому в runtime-стадии `migrations/` нет.
4. 2.1, `HEALTHCHECK`: добавлены реальные параметры `--interval=30s --timeout=10s
   --start-period=10s --retries=3` (`deploy/Dockerfile:43–44`).
5. 2.1, пункт о кэшировании: уточнено, что `crates/` и `migrations/` попадают в тот же слой следом за
   манифестами (`deploy/Dockerfile:19–21`) и комментарий в Dockerfile про отдельный слой не выполняется.
6. 2.2, строка `models/`: добавлено «планируется (R8), каталог образом не создаётся».
7. 2.3, `FINFLOW_SECRET`: было «генерацию делает сам бинарник при старте» → «читает и создаёт модуль
   копий при первом обращении к шифрованию, не при старте; права `0600` на unix, повреждённый файл
   пересоздаётся» (`crates/finflow-app/src/backups/secret.rs:23–53`).
8. 2.3, `TRUST_PROXY`: было «доверять `X-Forwarded-For`» → «`X-Forwarded-Proto` (HTTPS для cookie),
   `X-Forwarded-For` и `X-Real-IP` (адрес клиента)» (`crates/finflow-server/src/main.rs:394–409`).
9. 2.3, `FINFLOW_JOBS`: «`1` — включён, `0` — выключен» → «выключен только значением `0`»
   (`crates/finflow-app/src/backups/scheduler.rs:31–33`).
10. 2.3: добавлен абзац «откуда значения» — что зашито в образ через `ENV`
    (`deploy/Dockerfile:35–39`), а что подставляет код, и какие у кода значения по умолчанию
    (`DATA_DIR=./data`, `FINFLOW_WEB_DIR=web/dist`, `HOSTNAME=127.0.0.1`; `main.rs:28–43, 69–74`).
11. 2.4, шаг 2: было «создание каталогов данных; проверка `DATA_DIR` на запись; понятное сообщение
    (перенесено из legacy entrypoint)» → реально только создание каталога базы, отдельных проверок
    legacy нет, при отказе — общий текст ошибки и код 1 (`main.rs:207–245`).
12. 2.4, шаг 3: было «секрет: `FINFLOW_SECRET` или чтение/создание файла» как шаг запуска →
    «секрет — не шаг запуска», выполняется лениво модулем копий (`secret.rs:23–53`).
13. 2.4, шаг 5: было «проверка целостности журнала (`ledger_integrity`); расхождение — остановка» →
    удалено: в `serve` целостность при старте не проверяется, свёрку делает команда `check`;
    расхождение с `docs/01-architecture.md`, раздел 10, отмечено в «Открытых вопросах».
14. 2.4, шаг 6: «если `FINFLOW_JOBS=1`» → «если `FINFLOW_JOBS` не `0`»; добавлено, что прерванные
    отправки при старте помечаются `failed` и повторяются первым тактом.
15. 2.4, остановка: было «закрывает базу (WAL) и выходит с кодом 0; `HEALTHCHECK` после `SIGTERM`
    должен падать сразу» → код даёт плавную остановку axum (перестаёт принимать соединения, дожидается
    текущих; `main.rs:241–267`), в Kubernetes — `terminationGracePeriodSeconds: 30`; отдельного
    чекпоинта WAL нет; «не проверено» сохранено.
16. 2.5: «`healthcheck` — то же самое для `HEALTHCHECK` и проб Kubernetes» → «для `HEALTHCHECK` и
    стартовой пробы; сам открывает `GET /api/health` на `127.0.0.1:PORT`, код 0 при `HTTP 200`»
    (`main.rs:183–205`); `readiness`/`liveness` идут через `httpGet` того же маршрута.
17. 2.6, `check`: было «открыть базу только для чтения» → «применить миграции, затем сверить журнал
    со счетами…; при расхождении — код выхода 1» (`main.rs:130–164`).
18. 2.6, `admin set-password`: было «задать пароль администратора» → «задать пароль учётной записи по
    имени» (`main.rs:95–127`); в 2.9 команда дополнена `-f deploy/docker-compose.yml`.
19. 2.6, `backup create`: добавлено «применить миграции», каталог `<DATA_DIR>/backups/app`
    (`main.rs:168–180`).
20. Заголовки 2.7–2.9: `##` → `###` — единый уровень с 2.1–2.6.
21. 2.7 (правило профиля HTTPS) и 2.9 (шесть команд): голое `docker compose …` → `docker compose -f
    deploy/docker-compose.yml …` — compose-файл лежит в `deploy/` (согласовано с разделом
    «Состояние», строка 18, и комментарием самого compose-файла).
22. 2.9, «Обновление»: ссылка «раздел 2.10» (такого раздела нет) → «см. „Копия тома вручную“ ниже».
23. 2.8, вводный абзац: «`limits` 512Mi» → «`limits` — только память 512Mi» (лимит CPU не задан;
    `finflow.yaml:89–94`).
24. 2.8, таблица ресурсов: было семь файлов `namespace.yaml`…`ingress.yaml` → ресурсы одного файла
    `finflow.yaml` в порядке следования (Namespace, ConfigMap, Secret, PVC, Deployment, Service,
    Ingress); строка Secret: заглушка `CHANGE-ME`, «в git не попадает» убрано — файл с манифестами
    хранится в git; строка Ingress: класс `nginx` и домен-пример `finflow.example.com` — заменить.
25. 2.8: добавлен абзац о `deploy/kubernetes/README.md` (чек-лист до применения, команды).
26. 2.8, пункт «не root»: добавлен `runAsGroup: 10001` (`finflow.yaml:70–74`).
27. 2.8, пункт «ресурсы»: было «`requests` и `limits` для CPU и памяти (50m/64Mi и 512Mi)» →
    «`requests` 50m CPU и 64Mi, `limits` — только память 512Mi».
28. 2.8, «Обновление»: «правка `deployment.yaml`» → «правка `finflow.yaml` и
    `kubectl apply -f deploy/kubernetes/`» (отдельного `deployment.yaml` нет).
29. 2.8, Helm: было «Helm-чарт не планируется (см. `docs/00-overview.md`, раздел 7)» → «контрактом не
    предусмотрен…; нужен ли Helm — открытый вопрос владельца»: в `00-overview.md`, раздел 7, Helm
    стоит в открытых вопросах, а не в решениях.
30. Раздел 3 («Открытые вопросы»): добавлены три пункта — проверка целостности при старте `serve` не
    реализована; понятные проверки каталога данных из `legacy/deploy/entrypoint.sh` не перенесены;
    `legacy/.env.docker.example` отсутствует в `legacy/` (ссылка из 1.3 теперь не «висячая»).

## Verification

Бэкап перед правками: `cmd //c "scripts\\backup.bat"` → `OK code -> backups\code\code-20261203-085621.zip`.
Сборка, тесты и docker-команды не запускались (не правится код; Docker Desktop на паузе).

Сверены построчно (примерно 115 утверждений по всем разделам, кроме «Состояния»):

- Раздел 1 («как есть», ~32 утверждения): `legacy/Dockerfile` (стадии, openssl до `prisma generate`,
  postbuild, migrator `prisma@6.19.2`, runtime `node:22-bookworm-slim` + `sqlite3` + `openssl`,
  `USER node`, `HEALTHCHECK` по корневой странице, `VOLUME`/`EXPOSE`/`TZ`), `legacy/.dockerignore`,
  `legacy/deploy/entrypoint.sh` (каталоги, секрет 32 байта hex/umask 077, базирование
  `20261124000000_baseline`, `exec node …/server.js`), `legacy/docker-compose.yml` (том, публикация,
  `env_file` optional, healthcheck, сервис caddy), `legacy/deploy/Caddyfile` (идентичен целевому),
  `legacy/docs/DEPLOY.md` (все сценарии 1.5), `legacy/agent-ctx/E3-E4-CONTRACT.md`, раздел 1 (все 8
  переменных 1.4), `legacy/agent-ctx/E3-A-docker.md` (758 МБ, `TRUST_PROXY` через `.env.docker`).
- Раздел 2 (целевое, ~80 утверждений): `deploy/Dockerfile` (все стадии, `ARG`, `ENV`, `VOLUME`,
  `USER`, `HEALTHCHECK`, `ENTRYPOINT`/`CMD`), `deploy/docker-compose.yml` (встроенный YAML в 2.7
  сверен построчно — совпадает с файлом), `deploy/Caddyfile` (идентичен legacy), `deploy/.env.docker.example`,
  `.dockerignore`, `deploy/kubernetes/finflow.yaml` (все значения: PVC 1Gi, `Recreate`,
  `terminationGracePeriodSeconds: 30`, `securityContext` 10001, `requests` 50m/64Mi, `limits` 512Mi
  без CPU, пробы 5с/12, 10с, 30с, Service 80→http, Ingress nginx + `proxy-body-size: 8m`, ConfigMap,
  Secret `CHANGE-ME`), `deploy/kubernetes/README.md`, `crates/finflow-server/src/main.rs` (команды,
  `Config::from_env`, `serve`, `healthcheck`, `shutdown_signal`), `crates/finflow-core/src/db.rs`
  (`include_str!` миграций, `open_and_migrate`), `crates/finflow-app/src/backups/secret.rs` и
  `scheduler.rs` (секрет, `FINFLOW_JOBS`), `docs/10-backups.md` (версия 2 — реализовано),
  `docs/13-build.md`, `docs/00-overview.md` (Helm — раздел 7), `agent-ctx/R0-TOOLS-CONTRACT.md`
  (файл существует).
- Раздел 3: восемь прежних пунктов сверены с известными фактами и legacy (кэш, SIGTERM, пробы,
  планировщик при `Recreate`, HTTPS, arm64 — `E3-A-docker.md:42`, CronJob/RWO, кластер).

Не сверено и почему:

- Поведение в живом контейнере (сборка образа, `healthcheck` в Docker, профиль `https`, размер 145 МБ)
  — docker-команды запускать запрещено; опираюсь на раздел «Состояние» (проверено координатором) и файлы.
- Kubernetes-манифесты — только текстовая сверка с `finflow.yaml`; применение не проверялось
  (кластера нет), помечено в документе.
- `SIGTERM`-поведение и значения проб на кластере — не проверены, остаются в «Открытых вопросах».

## Deviations from contract

Нет. Правились только `docs/11-deploy.md` (кроме раздела «Состояние») и этот отчёт; файлы `deploy/`,
код и `docs/01-architecture.md` не менялись — замеченное в них вынесено в «Открытые вопросы».

## Open questions

1. `deploy/Dockerfile:18`: комментарий «Сначала только манифесты — слой зависимостей кэшируется
   отдельно от кода» не соответствует коду — следом сразу `COPY crates` и `COPY migrations`.
   Предложение: убрать комментарий или реализовать честный слой зависимостей (заглушки крейтов /
   `cargo-chef`); править `deploy/` задание не позволяло.
2. `docs/01-architecture.md`, раздел 10, обещает «проверку целостности» в потоке запуска сервера; в
   `serve` её нет. Внести в запуск или поправить `01` — решение координатора (документ `01` не мой файл).
3. `legacy/.env.docker.example` не сохранился в `legacy/`, хотя упомянут в `legacy/docs/DEPLOY.md`
   (строки 14, 23) и отчёте Э3-A; для целевого `deploy/` файл есть. Восстанавливать ли эталон в `legacy/`?
4. Координатору про раздел «Состояние» (строка 21, не моя зона): «Открытые вопросы… (кэш зависимостей,
   Helm, storage class, подпись)» — «Helm» теперь в разделе 3 есть, но «storage class» и «подпись»
   образа в документе нигде не обсуждаются. Предлагаю поправить строку 21 или добавить эти вопросы в раздел 3.
5. `finflow.yaml` с Secret-заглушкой хранится в git: реальное значение после заполнения легко
   закоммитить случайно. Зафиксировано в таблице 2.8; возможное решение (заполнять через
   `kubectl create secret` вместо правки файла) — на усмотрение координатора.

## Status

готово — документ сверен с файлами и кодом 03.12.2026, ждёт проверки координатора.
