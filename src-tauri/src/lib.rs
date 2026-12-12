//! Каркас десктопа FinStat: каталог данных, запуск, сессия в памяти и команды IPC.
//! Контракт — `agent-ctx/R5-DESKTOP-CONTRACT.md`, раздел 3в: IPC — зеркало HTTP
//! (`docs/04-api-contract.md`, раздел 5), те же тела и ответы, ошибка — `{ status, message }`.

use std::path::{Path, PathBuf};

use serde::Serialize;
use serde_json::{json, Value};
use tauri::{AppHandle, Manager, State, WebviewUrl, WebviewWindowBuilder};

use finstat_app::auth::UserRow;
use finstat_app::dispatch::AppState;
use finstat_app::{auth, ctx::Ctx, AppError};

/// Заголовок окна (виден в панели задач и Alt-Tab; в самом окне своя панель
/// заголовка — компонент `WindowTitleBar` интерфейса). Размеры — R5-3:
/// базовый 1120×720, минимальный 820×560 (пожелание владельца 12.12.2026).
const WINDOW_TITLE: &str = "FinStat — Финансовый дашборд";
const WINDOW_SIZE: (f64, f64) = (1120.0, 720.0);
const WINDOW_MIN_SIZE: (f64, f64) = (820.0, 560.0);

/// Сессия в памяти процесса: одна вошедшая учётная запись или ни одной.
/// Без cookie и токенов на клиенте: при запуске сессии нет, пользователь входит заново.
/// Запись сессии в базе нужна лишь выходу (удалить её) и работает как у сервера.
#[derive(Default)]
struct Session {
    user: Option<UserRow>,
    token: Option<String>,
}

/// Состояние десктопа: общие сценарии (`AppState` — пул базы, копии, лимиты попыток),
/// путь базы и вошедший пользователь в памяти. `AppState` под мьютексом: импорт
/// прежней базы заменяет её файл и подменяет пул на открытый заново.
pub struct Desktop {
    app: std::sync::Mutex<AppState>,
    db_path: PathBuf,
    session: std::sync::Mutex<Session>,
}

impl Desktop {
    pub fn new(app: AppState, db_path: PathBuf) -> Self {
        Self {
            app: std::sync::Mutex::new(app),
            db_path,
            session: std::sync::Mutex::new(Session::default()),
        }
    }

    /// Клон состояния на время одного запроса: `MutexGuard` нельзя держать через `await`,
    /// а `AppState` клонируется дёшево (пул и копии — счётчики `Arc`).
    fn app(&self) -> AppState {
        self.app.lock().unwrap_or_else(|e| e.into_inner()).clone()
    }

    /// Путь базы приложения: нужен импорту прежней базы (`import_legacy_database`)
    /// и тестам — они кладут базу прежнего приложения рядом.
    pub fn db_path(&self) -> &Path {
        &self.db_path
    }

    /// Подменяет состояние после импорта: новый пул заменённой базы.
    fn replace_app(&self, app: AppState) {
        let mut guard = self.app.lock().unwrap_or_else(|e| e.into_inner());
        *guard = app;
    }

    /// Закрывает сессию: после импорта пользователь входит под учётной записью
    /// прежней базы. На практике сессии ещё нет (импорт — до первой записи),
    /// это защита на будущее.
    fn clear_session(&self) {
        let mut session = self.lock_session();
        session.user = None;
        session.token = None;
    }

    fn lock_session(&self) -> std::sync::MutexGuard<'_, Session> {
        self.session.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn current_user(&self) -> Option<UserRow> {
        self.lock_session().user.clone()
    }

