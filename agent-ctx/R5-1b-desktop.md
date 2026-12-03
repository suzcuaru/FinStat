# R5-1b — отчёт: вход в окне, манифест GNU, сборка десктопа

Дата: 03.12.2026 · Исполнитель: finflow-rust (субагент) · Контракт: `agent-ctx/R5-DESKTOP-CONTRACT.md` (версия 4, раздел 3г)

## Summary

Вход в окне работает через общий транспорт: `auth-store.ts` и вызовы `/api/currency` переведены
с прямых `fetch` на новые помощники `apiAuthPost` / `apiAuthLogout` / `apiGetPath` из `api.ts`
(в окне Tauri — IPC `auth_login` / `auth_register` / `auth_logout` / `api_get`, в браузере — HTTP
без изменений). Падение exe из-за двойного манифеста windows-gnu решено внутри проекта: пустой
объект `src-tauri/mingw-manifest/default-manifest.o` затеняет системный через `-B` (каталог из
`-B` gcc ищет раньше стандартных путей), в exe попадает только манифест Tauri; файл
инструментария `default-manifest.o` возвращён на место, набор mingw в исходном состоянии.
Добавлена отладочная переменная `FINFLOW_DESKTOP_DATA_DIR` (действует только без компоненты
`custom-protocol`); exe проверен запуском на временной базе (жив > 18 с, окно есть, настоящий
каталог данных не изменился). `scripts\build.bat` и `scripts/build.sh` после сборки интерфейса
собирают десктоп с `--features custom-protocol`; полный прогон `scripts\build.bat` — зелёный.

## Files Modified

Созданы:
- `src-tauri/mingw-manifest/empty.c` — заготовка пустого объекта (как пересобрать — в комментарии);
- `src-tauri/mingw-manifest/default-manifest.o` — пустой COFF-объект x86-64 (466 байт),
  собран имеющимся mingw gcc, без ресурсов; затеняет системный `default-manifest.o`;
- `web/tests/auth-transport.test.ts` — 4 теста транспорта входа в окне Tauri (мок IPC);
- `agent-ctx/R5-1b-desktop.md` — этот отчёт.

Изменены:
- `src-tauri/build.rs` — на windows-gnu добавляются `cargo:rustc-link-arg-bins=-B<каталог>` и
  `cargo:rustc-link-arg-tests=-B<каталог>` (каталог `mingw-manifest`, только если объект существует);
- `src-tauri/src/lib.rs` — `data_root` читает `FINFLOW_DESKTOP_DATA_DIR` под
  `#[cfg(not(feature = "custom-protocol"))]`, переназначая каталог данных целиком (база и
  `backups/app` уходят во временный каталог);
- `scripts/build.bat`, `scripts/build.sh` — после сборки интерфейса
  `cargo build --release -p finflow-desktop --features custom-protocol` (внутри блока `web`,
  чтобы `web/dist` существовал до встраивания);
- `web/src/lib/finance/api.ts` — помощники `apiAuthPost`, `apiAuthLogout`, `apiGetPath`; разбор
  ошибки IPC вынесен в `ipcErrorParts` (общий для `throwIpcError` и новых помощников);
- `web/src/lib/finance/auth-store.ts` — `requestAuthUser` и `logout` идут через общий транспорт;
- `web/src/components/finance/currency/currency-rates-tab.tsx`,
  `web/src/components/finance/dashboard/dashboard-tab.tsx` — `fetch('/api/currency…')` заменён
  на `apiGetPath` (обработка ошибок на вкладках не менялась: `setError(true)` и тихий пропуск).

## Key Changes

1. **Транспорт входа.** В окне: вход → `auth_login`, регистрация → `auth_register`, выход →
   `auth_logout`; тела и ответы — те же JSON, ошибка IPC `{ status, message }` превращается в
   `ApiError`. В браузере — HTTP `/api/auth/*` без изменений. Помощники auth не выполняют
   побочных действий 401 (сброс сессии) и 503 (событие обслуживания): 401 на входе — неверные
   учётные данные, как и раньше при прямом `fetch`.
2. **Восстановление сессии в окне** идёт через `getAuth` (тот же `apiPost('getAuth')`, что и в
   браузере): в десктопе `getAuth` читает сессию из памяти процесса, при перезагрузке окна
   пользователь остаётся в системе. Команда IPC `auth_me` готова и покрыта тестом, но интерфейсом
   не вызывается — как и в браузере, интерфейс `/api/auth/me` не вызывает (детали — Deviations п. 2).
