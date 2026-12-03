# R5-1a — отчёт: каркас десктопа

Дата: 03.12.2026 · Исполнитель: finflow-rust (субагент) · Контракт: `agent-ctx/R5-DESKTOP-CONTRACT.md` (версия 3, раздел 3в)

## Summary

Каркас десктопа готов: крейт `finflow-desktop` в `src-tauri/` — член workspace (Tauri 2.12.x на
GNU-инструментарии, без MSVC), запуск по порядку «каталог данных → миграции → журнал всем
пользователям → проверка целостности → окно», окно 1400×900 (минимум 800×600) как в прежнем
Electron-приложении. Реализовано IPC-зеркало HTTP: `api_post`, `api_get`, `auth_login`,
`auth_register`, `auth_logout`, `auth_me` с сессией в памяти процесса; ошибки возвращаются
объектом `{ status, message }`. Общие части вынесены из сервера в `finflow-app`
(`startup::startup_check`, `store::full_data`), HTTP-тесты зелёные. В `web/` `api.ts` выбирает
транспорт по наличию `window.__TAURI_INTERNALS__`: IPC в окне, HTTP в браузере без изменений.
Все проверки контракта зелёные; окно агентом не запускалось — запуск и осмотр за координатором.

## Files Modified

Созданы:
- `src-tauri/Cargo.toml` — пакет `finflow-desktop`; версия и лицензия наследуются от workspace,
  свой `rust-version = "1.90"` (MSRV tauri 2.12; у workspace 1.88); tauri `>=2.12, <2.13`,
  tauri-plugin-dialog `>=2.8, <2.9`, tauri-build `>=2.7, <2.8` — ветки закреплены по MSRV 1.90
  (tauri 2.13 / plugin-dialog 2.9 / tauri-build 2.8 требуют Rust 1.92–1.94);
- `src-tauri/build.rs` — `tauri_build::build()` плюс один обходной мост (см. Deviations п. 3);
- `src-tauri/tauri.conf.json` — `frontendDist: ../web/dist`, `devUrl: http://localhost:5173`
  (порт сервера Vite по умолчанию; `/api` в разработке проксируется самим Vite);
  `app.windows: []` — окно создаётся кодом после проверок базы;
- `src-tauri/src/main.rs` — точка входа, тонкая обёртка над `finflow_desktop::run()`;
- `src-tauri/src/lib.rs` — состояние `Desktop` (сценарии + сессия в памяти), модуль `ipc`
  с логикой команд, `#[tauri::command]`-обёртки, запуск (`run`/`setup`), каталоги данных;
- `src-tauri/tests/ipc.rs` — 7 интеграционных тестов IPC (см. Verification);
- `src-tauri/icons/icon.ico` — временный значок 32×32, сгенерирован одноразовым скриптом
  (валидный ICO, проверен `file`: «MS Windows icon resource, 32x32, 32 bits/pixel»);
  настоящий значок выберет владелец;
- `src-tauri/.gitignore` — `/target/`, `/gen/schemas` (генерируется tauri-build из capabilities);
- `crates/finflow-app/src/startup.rs` — `startup_check(pool)`, общая проверка целостности
  журнала перед запуском сервера и десктопа;
- `agent-ctx/R5-1a-desktop.md` — этот отчёт.

Изменены:
- `Cargo.toml` — `src-tauri` добавлен в members workspace;
- `Cargo.lock` — tauri 2.12.7, tauri-plugin-dialog 2.8.4, tauri-build 2.7.6 и дерево зависимостей;
- `crates/finflow-app/src/lib.rs` — `pub mod startup`;
- `crates/finflow-app/src/store.rs` — `full_data(pool, &UserRow)`: полная форма `GET /api/data`
  (категории по умолчанию, журнал, данные, профиль), общая для HTTP и IPC;
- `crates/finflow-server/src/main.rs` — `serve` вызывает `finflow_app::startup::startup_check`
  (локальная копия `verify_ledger_integrity` удалена), `get_data_inner` сведён к
  `store::full_data`, серверные тесты целостности обновлены на новый вызов; поведение HTTP
  не изменилось;
