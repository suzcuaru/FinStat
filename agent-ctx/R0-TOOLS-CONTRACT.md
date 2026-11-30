# R0 — контракт: инструменты и каркас

Версия 1 · 30.11.2026 · Координатор: основная сессия · Статус: в работе

Правила — `docs/CONTRACTS.md`. Основание — `docs/01-architecture.md`, `docs/13-build.md`.

## 1. Цель

На машине владельца собраны и проверены каркас workspace и три разведки, от которых зависят R5, R8 и R9:
сервер отвечает, окно Tauri открывается, сборка под Android проходит, OCR и LLM измерены.

## 2. Задачи и владение файлами

| Задача | Исполнитель | Файлы | Результат |
|---|---|---|---|
| R0-1 | координатор + владелец | — | VS Build Tools установлен, toolchain MSVC выбран |
| R0-2 | координатор | `Cargo.toml`, `Cargo.lock`, `rust-toolchain.toml`, `crates/**`, `scripts/test.*`, `scripts/build.*` | Workspace собирается, проверки и сборка идут скриптами |
| R0-3 | координатор | `crates/finflow-server/**`, `deploy/**` | `GET /api/health` отвечает; окно Tauri; образ Docker |
| R0-4 | координатор | `docs/09-local-ai.md`, `docs/THIRD-PARTY.md` | Замер OCR на русских чеках, выбор движка |
| R0-5 | координатор | `docs/09-local-ai.md` | Выбор LLM и bindings, замер скорости |
| R0-6 | координатор | `src-tauri/**` | Сборка под Android проходит |

Пока R0-1 не выполнен, задачи R0-3 (окно Tauri) и R0-6 blocked.

## 3. Решения

- Пакеты: `finflow-core`, `finflow-app`, `finflow-ai`, `finflow-server`. `src-tauri` подключается к workspace на R5.
- Деньги: newtype `Kopecks(i64)`; перевод рублей в копейки — `Kopecks::from_major`, одно правило округления.
- Ошибка сценария: `AppError { status, message }` в `finflow-app`.
- Сервер: axum, `GET /api/health` → `{ ok, version }`; `POST /api/data` с `action: healthCheck` → `{ ok: true }`.
- sqlx и SQLite подключаются на R1 (нужен компилятор C).

## 4. Готово, когда

- `scripts\test.bat` проходит: `cargo fmt --check`, `cargo clippy -D warnings`, `cargo test`.
- `scripts\build.bat` собирает release; сервер отвечает на `/api/health`.
- Образ Docker собирается и контейнер отвечает на `/api/health`.
- По разведкам R0-4, R0-5, R0-6 в документах записаны результаты или причина, по которой не удалось.

## 5. Изменения контракта

| Версия | Дата | Что изменено |
|---|---|---|
| 1 | 30.11.2026 | Первая редакция |