3. **Манифест GNU без правки инструментария.** Причина падения: спека `*endfile` у mingw gcc
   добавляет в каждый exe системный `default-manifest.o`
   (`%{!shared:%:if-exists(default-manifest.o%s)}`), у Tauri свой манифест (Common-Controls v6
   для импорта `TaskDialogIndirect`); два манифеста ld не сливает — предупреждение
   `.rsrc merge failure: multiple non-default manifests`, а какой манифест выберет загрузчик —
   дело случая (в R5-1a — `STATUS_ENTRYPOINT_NOT_FOUND`). Варианты из контракта: атрибуты
   `tauri_build::Attributes`/`WindowsAttributes` не помогают (второй манифест остаётся), флаги в
   `src-tauri/.cargo/config.toml` не доходят до сборки (cargo читает конфигурацию по каталогу
   запуска, а сборка идёт из корня репозитория); `-L` на поиск endfile не влияет (проверено
   экспериментом). Работает `-B`: в `build.rs` для bins и tests добавляется каталог
   `src-tauri/mingw-manifest` с пустым объектом, gcc находит его раньше системного, и второй
   манифест в exe не попадает. Действие — только на линковку `finflow-desktop`; остальной
   workspace и другие проекты машины не затронуты.
4. **`FINFLOW_DESKTOP_DATA_DIR`** — для отладочных сборок (без `custom-protocol`) переназначает
   каталог данных (и базу, и каталог копий); с `custom-protocol` игнорируется, сборки на
   пользователе ведут себя как раньше.
5. **Сборка в скриптах.** `scripts\build.bat` и `scripts/build.sh`: бэкап → `scripts\test`
   (fmt, clippy, тесты, проверки web) → `cargo build --release` (сервер) → `bun run build`
   (интерфейс) → release-сборка десктопа с `--features custom-protocol`. Временные каталоги
   тестов десктопа (`finflow-desktop-ipc-test-*`) убираются `scripts\test` (списки есть с R5-1a,
   проверено: каталоги после прогона — только свежие).

## Verification

- `cargo fmt --all`, `cargo clippy --workspace --all-targets -- -D warnings`,
  `cargo test --workspace` — все зелёные (в составе `scripts\test.bat`; повторно — в полном
  прогоне `scripts\build.bat`, exit 0). Тесты Rust: **110** — finflow-ai 1, finflow-app 57,
  finflow-core 28, finflow-desktop 7 (тесты IPC без изменений), finflow-server 17.
- В `web/`: `bun run lint` — 0, `bun run typecheck` — 0, `bun run test` — **44** (40 прежних +
  4 новых: вход → `auth_login`, ошибка 401 из IPC как текст без сброса сессии, регистрация →
  `auth_register`, выход → `auth_logout`), `bun run build` — 0 (в составе `scripts\build.bat`).
- **Манифесты.** С возвращённым системным `default-manifest.o`: сборка debug-bin,
  integration-тестов (`tests/ipc.rs`) и release-бина с `custom-protocol` — без предупреждений
  ld; в каждом exe ровно один манифест, содержимое — `Microsoft.Windows.Common-Controls
  version="6.0.0.0"` (проверено разбором ресурсов `objdump`/`strings`). Hello-world с `-B`-заглушкой
  собран и запущен (exit 0) до переноса решения в проект.
- **Запуск на временной базе (пункт 3).** Debug-exe без `custom-protocol` с
  `FINFLOW_DESKTOP_DATA_DIR=%TEMP%\finflow-desktop-run-…`: процесс жил больше 18 с, окно
  «FinFlow — Финансовый дашборд» присутствует (PowerShell `Get-Process … MainWindowTitle`);
  в stderr — «База: <временный каталог>\data\finflow.db (применено миграций: 5)»; в окне
  загружен интерфейс от dev-сервера Vite (localhost:5173, запущен и остановлен для проверки).
  Каталог `%APPDATA%\FinFlow` сверён побайтно до и после запуска — без изменений. Процесс
  завершён (`Stop-Process`), временный каталог удалён.
- **Полный прогон `scripts\build.bat`** — exit 0: бэкап (`code-20261203-210333.zip`) → fmt →
  clippy → 110 тестов → release сервера → web build → release десктопа (4 м 38 с).

### Манифест: воспроизведение и итог

- Файл `default-manifest.o` возвращён в системный MinGW командой из README
  (`mv default-manifest.o.disabled-r5-1a default-manifest.o`) до всех экспериментов.
- Падение с восстановленным файлом: предупреждение линковщика
  `.rsrc merge failure: multiple non-default manifests` воспроизводится всегда; exe при этом
  собрался и **в этом сеансе запустился** — загрузчик выбрал манифест Tauri (импорт
  `TaskDialogIndirect` разрешился), в exe были оба манифеста. В R5-1a тот же код падал при старте
  с `STATUS_ENTRYPOINT_NOT_FOUND`: при двух манифестах выбор загрузчика недетерминирован, поэтому
  прежнее состояние непригодно независимо от того, повезло ли при конкретной сборке.
- Решение внутри проекта — `-B`-заглушка (см. Key Changes п. 3); доказательство запуска —
  раздел Verification выше.