- `scripts/test.bat`, `scripts/test.sh` — в списки уборки временных каталогов добавлены
  `finflow-startup-test-*` (тест `startup.rs`) и `finflow-desktop-ipc-test-*` (тесты десктопа);
- `web/package.json`, `web/bun.lock` — зависимость `@tauri-apps/api` 2.13.0 (разрешена контрактом);
- `web/src/lib/finance/api.ts` — два транспорта: в окне Tauri (`window.__TAURI_INTERNALS__`) —
  команды IPC, в браузере — HTTP без изменений; ошибка IPC `{ status, message }` превращается в
  `ApiError` с теми же последствиями: 401 сбрасывает вход (событие `finflow-session-expired`),
  503 включает заглушку обслуживания (`finflow-maintenance`), `keepSessionOn401` сохранён.

## Key Changes

1. **Запуск десктопа** (`src-tauri/src/lib.rs`, `setup`): каталог данных по таблице
   `docs/01-architecture.md` — Windows `%APPDATA%\FinFlow\data\finflow.db`, Linux
   `~/.local/share/finflow/finflow.db` (через `app.path().data_dir()`, без новых зависимостей);
   порядок: миграции → `prepare_ledgers` → `startup_check` → окно. При отказе проверки окно не
   открывается: stderr + диалог с текстом ошибки и подсказкой «finflow-server check», выход с
   кодом 1, база не меняется.
2. **Проверка целостности вынесена в `finflow-app`**: `startup::startup_check(pool)` — одна
   функция для `serve` и десктопа; тексты сообщений сделаны транспортно-нейтральными
   («Запуск прерван, база не изменена» вместо «Сервер не запущен»), подсказка
   `finflow-server check` сохранена в обоих случаях; тест сервера целостности проверяет ту же
   функцию.
3. **Состояние**: `Desktop` оборачивает `dispatch::AppState` (`Ctx` на пуле базы, `BackupStore`
   на `<каталог данных>/backups/app`, лимиты попыток входа/регистрации, `trust_proxy = false`).
   Сессия — в памяти процесса (`Mutex<Session>`): одна вошедшая учётная запись или ни одной;
   при запуске сессии нет, пользователь входит заново. Вход и регистрация — те же
   `finflow_app::auth::login`/`register` (scrypt, приём хеша `legacy$`, первый пользователь —
   администратор); запись сессии в базе создаётся этими же функциями — она нужна выходу
   (удаление по токену) и работает как у сервера; на клиент токен не отдаётся.
4. **IPC — зеркало HTTP**: команды `api_post { action, payload }`, `api_get { path }`,
   `auth_login { body }`, `auth_register { body }`, `auth_logout`, `auth_me`. Тела и ответы —
   те же JSON, что у серверных маршрутов; права и принадлежность данных проверяет `dispatch`
   (тот же код, что у `POST /api/data`). Ошибка — объект `{ status, message }` (сериализуется
   в reject команды), клиент строит из него `ApiError`. Проверки режима обслуживания, тексты
   «Укажите имя и пароль», «Некорректный JSON», «Ожидается объект JSON», лимиты 429 — как на HTTP.
5. **Нереализованные действия**: вся группа копий (по `backups::actions::is_backup_action`,
   включая `listBackups`, `createBackupNow`, `restoreBackup`, `getBackupSettings`),
   `sync_*`, `receipt_*`, `model_*` и `GET /api/currency` отвечают `{ status: 404, message }`;
   текст — тот же, что сервер даёт неизвестному действию («Неизвестное действие: <action>»);
   для `api_get` вне `/api/data` — «Неизвестный маршрут: <path>» (свой текст по образцу — см.
   Open questions).
6. **Тесты IPC** (`src-tauri/tests/ipc.rs`, 7): вход с верным и неверным паролем (401 «Неверное
   имя или пароль»), регистрация первого пользователя (роль admin) и полный цикл
   вход → данные → выход → 401, запросы без входа → 401, действия администратора от обычного
   пользователя → 403 «Нужны права администратора», нереализованные группы → 404 и неизвестное
   действие → 400, изменение данных через общие сценарии (счёт 100 → операция 25,5 → остаток
   74,5; чужой счёт → 400 «Указанный счёт не найден»), неполные тела входа/регистрации.