    /// Открывает сессию после входа или регистрации: пользователь в памяти,
    /// токен сессии в базе — на выходе.
    async fn start_session(&self, outcome: &auth::AuthOutcome) -> Result<UserRow, AppError> {
        let id = outcome
            .user
            .get("id")
            .and_then(Value::as_str)
            .ok_or_else(|| AppError::internal("Пользователь не найден"))?
            .to_owned();
        let user = auth::find_user(&self.app().ctx.pool, &id)
            .await?
            .ok_or_else(|| AppError::internal("Пользователь не найден"))?;
        let mut session = self.lock_session();
        session.user = Some(user.clone());
        session.token = Some(outcome.token.clone());
        Ok(user)
    }
}

/// Ошибка IPC: тот же объект `{ status, message }`, что у `AppError` на HTTP
/// (`{ "error": текст }` с тем же статусом). Клиент строит из него `ApiError`.
#[derive(Debug, Clone, Serialize)]
pub struct IpcError {
    pub status: u16,
    pub message: String,
}

impl From<AppError> for IpcError {
    fn from(error: AppError) -> Self {
        Self {
            status: error.status,
            message: error.message,
        }
    }
}

/// Ключ клиента для лимитов попыток: без прокси весь процесс — один «адрес».
fn client_key() -> String {
    auth::client_key(false, None, None)
}

/// Тело запроса: объект JSON с теми же полями, что у сервера; `payload` интерфейса — его поля.
fn body_object(action: &str, payload: Option<Value>) -> Result<Value, AppError> {
    let mut body = match payload {
        Some(value) if value.is_object() => value,
        Some(_) => return Err(AppError::bad_request("Ожидается объект JSON")),
        None => json!({}),
    };
    body["action"] = json!(action);
    Ok(body)
}

pub mod ipc {
    //! Логика команд IPC — зеркало обработчиков HTTP в `finstat-server`, общие сценарии.

    use std::path::PathBuf;

    use super::{body_object, client_key, Ctx, Desktop};
    use finstat_app::backups::actions::is_backup_action;
    use finstat_app::backups::MAINTENANCE_MESSAGE;
    use finstat_app::dispatch::{dispatch, AppState};
    use finstat_app::{auth, AppError};
    use serde_json::{json, Value};

    /// Режим обслуживания не возникает в десктопе (восстановление копий не реализовано),
    /// но проверка та же, что у HTTP, — на случай будущих общих механизмов.
    fn maintenance(app: &AppState) -> Result<(), AppError> {
        if app.backups.is_maintenance() {
            return Err(AppError::new(503, MAINTENANCE_MESSAGE));
        }
        Ok(())
    }

    /// `POST /api/data { action, … }` — единый маршрутизатор действий.
    pub async fn api_post(
        desktop: &Desktop,
        action: String,
        payload: Option<Value>,
    ) -> Result<Value, AppError> {
        let app = desktop.app();
        // Режим обслуживания: всё, кроме getAuth и восстановления, получает 503 — как на HTTP
        if action != "getAuth" && action != "restoreBackup" {
            maintenance(&app)?;
        }
        // Пока не реализовано в десктопе: копии (вся группа), синхронизация, чеки и модели.
        // Текст — тот же, что сервер отвечает неизвестному действию, статус 404 по контракту.
        if is_backup_action(&action)
            || action.starts_with("sync_")
            || action.starts_with("receipt_")
            || action.starts_with("model_")
        {
            return Err(AppError::new(
                404,
                format!("Неизвестное действие: {action}"),
            ));
        }
        let body = body_object(&action, payload)?;
        let session = desktop.current_user();
        dispatch(&app, session, &action, body).await
    }

    /// `GET /api/data` — все данные вошедшего пользователя; прочие маршруты не реализованы.
    pub async fn api_get(desktop: &Desktop, path: &str) -> Result<Value, AppError> {
        let app = desktop.app();
        maintenance(&app)?;
        match path {
            "/api/data" => {
                let user = desktop.current_user().ok_or_else(AppError::unauthorized)?;
                finstat_app::store::full_data(&app.ctx.pool, &user).await
            }
            other => Err(AppError::new(404, format!("Неизвестный маршрут: {other}"))),
        }
    }