- **Состояние файла инструментария: `default-manifest.o` на месте** (`…\mingw64\x86_64-w64-mingw32\lib\default-manifest.o`,
  780 байт, дата оригинала 30.07); `README-default-manifest.disabled-r5-1a.txt` удалён —
  каталог инструментов приведён к исходному состоянию, других изменений вне репозитория нет.

## Deviations from contract

1. **Инцидент при воспроизведении падения (до решения).** Первая попытка запуска debug-exe
   выполнялась с перенаправлением `APPDATA` через окружение — не подействовало: Tauri берёт
   каталог данных через Windows API (`SHGetKnownFolderPath`), а не из переменной среды. Процесс
   открыл настоящий каталог `%APPDATA%\FinFlow\data\finflow.db` и был немедленно завершён.
   Последствия проверены по mtime и выводу запуска: база существовала до этого (создана при
   приёмке R5-1a, 20:27; мой запуск — «применено миграций: 0», журнал не строился, WAL
   не изменился, при выходе не было входа в систему), фактически обращение было чтением;
   создан только транзиентный `finflow.db-shm`. Дальнейшие запуски — только через
   `FINFLOW_DESKTOP_DATA_DIR` на временной базе (каталог сверен побайтно).
2. **`auth_me` интерфейсом не вызывается.** Контракт упоминает восстановление сессии через
   `auth_me`; в интерфейсе восстановление делается `getAuth` (так же, как в браузере), который
   возвращает не только пользователя, но и настройки (onboarding, AI) — перевод `loadAuth` на
   `auth_me` изменил бы состояние интерфейса, что запрещено контрактом. Команда `auth_me` на
   стороне IPC реализована (R5-1a) и покрыта тестом; в окне сессия восстанавливается после
   перезагрузки окна через `getAuth` (сессия — в памяти процесса).
3. **Текст ошибки входа/регистрации.** При ответе без поля `error` теперь общий текст
   `Ошибка запроса (N)` (единый `readErrorMessage` из `api.ts`) вместо прежнего
   «Не удалось выполнить вход»; при сетевом сбое — прежнее «Не удалось подключиться к серверу».
   Тексты сервера (`Неверное имя или пароль`, `Слишком много попыток…`) доходят без изменений.
4. **Скачивание файла копии** (`backup-utils.ts`, `fetch(backupDownloadUrl(...))`) осталось
   HTTP: в окне недостижимо — группа `backup_*` в десктопе отвечает 404, и перенос бинарной
   выгрузки в IPC — предмет будущего этапа копий.
5. **Первый прогон `scripts\build.bat` упал** (`os error 32`, `WebView2Loader.dll` занят) —
   из-за параллельного с сборкой запуска exe при проверке пункта 3; после завершения процессов
   перезапущен, пройден полностью. Взаимное исключение «не запускать exe во время сборки» —
   особенность Windows, в скрипты не выносилось.

## Open questions

1. Интерактивная проверка в окне (первая регистрация, вход, выход, истёкшая сессия на экране) —
   за координатором: автоматизированно проверены Rust-тесты IPC (7) и транспорт на уровне
   unit-тестов (4); содержимое окна при запуске агентом не оценивалось.
2. Release-exe с `custom-protocol` не запускался: с компонентой каталог данных фиксированный
   (`%APPDATA%\FinFlow`), а переменная по контракту действует только без неё; кодовая ветка одна
   и та же, проверен debug-путь на временной базе.
3. Linux не проверялся (машина одна): `-B` добавляется только на windows-gnu, на Linux ветка
   `build.rs` не выполняется — влияние исключено по коду, но сборка и окно на Linux не прогонялись.
4. Тесты web выросли с 40 до 44; если числа в `docs/12-testing.md` фиксируются документационным
   агентом по состоянию R5-1a, их стоит обновить (см. ниже).

## Что устарело в `docs/` (агентом не правилось)

- `docs/13-build.md`: шаг с манифестом MinGW «решается в R5-1b» — решён (стоит описать
  `-B`-заглушку `src-tauri/mingw-manifest` и пометку, что переименование файла инструментария
  не требуется); в состав `scripts\build` вошла release-сборка десктопа
  (`--features custom-protocol`); отладочная переменная `FINFLOW_DESKTOP_DATA_DIR` (только без
  `custom-protocol`).
- `docs/12-testing.md`: тестов интерфейса теперь 44 (было 40) — добавлен `web/tests/auth-transport.test.ts`.
- `docs/04-api-contract.md`, раздел 5: вход/регистрация/выход интерфейса идут через общий
  транспорт (в окне — `auth_login` / `auth_register` / `auth_logout`), `/api/currency` в окне
  уходит в `api_get` и получает 404 «Неизвестный маршрут» (вкладка показывает ошибку загрузки).
- `docs/01-architecture.md`: отладочная переменная окружения для запуска десктопа на временной базе.

## Status

на проверке — все пункты раздела 3г выполнены; проверки зелёные; запуск на временной базе
проведён; интерактивный осмотр окна — за координатором.