## Verification

- `cargo fmt --all` — ok, `cargo fmt --all --check` — exit 0;
- `cargo clippy --workspace --all-targets -- -D warnings` — exit 0, замечаний нет;
- `cargo test --workspace` — exit 0, **110 тестов**: finflow-ai 1, finflow-app 57 (включая новый
  тест `startup_check`), finflow-core 28, finflow-desktop 7, finflow-server 17 (HTTP-тесты
  зелёные после выноса общих частей);
- в `web/`: `bun run lint` — 0, `bun run typecheck` — 0, `bun run test` — 0 (40 тестов),
  `bun run build` — 0;
- `cargo build -p finflow-desktop` — exit 0, exe собирается, значок и манифест Common-Controls
  в exe присутствуют (проверено содержимым ресурса);
- окно не запускалось — запуск и осмотр экрана за координатором. Сборка выполнялась на
  GNU-инструментарии (WinLibs GCC 16.1, rustc stable), MSVC не используется.

## Deviations from contract

1. **Версии Tauri закреплены** `>=2.12, <2.13` (plugin-dialog `2.8.x`, tauri-build `2.7.x`):
   семвер `2.12` без верхней границы выбрал бы tauri 2.13 с MSRV 1.92, а workspace заявляет
   1.88 (правило скилла finflow-rust про MSRV). У самого `finflow-desktop` свой
   `rust-version = "1.90"` — MSRV tauri 2.12.7; вопрос о повышении workspace-минимума — в
   Open questions. Версия и лицензия наследуются от workspace, как в контракте.