    /// `POST /api/auth/login { name, password }` — 10 неудачных попыток подряд → 429.
    pub async fn auth_login(desktop: &Desktop, body: Option<Value>) -> Result<Value, AppError> {
        let app = desktop.app();
        maintenance(&app)?;
        let key = client_key();
        if app
            .login_limiter
            .is_blocked(&key, finstat_app::ctx::now_ms())
        {
            return Err(AppError::new(
                429,
                "Слишком много попыток. Попробуйте позже",
            ));
        }
        let fields = body.as_ref().and_then(|v| {
            let name = v.get("name").and_then(Value::as_str);
            let password = v.get("password").and_then(Value::as_str);
            match (name, password) {
                (Some(name), Some(password)) => Some((name.to_owned(), password.to_owned())),
                _ => None,
            }
        });
        let (name, password) = match fields {
            Some(fields) => fields,
            // Как на HTTP: неполное тело считается попыткой входа
            None => {
                app.login_limiter.record(&key, finstat_app::ctx::now_ms());
                return Err(AppError::bad_request("Укажите имя и пароль"));
            }
        };
        let result = auth::login(&app.ctx, Some(&name), Some(&password)).await;
        match result {
            Ok(outcome) => {
                app.login_limiter.reset(&key);
                desktop.start_session(&outcome).await?;
                Ok(json!({ "user": outcome.user }))
            }
            Err(error) => {
                app.login_limiter.record(&key, finstat_app::ctx::now_ms());
                Err(error)
            }
        }
    }

    /// `POST /api/auth/register { name, password }` — 20 запросов за час → 429;
    /// первая учётная запись — администратор устройства.
    pub async fn auth_register(desktop: &Desktop, body: Option<Value>) -> Result<Value, AppError> {
        let app = desktop.app();
        maintenance(&app)?;
        let key = client_key();
        if app
            .register_limiter
            .is_blocked(&key, finstat_app::ctx::now_ms())
        {
            return Err(AppError::new(
                429,
                "Слишком много попыток. Попробуйте позже",
            ));
        }
        // Лимитируются все запросы регистрации, не только неудачные — как на HTTP
        app.register_limiter
            .record(&key, finstat_app::ctx::now_ms());
        let value = match body {
            Some(value) if value.is_object() => value,
            _ => return Err(AppError::bad_request("Некорректный JSON")),
        };
        let name = value.get("name").and_then(Value::as_str);
        let password = value.get("password").and_then(Value::as_str);
        let outcome = auth::register(&app.ctx, name, password).await?;
        desktop.start_session(&outcome).await?;
        Ok(json!({ "user": outcome.user }))
    }

    /// `POST /api/auth/logout` — сессия забывается; запись сессии в базе удаляется.
    pub async fn auth_logout(desktop: &Desktop) -> Result<Value, AppError> {
        let app = desktop.app();
        maintenance(&app)?;
        // Токен забирается до ожидания: MutexGuard нельзя держать через await
        let token = {
            let mut session = desktop.lock_session();
            session.user = None;
            session.token.take()
        };
        if let Some(token) = token {
            let _ = auth::delete_session(&app.ctx.pool, &token).await;
        }
        Ok(json!({ "success": true }))
    }

    /// `GET /api/auth/me` — данные вошедшего или 401.
    pub async fn auth_me(desktop: &Desktop) -> Result<Value, AppError> {
        let app = desktop.app();
        maintenance(&app)?;
        match desktop.current_user() {
            Some(user) => Ok(json!({ "user": user.session_user() })),
            None => Err(AppError::unauthorized()),
        }
    }