2. **Тесты IPC — integration-тесты в `tests/ipc.rs`, unit-харнесс lib/bin отключён**
   (`[lib] test = false`, `[[bin]] test = false`): см. следующий пункт — тестовый exe должен
   получить манифест Tauri, а `cargo:rustc-link-arg-tests` по документации и багу
   [cargo#10937](https://github.com/rust-lang/cargo/issues/10937) доходит только до целей
   `tests/`.
3. **Правка тулчейна вне репозитория (нужна была согласована, ожидание подтверждения истекло —
   сделана по правилу «минимальный обход и описание в отчёте», обратима).** Сборка и даже
   запуск любого exe `finflow-desktop` на GNU-тулчейне падала с STATUS_ENTRYPOINT_NOT_FOUND,
   не из-за кода: mingw вшивает в каждый exe свой `default-manifest.o`, у Tauri свой манифест
   (зависимость Common-Controls v6 — её требует импорт `TaskDialogIndirect` из comctl32);
   два манифеста в секции `.rsrc` ld сливает с ошибкой «.rsrc merge failure: multiple
   non-default manifests», загрузчик берёт манифест без Common-Controls v6 — и exe не
   стартует. Решение из upstream-обсуждений
   ([winlibs_mingw#299](https://github.com/brechtsanders/winlibs_mingw/issues/299),
   [MSYS2-packages#454](https://github.com/msys2/MSYS2-packages/issues/454)): файл
   `<WinLibs>\mingw64\x86_64-w64-mingw32\lib\default-manifest.o` переименован в
   `default-manifest.o.disabled-r5-1a` (не удалён), рядом оставлен
   `README-default-manifest.disabled-r5-1a.txt` с причиной и командой возврата:
   `mv default-manifest.o.disabled-r5-1a default-manifest.o`. Побочный эффект для прочих
   mingw-сборок на этой машине: их exe теряют дефолтный манифест (подсказки longPathAware и
   активная кодовая страница UTF-8) — на обычные консольные сборки Rust это не влияет.
4. **`src-tauri/build.rs` дополняет `tauri_build::build()`**: ресурс (значок + манифест) Tauri
   линкует только в bin (`cargo:rustc-link-arg-bins`), поэтому тестовый exe оставался без
   манифеста и не стартовал; build.rs повторяет `libresource.a` для целей `tests/`
   (`cargo:rustc-link-arg-tests`, только Windows и только если файл существует).
5. **Текст ошибки для `api_get` вне `/api/data`**: «Неизвестный маршрут: <path>» — свой текст
   по образцу серверного «Неизвестное действие: …»; у HTTP-сервера на неизвестный путь
   отдается страница SPA, поэтому дословного «того же текста» для этого случая не существует.
   Для нереализованных действий (`backup_*`, `sync_*`, `receipt_*`, `model_*`) текст серверный —
   «Неизвестное действие: <action>», статус 404 по контракту.
6. **`web/src/lib/finance/auth-store.ts` не переводился на команды `auth_*`** (файл вне задачи,
   транспорт входа — зона R5-2): вход/регистрация/выход в интерфейсе пока идут HTTP-запросами
   (`fetch /api/auth/*`). В окне Tauri до задачи R5-2 вход через этот экран работать не будет —
   команды IPC на стороне Rust готовы и покрыты тестами.
7. **CSP в `tauri.conf.json` — `null`** (заготовка каркаса); политику содержания стоит задать
   отдельным решением до релиза.

## Open questions

1. **MSRV workspace**: tauri 2.12 требует Rust 1.90 — поднять `rust-version` в корневом
   `Cargo.toml` до 1.90 (тогда наследование можно вернуть десктопу) или оставить 1.88 и
   отдельную 1.90 у десктопа, как сейчас? Машина владельца (rustc 1.100) подходит и так и так.
2. **Включать ли в десктопе локальные действия копий** (`listBackups`, `createBackupNow`,
   `restoreBackup`): `BackupStore` в состоянии есть и они бы работали локально — контракт
   требует пока отвечать 404. Решение о включении удобно принять при R5-5 (сборки).
3. **Идентификатор приложения** в `tauri.conf.json` — `app.finflow.desktop`; название продукта
   `FinFlow`, заголовок и размеры окна взяты из `legacy/electron/main.ts`. Владельцу стоит
   подтвердить идентификатор и заголовок окна до выпуска установщиков.
4. **Каталог `%APPDATA%\FinFlow`** соответствует `docs/01-architecture.md`, но совпадение
   каталога с прежним Electron-приложением (если оно тоже писало туда) не проверялось — при
   первом запуске координатору стоит убедиться, что база создаётся новая.
5. Диалог при отказе проверки целостности показывается плагином tauri-plugin-dialog
   (`blocking_show` из setup); на Windows проверено частично (сборка и импорты), на Linux —
   нет (машина одна). Если на Linux диалог не появится, сообщение всё равно попадает в stderr.

## Что устарело в `docs/` (агентом не правилось)

- `docs/13-build.md`, раздел 1 и примечание после таблицы: «Компоновщик MSVC… установить в R0»,
  «Для Taurи toolchain MSVC выбирается командой `rustup default …`» — устарело: по решению
  владельца от 03.12.2026 (R0-1 закрыт) сборка идёт на GNU-инструментарии; стоит дополнить
  раздел предупреждением о `default-manifest.o` (Deviations п. 3) и о новой зависимости
  `@tauri-apps/api` в `web/`.
- `docs/13-build.md`, раздел 3: появились проверки и сборка десктопа (`cargo build -p
  finflow-desktop`, тесты в `tests/ipc.rs`), имена временных каталогов тестов.
- `docs/01-architecture.md`, раздел 10: «Для десктопа и Android шаг остаётся целевым решением
  (появится с R5)» — проверка целостности при запуске десктопа реализована (`startup_check`),
  Android остаётся целевым.
- `docs/04-api-contract.md`, раздел 5 (IPC): можно отметить, что команды `api_post`, `api_get`,
  `auth_*` реализованы в десктопе, группы `backup_*`, `sync_*`, `receipt_*`, `model_*` и
  `GET /api/currency` отвечают `{ status: 404 }` до своих этапов.

## Status

на проверке — каркас готов и проверен сборкой и тестами; запуск окна, осмотр экрана и проверка
каталогов данных — за координатором.