    /// Импорт базы прежней версии вместо пустой базы десктопа
    /// (`finstat_app::legacy_import`, контракт раздел 3е): файл прежней базы
    /// проверяется и мигрирует в сторонке, и только после успеха заменяет
    /// `finstat.db`. Импорт возможен только до первой учётной записи.
    ///
    /// После успеха пул старой базы закрыт ядром: база открывается заново
    /// и подменяет состояние приложения. Сессии нет — вход под учётной записью
    /// прежней базы (прежние хеши паролей принимаются). Ответ —
    /// `{ users, accounts, transactions }`. При любой ошибке состояние
    /// приложения не меняется.
    pub async fn import_legacy_database(
        desktop: &Desktop,
        source: PathBuf,
    ) -> Result<Value, AppError> {
        let app = desktop.app();
        maintenance(&app)?;
        let app_db = desktop.db_path().to_owned();
        let pool = app.ctx.pool.clone();
        // Импорт идёт на блокирующем потоке под block_on: проверка Send у
        // async-команды Tauri не проходит на фьючерсе ядра импорта (известная
        // ложная негативка вывода «not general enough» для sqlx-фьючерсов с
        // ссылками), а block_on её не требует. Журнал и проверка целостности
        // уже сделаны ядром на подготовленной копии — заново открытой базе
        // больше ничего не нужно.
        let (answer, pool) = tauri::async_runtime::spawn_blocking(move || {
            tauri::async_runtime::block_on(async move {
                let outcome =
                    finstat_app::legacy_import::import_legacy_database(&app_db, &pool, &source)
                        .await?;
                // Файл базы заменён, пул старой базы закрыт ядром: открываем её заново
                let (pool, _) = finstat_core::open_and_migrate(&app_db).await.map_err(|e| {
                    AppError::internal(format!(
                        "База прежней версии импортирована, но приложение не смогло \
                                 её открыть. Перезапустите FinStat: {e}"
                    ))
                })?;
                eprintln!(
                    "Импорт базы прежней версии: пользователей {}, счетов {}, операций {}",
                    outcome.users, outcome.accounts, outcome.transactions
                );
                let answer = json!({
                    "users": outcome.users,
                    "accounts": outcome.accounts,
                    "transactions": outcome.transactions,
                });
                Ok((answer, pool))
            })
        })
        .await
        .map_err(|e| AppError::internal(e.to_string()))??;
        desktop.replace_app(AppState::new(Ctx::new(pool), false, app.backups));
        desktop.clear_session();
        Ok(answer)
    }
}

// ─── Команды Tauri: тонкие обёртки над `ipc` ────────────────────────────────

#[tauri::command]
async fn api_post(
    state: tauri::State<'_, Desktop>,
    action: String,
    payload: Option<Value>,
) -> Result<Value, IpcError> {
    ipc::api_post(&state, action, payload)
        .await
        .map_err(Into::into)
}

#[tauri::command]
async fn api_get(state: tauri::State<'_, Desktop>, path: String) -> Result<Value, IpcError> {
    ipc::api_get(&state, &path).await.map_err(Into::into)
}

#[tauri::command]
async fn auth_login(
    state: tauri::State<'_, Desktop>,
    body: Option<Value>,
) -> Result<Value, IpcError> {
    ipc::auth_login(&state, body).await.map_err(Into::into)
}

#[tauri::command]
async fn auth_register(
    state: tauri::State<'_, Desktop>,
    body: Option<Value>,
) -> Result<Value, IpcError> {
    ipc::auth_register(&state, body).await.map_err(Into::into)
}

#[tauri::command]
async fn auth_logout(state: tauri::State<'_, Desktop>) -> Result<Value, IpcError> {
    ipc::auth_logout(&state).await.map_err(Into::into)
}

#[tauri::command]
async fn auth_me(state: tauri::State<'_, Desktop>) -> Result<Value, IpcError> {
    ipc::auth_me(&state).await.map_err(Into::into)
}

/// Диалог выбора файла прежней базы (tauri-plugin-dialog, подключён в R5-1a).
/// Отмена выбора — `None`; ответ диалога приходит в колбэке из отдельного потока.
async fn pick_legacy_source(app: &AppHandle) -> Result<Option<PathBuf>, AppError> {
    use tauri_plugin_dialog::DialogExt as _;
    let (sender, receiver) =
        tokio::sync::oneshot::channel::<Option<tauri_plugin_dialog::FilePath>>();
    app.dialog()
        .file()
        .add_filter("База данных FinStat", &["db"])
        .pick_file(move |file| {
            let _ = sender.send(file);
        });
    let picked = receiver
        .await
        .map_err(|_| AppError::internal("Не удалось получить выбор файла"))?;
    match picked {
        Some(file) => file
            .into_path()
            .map(Some)
            .map_err(|e| AppError::bad_request(format!("Не удалось прочитать путь файла: {e}"))),
        None => Ok(None),
    }
}

/// Импорт базы прежней версии: путь приходит от интерфейса или выбирается
/// нативным диалогом. Отмена диалога — не ошибка: команда отвечает `null`,
/// интерфейс просто оставляет пользователя на первом экране.
#[tauri::command]
async fn import_legacy_database(
    state: State<'_, Desktop>,
    app: AppHandle,
    path: Option<String>,
) -> Result<Option<Value>, IpcError> {
    let source = match path {
        Some(path) if !path.trim().is_empty() => Some(PathBuf::from(path)),
        _ => pick_legacy_source(&app).await?,
    };
    match source {
        Some(source) => ipc::import_legacy_database(&state, source)
            .await
            .map(Some)
            .map_err(Into::into),
        None => Ok(None),
    }
}

/// Проверка обновлений (R5-6): есть ли новая версия на GitHub. Ответ — `null`,
/// если обновление не найдено или версия не числовая.
#[tauri::command]
async fn update_check() -> Result<Option<finstat_app::update::UpdateInfo>, String> {
    finstat_app::update::check_update(env!("CARGO_PKG_VERSION")).await
}

// ─── Запуск ─────────────────────────────────────────────────────────────────

/// Каталог данных по платформе (`docs/01-architecture.md`, раздел 6):
/// Windows — `%APPDATA%\FinStat`, Linux — `~/.local/share/finstat`.
///
/// Отладочные сборки (без компоненты `custom-protocol`) могут переназначить
/// каталог переменной окружения `FINSTAT_DESKTOP_DATA_DIR` — чтобы проверки
/// запуска шли на временной базе, а не в настоящем каталоге данных.
/// В сборке с интерфейсом (custom-protocol) переменная игнорируется.
fn data_root(handle: &tauri::AppHandle) -> Result<PathBuf, String> {
    #[cfg(not(feature = "custom-protocol"))]
    if let Some(dir) = finstat_app::compat::env_var("FINSTAT_DESKTOP_DATA_DIR") {
        if !dir.trim().is_empty() {
            return Ok(PathBuf::from(dir));
        }
    }
    let base = handle.path().data_dir().map_err(|e| e.to_string())?;
    // Совместимость R5-5: старый каталог данных переносится на место нового до открытия базы.
    Ok(finstat_app::compat::migrate_data_dir(
        &base,
        cfg!(target_os = "windows"),
    ))
}

/// База: Windows хранит её в подкаталоге `data`, Linux — прямо в каталоге приложения.
fn database_path(root: &std::path::Path) -> PathBuf {
    if cfg!(target_os = "windows") {
        root.join("data").join("finstat.db")
    } else {
        root.join("finstat.db")
    }
}

/// Сообщение о невозможности запуска: диалог поверх пустого экрана, процесс завершается.
/// Окно интерфейса при этом не открывается.
fn fail(app: &tauri::App, message: String) -> Result<(), Box<dyn std::error::Error>> {
    use tauri_plugin_dialog::{DialogExt, MessageDialogKind};
    eprintln!("Ошибка: {message}");
    app.dialog()
        .message(format!("FinStat не запущен.\n\n{message}"))
        .title("FinStat")
        .kind(MessageDialogKind::Error)
        .blocking_show();
    std::process::exit(1);
}

/// Запуск приложения: проверки базы до окна, затем главное окно и IPC.
pub fn run() -> Result<(), Box<dyn std::error::Error>> {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            api_post,
            api_get,
            auth_login,
            auth_register,
            auth_logout,
            auth_me,
            import_legacy_database,
            update_check
        ])
        .setup(|app| setup(app))
        .run(tauri::generate_context!())?;
    Ok(())
}

/// Каталог данных → миграции → журнал всем пользователям → проверка целостности → окно
/// (`docs/01-architecture.md`, раздел 10). До окна дело доходит только у здоровой базы.
fn setup(app: &mut tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    let root = match data_root(app.handle()) {
        Ok(root) => root,
        Err(message) => return fail(app, message),
    };
    let db_path = database_path(&root);
    let startup = tauri::async_runtime::block_on(async {
        if let Some(parent) = db_path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let (pool, report) = finstat_core::open_and_migrate(&db_path).await?;
        let prepared = finstat_app::store::prepare_ledgers(&pool).await?;
        finstat_app::startup::startup_check(&pool).await?;
        Ok::<_, Box<dyn std::error::Error>>((pool, report, prepared))
    });
    let (pool, report, prepared) = match startup {
        Ok(parts) => parts,
        Err(error) => return fail(app, error.to_string()),
    };
    eprintln!(
        "База: {} (применено миграций: {}, распознано Prisma: {}{})",
        db_path.display(),
        report.applied.len(),
        report.adopted.len(),
        if report.legacy_adopted {
            "; принята база старого формата без журнала миграций"
        } else {
            ""
        }
    );
    if prepared > 0 {
        eprintln!("Журнал построен для пользователей: {prepared}");
    }
    // Копии: `<каталог данных>/backups/app` — та же структура, что у сервера
    let backups = finstat_app::backups::BackupStore::new(root, env!("CARGO_PKG_VERSION"));
    app.manage(Desktop::new(
        AppState::new(Ctx::new(pool), false, backups),
        db_path,
    ));
    // Совместимость R5-5: профиль окна WebView2 переносится до создания окна.
    finstat_app::compat::migrate_webview_profile();
    WebviewWindowBuilder::new(app, "main", WebviewUrl::default())
        .title(WINDOW_TITLE)
        .inner_size(WINDOW_SIZE.0, WINDOW_SIZE.1)
        .min_inner_size(WINDOW_MIN_SIZE.0, WINDOW_MIN_SIZE.1)
        // Окно без системной рамки: заголовок и кнопки рисует интерфейс
        // (`WindowTitleBar`), права — в `src-tauri/capabilities/`.
        .decorations(false)
        .build()?;
    // Обновления (R5-6): фоновая проверка после открытия окна; при новой версии
    // установщик скачивается и запускается с /UPDATE /P /R без подтверждения.
    tauri::async_runtime::spawn(check_and_install_update());
    Ok(())
}

/// Фоновая проверка обновлений: скачать установщик и запустить его (без вопросов).
/// Ошибки — строки в журнал (stderr); приложение работает на прежней версии.
async fn check_and_install_update() {
    match finstat_app::update::check_update(env!("CARGO_PKG_VERSION")).await {
        Ok(Some(info)) => {
            eprintln!("Доступно обновление: {}", info.version);
            let dest =
                std::env::temp_dir().join(format!("finstat-update-{}.exe", std::process::id()));
            if let Err(error) = finstat_app::update::download_asset(&info.asset_url, &dest).await {
                eprintln!("Журнал: обновление не скачано: {error}");
                return;
            }
            let mut command = std::process::Command::new(&dest);
            command.args(["/UPDATE", "/P", "/R"]);
            if command.spawn().is_err() {
                eprintln!("Журнал: установщик обновления не запущен");
            }
        }
        Ok(None) => {}
        Err(error) => eprintln!("Журнал: проверка обновлений не удалась: {error}"),
    }
}
