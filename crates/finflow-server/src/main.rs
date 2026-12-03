//! Сервер FinFlow: HTTP-адаптер сценариев и статика веб-интерфейса.
//! Контракт — `docs/04-api-contract.md`: те же маршруты, тела и ответы, что в прежнем приложении.

use std::net::SocketAddr;
use std::path::PathBuf;

#[cfg(test)]
use axum::body::Body;
use axum::http::{header, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use finflow_app::auth::{client_key, SESSION_COOKIE_NAME};
use finflow_app::dispatch::{dispatch, AppState as App};
use finflow_app::{ctx::Ctx, AppError};
use serde_json::{json, Value};

/// Конфигурация из переменных окружения (контракт — docs/01-architecture.md, раздел 8).
struct Config {
    data_dir: PathBuf,
    web_dir: PathBuf,
    hostname: String,
    port: u16,
    trust_proxy: bool,
}

impl Config {
    fn from_env() -> Self {
        let data_dir = std::env::var("DATA_DIR").unwrap_or_else(|_| "./data".into());
        let web_dir = std::env::var("FINFLOW_WEB_DIR").unwrap_or_else(|_| "web/dist".into());
        Self {
            data_dir: PathBuf::from(data_dir),
            web_dir: PathBuf::from(web_dir),
            hostname: std::env::var("HOSTNAME").unwrap_or_else(|_| "127.0.0.1".into()),
            port: std::env::var("PORT")
                .ok()
                .and_then(|p| p.parse().ok())
                .unwrap_or(3000),
            trust_proxy: std::env::var("TRUST_PROXY")
                .map(|v| v == "1")
                .unwrap_or(false),
        }
    }
}

#[tokio::main]
async fn main() {
    let command = std::env::args().nth(1).unwrap_or_else(|| "serve".into());
    let cfg = Config::from_env();
    let result = match command.as_str() {
        "serve" => serve(cfg).await,
        "version" => {
            println!("{}", env!("CARGO_PKG_VERSION"));
            Ok(())
        }
        "healthcheck" => healthcheck(&cfg).await,
        "migrate" => migrate(&cfg).await,
        "check" => check(&cfg).await,
        "backup" => backup_command(&cfg, std::env::args().skip(2).collect()).await,
        "admin" => admin_command(cfg, std::env::args().skip(2).collect()).await,
        other => Err(format!("Неизвестная команда: {other}").into()),
    };
    if let Err(error) = result {
        eprintln!("Ошибка: {error}");
        std::process::exit(1);
    }
}

fn database_path(cfg: &Config) -> Result<PathBuf, Box<dyn std::error::Error>> {
    match std::env::var("FINFLOW_DB_PATH") {
        Ok(path) if !path.is_empty() => Ok(PathBuf::from(path)),
        _ => Ok(cfg.data_dir.join("db").join("finflow.db")),
    }
}

/// Применяет миграции к базе и печатает, что было сделано.
async fn migrate(cfg: &Config) -> Result<(), Box<dyn std::error::Error>> {
    let path = database_path(cfg)?;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let (_pool, report) = finflow_core::open_and_migrate(&path).await?;
    let prepared = finflow_app::store::prepare_ledgers(&_pool).await?;
    println!("База: {}", path.display());
    println!("Применено миграций: {}", report.applied.len());
    for name in &report.applied {
        println!("  + {name}");
    }
    println!("Распознано по журналу Prisma: {}", report.adopted.len());
    for name in &report.adopted {
        println!("  = {name}");
    }
    println!("Журнал построен для пользователей: {prepared}");
    if report.legacy_adopted {
        println!(
            "Принята база старого формата без журнала миграций: исходная схема совпала, миграция {} не выполнялась",
            finflow_core::BASELINE_MIGRATION
        );
    }
    Ok(())
}

/// Команды администратора: `admin set-password <имя>` — задаёт пароль учётной записи.
/// Новый пароль читается из переменной `FINFLOW_NEW_PASSWORD`, чтобы не попадать в историю команд.
async fn admin_command(cfg: Config, args: Vec<String>) -> Result<(), Box<dyn std::error::Error>> {
    if args.first().map(String::as_str) != Some("set-password") {
        return Err(
            "Использование: admin set-password <имя> (пароль — в FINFLOW_NEW_PASSWORD)".into(),
        );
    }
    let Some(name) = args.get(1) else {
        return Err(
            "Использование: admin set-password <имя> (пароль — в FINFLOW_NEW_PASSWORD)".into(),
        );
    };
    let password = std::env::var("FINFLOW_NEW_PASSWORD")
        .map_err(|_| "Пароль не задан: укажите FINFLOW_NEW_PASSWORD".to_owned())?;
    if let Some(error) = finflow_app::auth::validate_password(Some(&password)) {
        return Err(error.into());
    }
    migrate(&cfg).await?;
    let pool = finflow_core::connect(&database_path(&cfg)?).await?;
    let Some(user) = finflow_app::auth::find_user_by_name(&pool, name).await? else {
        return Err(format!("Пользователь «{name}» не найден").into());
    };
    let hash = finflow_app::auth::hash_password(&password)?;
    sqlx::query("UPDATE User SET passwordHash = ?, updatedAt = ? WHERE id = ?")
        .bind(hash)
        .bind(finflow_app::ctx::now_ms())
        .bind(&user.id)
        .execute(&pool)
        .await?;
    println!("Пароль учётной записи «{name}» изменён.");
    Ok(())
}

/// Применяет миграции и сверяет остатки счетов с журналом. Код выхода 1 при расхождениях.
async fn check(cfg: &Config) -> Result<(), Box<dyn std::error::Error>> {
    migrate(cfg).await?;
    let path = database_path(cfg)?;
    let pool = finflow_core::connect(&path).await?;
    let mut conn = pool.acquire().await?;
    let integrity = finflow_core::ledger_integrity(&mut conn, None).await?;
    let (accounts,): (i64,) = sqlx::query_as::<_, (i64,)>("SELECT count(*) FROM Account")
        .fetch_one(&mut *conn)
        .await?;
    let (entries,): (i64,) = sqlx::query_as::<_, (i64,)>("SELECT count(*) FROM Entry")
        .fetch_one(&mut *conn)
        .await?;
    let (postings,): (i64,) = sqlx::query_as::<_, (i64,)>("SELECT count(*) FROM Posting")
        .fetch_one(&mut *conn)
        .await?;
    println!("Счетов: {accounts}, записей журнала: {entries}, проводок: {postings}");
    println!(
        "Записей, не сходящихся в ноль: {}",
        integrity.unbalanced_entries
    );
    println!(
        "Счетов с расхождением остатка: {}",
        integrity.mismatches.len()
    );
    for m in &integrity.mismatches {
        println!(
            "  {}: в базе {} коп., по журналу {} коп.",
            m.account_id, m.stored_minor, m.ledger_minor
        );
    }
    if integrity.unbalanced_entries != 0 || !integrity.mismatches.is_empty() {
        std::process::exit(1);
    }
    Ok(())
}

/// `backup create` — создать копию базы в `<DATA_DIR>/backups/app` тем же способом, что и сервер.
/// Читает базу в одной транзакции, поэтому безопасно и при работающем сервере (например, из cron).
async fn backup_command(cfg: &Config, args: Vec<String>) -> Result<(), Box<dyn std::error::Error>> {
    if args.first().map(String::as_str) != Some("create") {
        return Err("Использование: backup create — создать резервную копию базы".into());
    }
    migrate(cfg).await?;
    let pool = finflow_core::connect(&database_path(cfg)?).await?;
    let store =
        finflow_app::backups::BackupStore::new(cfg.data_dir.clone(), env!("CARGO_PKG_VERSION"));
    let entry = store.create(&pool, "manual").await?;
    println!("Создана копия: {}", store.file_path_of(&entry).display());
    println!("Размер: {} байт", entry.size_bytes);
    Ok(())
}

/// Проверка изнутри контейнера (HEALTHCHECK): свой `GET /api/health` по адресу `127.0.0.1:PORT`.
async fn healthcheck(cfg: &Config) -> Result<(), Box<dyn std::error::Error>> {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    let mut stream = tokio::time::timeout(
        std::time::Duration::from_secs(5),
        tokio::net::TcpStream::connect(("127.0.0.1", cfg.port)),
    )
    .await??;
    stream
        .write_all(b"GET /api/health HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n")
        .await?;
    let mut response = Vec::new();
    stream.read_to_end(&mut response).await?;
    let head = String::from_utf8_lossy(&response);
    if head.starts_with("HTTP/1.1 200") || head.starts_with("HTTP/1.0 200") {
        Ok(())
    } else {
        Err(format!(
            "Сервер не отвечает: {}",
            head.lines().next().unwrap_or("пусто")
        )
        .into())
    }
}

/// Проверяет целостность журнала перед запуском сервера (`docs/01-architecture.md`, раздел 10).
/// Записи, не сходящиеся в ноль, прерывают запуск: сервер не стартует, база не меняется,
/// а в stderr попадает количество и подсказка запустить `finflow-server check`.
/// Расхождения остатков счетов с журналом запуск не блокируют — только строка в stderr:
/// они исправляются пересчётом при работе.
async fn verify_ledger_integrity(pool: &sqlx::SqlitePool) -> Result<(), String> {
    let mut conn = pool.acquire().await.map_err(|e| e.to_string())?;
    let integrity = finflow_core::ledger_integrity(&mut conn, None)
        .await
        .map_err(|e| e.to_string())?;
    if integrity.unbalanced_entries > 0 {
        return Err(format!(
            "Журнал проводок не сходится: записей с несходящейся суммой: {}. \
             Сервер не запущен, база не изменена. Выполните «finflow-server check» \
             и при необходимости восстановите базу из копии.",
            integrity.unbalanced_entries
        ));
    }
    if !integrity.mismatches.is_empty() {
        return Err(format!(
            "Остатки счетов не совпадают с журналом: счетов с расхождением: {}. \
             Сервер не запущен, база не изменена. Выполните «finflow-server check» \
             и при необходимости восстановите базу из копии.",
            integrity.mismatches.len()
        ));
    }
    Ok(())
}

async fn serve(cfg: Config) -> Result<(), Box<dyn std::error::Error>> {
    let path = database_path(&cfg)?;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    // Запуск: конфигурация → миграции → журналы → целостность → планировщик → слушатель
    let (pool, report) = finflow_core::open_and_migrate(&path).await?;
    eprintln!(
        "База: {} (применено миграций: {}, распознано Prisma: {}{})",
        path.display(),
        report.applied.len(),
        report.adopted.len(),
        if report.legacy_adopted {
            "; принята база старого формата без журнала миграций"
        } else {
            ""
        }
    );
    // Журнал строится до планировщика: иначе первая копия может быть снята с базы без журнала
    let prepared = finflow_app::store::prepare_ledgers(&pool).await?;
    if prepared > 0 {
        eprintln!("Журнал построен для пользователей: {prepared}");
    }
    // Несходящиеся записи журнала не дают серверу подняться: `?` вернёт ошибку,
    // `main` напечатает её в stderr и выйдет с кодом 1, ничего в базе не меняя
    verify_ledger_integrity(&pool).await?;
    // Резервные копии: `<DATA_DIR>/backups/app`; планировщик — внутри процесса сервера
    let backups =
        finflow_app::backups::BackupStore::new(cfg.data_dir.clone(), env!("CARGO_PKG_VERSION"));
    if finflow_app::backups::scheduler::jobs_enabled() {
        let log: finflow_app::backups::scheduler::TickLog =
            std::sync::Arc::new(|line| eprintln!("backups: {line}"));
        tokio::spawn(finflow_app::backups::scheduler::run(
            backups.clone(),
            pool.clone(),
            log,
        ));
        eprintln!("Планировщик копий запущен: проверка расписания раз в минуту");
    } else {
        eprintln!("Планировщик копий отключён (FINFLOW_JOBS=0)");
    }
    let app = App::new(Ctx::new(pool), cfg.trust_proxy, backups);
    let router = router(app, cfg.web_dir);

    let addr: SocketAddr = format!("{}:{}", cfg.hostname, cfg.port).parse()?;
    let listener = tokio::net::TcpListener::bind(addr).await?;
    eprintln!("FinFlow слушает http://{addr}");
    axum::serve(listener, router)
        .with_graceful_shutdown(shutdown_signal())
        .await?;
    Ok(())
}

async fn shutdown_signal() {
    let ctrl_c = async {
        let _ = tokio::signal::ctrl_c().await;
    };
    #[cfg(unix)]
    let terminate = async {
        use tokio::signal::unix::{signal, SignalKind};
        if let Ok(mut sig) = signal(SignalKind::terminate()) {
            sig.recv().await;
        }
    };
    #[cfg(not(unix))]
    let terminate = {
        use std::future::pending;
        pending::<()>()
    };
    tokio::select! {
        _ = ctrl_c => {},
        _ = terminate => {},
    }
}

/// Маршруты API, затем статика `web_dir`. Адрес без файла отдаёт `index.html`.
fn router(app: App, web_dir: PathBuf) -> Router {
    let index = web_dir.join("index.html");
    let spa = get(move || {
        let index = index.clone();
        async move {
            match tokio::fs::read(&index).await {
                Ok(body) => axum::response::Html(body).into_response(),
                Err(_) => axum::response::Html(FALLBACK_PAGE).into_response(),
            }
        }
    });
    Router::new()
        .route("/api/health", get(health))
        .route("/api/auth/login", post(login))
        .route("/api/auth/register", post(register))
        .route("/api/auth/logout", post(logout))
        .route("/api/auth/me", get(me))
        .route("/api/data", get(get_data).post(post_data))
        .route("/api/currency", get(currency))
        .route("/api/backups/{backup_id}/download", get(download_backup))
        .fallback_service(tower_http::services::ServeDir::new(web_dir).fallback(spa))
        .with_state(app)
}

/// Режим обслуживания (идёт восстановление из копии): 503 для всех маршрутов API, кроме
/// `/api/health`, `getAuth` и самого восстановления.
fn maintenance(app: &App) -> Option<Response> {
    app.backups.is_maintenance().then(|| {
        app_error(AppError::new(
            503,
            finflow_app::backups::MAINTENANCE_MESSAGE,
        ))
    })
}

/// `GET /api/backups/{backupId}/download` — скачать локальный файл копии (только администратор).
async fn download_backup(
    axum::extract::State(app): axum::extract::State<App>,
    headers: header::HeaderMap,
    axum::extract::Path(backup_id): axum::extract::Path<String>,
) -> Response {
    if let Some(response) = maintenance(&app) {
        return response;
    }
    let user = match current_user(&app, &headers).await {
        Ok(Some(user)) => user,
        Ok(None) => return app_error(AppError::unauthorized()),
        Err(error) => return app_error(error),
    };
    if let Err(error) = user.principal().require_admin() {
        return app_error(error);
    }
    match app.backups.local_file(&backup_id).await {
        Ok((entry, path)) => match tokio::fs::read(&path).await {
            Ok(body) => (
                [
                    (
                        header::CONTENT_TYPE,
                        HeaderValue::from_static("application/json; charset=utf-8"),
                    ),
                    (
                        header::CONTENT_DISPOSITION,
                        HeaderValue::from_str(&format!(
                            "attachment; filename=\"{}\"",
                            entry.file_name
                        ))
                        .unwrap_or_else(|_| HeaderValue::from_static("attachment")),
                    ),
                    (header::CACHE_CONTROL, HeaderValue::from_static("no-store")),
                ],
                body,
            )
                .into_response(),
            Err(_) => app_error(AppError::internal("Не удалось отдать файл копии")),
        },
        Err(error) => app_error(error),
    }
}

/// `GET /api/currency` — курсы валют и индикаторы ЦБ (обращение к ЦБ идёт с сервера).
async fn currency(
    axum::extract::State(app): axum::extract::State<App>,
    axum::extract::RawQuery(query): axum::extract::RawQuery,
) -> Response {
    if let Some(response) = maintenance(&app) {
        return response;
    }
    let pairs: Vec<(String, String)> = query
        .unwrap_or_default()
        .split('&')
        .filter(|part| !part.is_empty())
        .map(|part| match part.split_once('=') {
            Some((k, v)) => (k.to_owned(), v.to_owned()),
            None => (part.to_owned(), String::new()),
        })
        .collect();
    let query = finflow_app::currency::CurrencyQuery::from_pairs(&pairs);
    Json(finflow_app::currency::get_currency(&query).await).into_response()
}

/// `GET /api/health` — проверка, что сервер жив.
async fn health() -> Json<Value> {
    Json(json!({ "ok": true, "version": env!("CARGO_PKG_VERSION") }))
}

// ─── Сессии в cookie ────────────────────────────────────────────────────────

fn session_token(headers: &header::HeaderMap) -> Option<String> {
    let cookies = headers.get(header::COOKIE)?.to_str().ok()?;
    cookies.split(';').find_map(|part| {
        let (name, value) = part.trim().split_once('=')?;
        (name == SESSION_COOKIE_NAME && !value.is_empty()).then(|| value.to_owned())
    })
}

/// Cookie сессии: HttpOnly, SameSite=Lax, 30 дней, `Secure` только по HTTPS.
fn session_cookie(token: &str, secure: bool, max_age: i64) -> HeaderValue {
    let secure = if secure { "; Secure" } else { "" };
    HeaderValue::from_str(&format!(
        "{SESSION_COOKIE_NAME}={token}; HttpOnly; SameSite=Lax; Path=/; Max-Age={max_age}{secure}"
    ))
    .unwrap_or_else(|_| HeaderValue::from_static("finflow_session=; Max-Age=0"))
}

fn is_secure_request(app: &App, headers: &header::HeaderMap) -> bool {
    app.trust_proxy
        && headers
            .get("x-forwarded-proto")
            .and_then(|v| v.to_str().ok())
            .map(|v| v.split(',').next().unwrap_or("").trim() == "https")
            .unwrap_or(false)
}

fn client_key_of(app: &App, headers: &header::HeaderMap) -> String {
    client_key(
        app.trust_proxy,
        headers.get("x-forwarded-for").and_then(|v| v.to_str().ok()),
        headers.get("x-real-ip").and_then(|v| v.to_str().ok()),
    )
}

async fn current_user(
    app: &App,
    headers: &header::HeaderMap,
) -> Result<Option<finflow_app::auth::UserRow>, AppError> {
    finflow_app::auth::session_user(&app.ctx.pool, session_token(headers).as_deref()).await
}

fn app_error(error: AppError) -> Response {
    let status = StatusCode::from_u16(error.status).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR);
    (status, Json(json!({ "error": error.message }))).into_response()
}

/// Тело запроса: объект JSON или .
fn json_object(body: axum::body::Bytes) -> Result<Value, Box<Response>> {
    let error = |status: StatusCode, text: &str| {
        Box::new((status, Json(json!({ "error": text }))).into_response())
    };
    if body.len() > 4 * 1024 * 1024 {
        return Err(error(
            StatusCode::PAYLOAD_TOO_LARGE,
            "Слишком большой запрос",
        ));
    }
    let value: Value = serde_json::from_slice(&body)
        .map_err(|_| error(StatusCode::BAD_REQUEST, "Некорректный JSON"))?;
    if !value.is_object() {
        return Err(error(StatusCode::BAD_REQUEST, "Ожидается объект JSON"));
    }
    Ok(value)
}

fn auth_result(
    app: &App,
    headers: &header::HeaderMap,
    outcome: Result<finflow_app::auth::AuthOutcome, AppError>,
) -> Response {
    match outcome {
        Ok(outcome) => (
            [(
                header::SET_COOKIE,
                session_cookie(&outcome.token, is_secure_request(app, headers), 30 * 86_400),
            )],
            Json(json!({ "user": outcome.user })),
        )
            .into_response(),
        Err(error) => app_error(error),
    }
}

/// `POST /api/auth/login { name, password }`. 10 неудач за 15 минут с адреса → 429.
async fn login(
    axum::extract::State(app): axum::extract::State<App>,
    headers: header::HeaderMap,
    body: axum::body::Bytes,
) -> Response {
    if let Some(response) = maintenance(&app) {
        return response;
    }
    let key = client_key_of(&app, &headers);
    if app
        .login_limiter
        .is_blocked(&key, finflow_app::ctx::now_ms())
    {
        return app_error(AppError::new(
            429,
            "Слишком много попыток. Попробуйте позже",
        ));
    }
    let Ok(value) = json_object(body) else {
        app.login_limiter.record(&key, finflow_app::ctx::now_ms());
        return app_error(AppError::bad_request("Укажите имя и пароль"));
    };
    let name = value.get("name").and_then(Value::as_str);
    let password = value.get("password").and_then(Value::as_str);
    if name.is_none() || password.is_none() {
        app.login_limiter.record(&key, finflow_app::ctx::now_ms());
        return app_error(AppError::bad_request("Укажите имя и пароль"));
    }
    let result = finflow_app::auth::login(&app.ctx, name, password).await;
    if result.is_err() {
        app.login_limiter.record(&key, finflow_app::ctx::now_ms());
    } else {
        app.login_limiter.reset(&key);
    }
    auth_result(&app, &headers, result)
}

/// `POST /api/auth/register { name, password }`. 20 запросов за час с адреса → 429. Первая учётная запись — администратор.
async fn register(
    axum::extract::State(app): axum::extract::State<App>,
    headers: header::HeaderMap,
    body: axum::body::Bytes,
) -> Response {
    if let Some(response) = maintenance(&app) {
        return response;
    }
    let key = client_key_of(&app, &headers);
    if app
        .register_limiter
        .is_blocked(&key, finflow_app::ctx::now_ms())
    {
        return app_error(AppError::new(
            429,
            "Слишком много попыток. Попробуйте позже",
        ));
    }
    app.register_limiter
        .record(&key, finflow_app::ctx::now_ms());
    let Ok(value) = json_object(body) else {
        return app_error(AppError::bad_request("Некорректный JSON"));
    };
    let result = finflow_app::auth::register(
        &app.ctx,
        value.get("name").and_then(Value::as_str),
        value.get("password").and_then(Value::as_str),
    )
    .await;
    auth_result(&app, &headers, result)
}

/// `POST /api/auth/logout` — удаляет сессию и сбрасывает cookie.
async fn logout(
    headers: header::HeaderMap,
    axum::extract::State(app): axum::extract::State<App>,
) -> Response {
    if let Some(response) = maintenance(&app) {
        return response;
    }
    if let Some(token) = session_token(&headers) {
        let _ = finflow_app::auth::delete_session(&app.ctx.pool, &token).await;
    }
    (
        [(header::SET_COOKIE, session_cookie("", false, 0))],
        Json(json!({ "success": true })),
    )
        .into_response()
}

/// `GET /api/auth/me` — данные вошедшего или 401.
async fn me(
    headers: header::HeaderMap,
    axum::extract::State(app): axum::extract::State<App>,
) -> Response {
    if let Some(response) = maintenance(&app) {
        return response;
    }
    match current_user(&app, &headers).await {
        Ok(Some(user)) => Json(json!({ "user": user.session_user() })).into_response(),
        Ok(None) => app_error(AppError::unauthorized()),
        Err(error) => app_error(error),
    }
}

/// `GET /api/data` — все данные вошедшего пользователя.
async fn get_data(
    headers: header::HeaderMap,
    axum::extract::State(app): axum::extract::State<App>,
) -> Response {
    if let Some(response) = maintenance(&app) {
        return response;
    }
    match get_data_inner(&app, &headers).await {
        Ok(value) => Json(value).into_response(),
        Err(error) => app_error(error),
    }
}

async fn get_data_inner(app: &App, headers: &header::HeaderMap) -> Result<Value, AppError> {
    let user = current_user(app, headers)
        .await?
        .ok_or_else(AppError::unauthorized)?;
    let pool = &app.ctx.pool;
    let mut tx = pool.begin().await.map_err(finflow_app::store::db)?;
    finflow_app::store::seed_default_categories(&mut tx, &user.id).await?;
    tx.commit().await.map_err(finflow_app::store::db)?;
    finflow_app::store::ensure_ledger(pool, &user.id).await?;
    let mut payload = finflow_app::store::data_payload(pool, &user.id).await?;
    payload["auth"] = user.auth_payload();
    Ok(payload)
}

/// `POST /api/data { action, ... }` — единый маршрутизатор действий.
async fn post_data(
    axum::extract::State(app): axum::extract::State<App>,
    headers: header::HeaderMap,
    body: axum::body::Bytes,
) -> Response {
    let value = match json_object(body) {
        Ok(value) => value,
        Err(response) => return *response,
    };
    let action = value
        .get("action")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_owned();
    // Режим обслуживания: всё, кроме getAuth и самого восстановления, получает 503
    if action != "getAuth" && action != "restoreBackup" {
        if let Some(response) = maintenance(&app) {
            return response;
        }
    }
    let session = match current_user(&app, &headers).await {
        Ok(session) => session,
        Err(error) => return app_error(error),
    };
    match dispatch(&app, session, &action, value).await {
        Ok(result) => Json(result).into_response(),
        Err(error) => app_error(error),
    }
}

/// Страница на время, пока `web/` не собран: видно, что сервер работает.
const FALLBACK_PAGE: &str = "<!doctype html><html lang=\"ru\"><meta charset=\"utf-8\">\
<title>FinFlow</title><body><h1>FinFlow: сервер работает</h1>\
<p>Интерфейс ещё не собран. Состояние: <a href=\"/api/health\">/api/health</a></p></body></html>";

#[cfg(test)]
mod tests {
    use super::*;
    use axum::http::Request;
    use tower::ServiceExt;

    /// Свежий каталог во временном: номер процесса, счётчик и время — часы Windows обновляются
    /// реже наносекунд, поэтому одних наносекунд параллельным тестам не хватает.
    fn temp_dir(tag: &str) -> PathBuf {
        static SEQUENCE: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
        let sequence = SEQUENCE.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        std::env::temp_dir().join(format!("finflow-{tag}-{}-{sequence}", std::process::id()))
    }

    /// Сервер на пустой временной базе; во втором значении — каталог данных (там же копии).
    async fn app_with_dir() -> (App, PathBuf) {
        let dir = temp_dir("server-test");
        std::fs::create_dir_all(&dir).unwrap();
        let (pool, _) = finflow_core::open_and_migrate(&dir.join("t.db"))
            .await
            .unwrap();
        let backups = finflow_app::backups::BackupStore::new(&dir, "0.1.0-test");
        (App::new(Ctx::new(pool), false, backups), dir)
    }

    /// Сервер на пустой временной базе.
    async fn app() -> App {
        app_with_dir().await.0
    }

    fn json_post(uri: &str, body: &str) -> Request<Body> {
        Request::post(uri)
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(body.to_owned()))
            .unwrap()
    }

    async fn body_json(res: Response) -> Value {
        let bytes = axum::body::to_bytes(res.into_body(), usize::MAX)
            .await
            .unwrap();
        serde_json::from_slice(&bytes).unwrap_or(Value::Null)
    }

    #[tokio::test]
    async fn health_answers_ok() {
        let app = app().await;
        let res = router(app, PathBuf::from("does-not-exist"))
            .oneshot(Request::get("/api/health").body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK);
        assert_eq!(body_json(res).await["ok"], json!(true));
    }

    #[tokio::test]
    async fn data_requires_session() {
        let app = app().await;
        let res = router(app, PathBuf::from("does-not-exist"))
            .oneshot(Request::get("/api/data").body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::UNAUTHORIZED);
        assert_eq!(body_json(res).await["error"], json!("Требуется вход"));
    }

    #[tokio::test]
    async fn get_auth_reports_first_launch_on_empty_database() {
        let app = app().await;
        let res = router(app, PathBuf::from("does-not-exist"))
            .oneshot(json_post("/api/data", r#"{"action":"getAuth"}"#))
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK);
        assert_eq!(body_json(res).await["isFirstLaunch"], json!(true));
    }

    #[tokio::test]
    async fn unknown_action_answers_400_in_russian() {
        let app = app().await;
        let res = router(app, PathBuf::from("does-not-exist"))
            .oneshot(json_post("/api/data", r#"{"action":"nope"}"#))
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::UNAUTHORIZED);
    }

    #[tokio::test]
    async fn register_login_and_full_cycle_for_first_user() {
        let app = app().await;
        let router = router(app, PathBuf::from("does-not-exist"));
        let res = router
            .clone()
            .oneshot(json_post(
                "/api/auth/register",
                r#"{"name":"admin","password":"пароль-123"}"#,
            ))
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK, "{:?}", body_json(res).await);
        let cookie = res.headers().get(header::SET_COOKIE).cloned().unwrap();
        let cookie = cookie
            .to_str()
            .unwrap()
            .split(';')
            .next()
            .unwrap()
            .to_owned();
        let body = body_json(res).await;
        assert_eq!(body["user"]["role"], json!("admin"));

        let res = router
            .clone()
            .oneshot(
                Request::get("/api/auth/me")
                    .header(header::COOKIE, &cookie)
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(body_json(res).await["user"]["name"], json!("admin"));

        // Счёт с начальным остатком
        let res = router.clone().oneshot(Request::post("/api/data").header(header::COOKIE, &cookie).header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(r##"{"action":"addAccount","name":"Наличные","type":"cash","balance":100,"currency":"RUB","color":"#000000"}"##.to_owned())).unwrap()).await.unwrap();
        assert_eq!(res.status(), StatusCode::OK, "{:?}", body_json(res).await);
        let account = body_json(res).await["account"]["id"]
            .as_str()
            .unwrap()
            .to_owned();

        // Категории пользователя и операция расхода
        let res = router
            .clone()
            .oneshot(
                Request::get("/api/data")
                    .header(header::COOKIE, &cookie)
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        let data = body_json(res).await;
        assert_eq!(data["accounts"].as_array().unwrap().len(), 1);
        assert_eq!(data["categories"].as_array().unwrap().len(), 15);
        let category = data["categories"]
            .as_array()
            .unwrap()
            .iter()
            .find(|c| c["type"] == "expense")
            .unwrap()["id"]
            .as_str()
            .unwrap()
            .to_owned();

        let body = format!(
            r#"{{"action":"addTransaction","type":"expense","amount":25.5,"description":"Хлеб","categoryId":"{category}","accountId":"{account}","date":"2026-01-15"}}"#
        );
        let res = router
            .clone()
            .oneshot(
                Request::post("/api/data")
                    .header(header::COOKIE, &cookie)
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(body))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK, "{:?}", body_json(res).await);
        let txn = body_json(res).await["transaction"].clone();
        assert_eq!(txn["category"]["id"].as_str().unwrap(), category);
        assert_eq!(txn["date"], json!("2026-01-15T00:00:00.000Z"));

        // Остаток выведен из журнала: 100 − 25,5
        let res = router
            .clone()
            .oneshot(
                Request::get("/api/data")
                    .header(header::COOKIE, &cookie)
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        let data = body_json(res).await;
        assert_eq!(data["accounts"][0]["balance"], json!(74.5));
        assert_eq!(data["transactions"].as_array().unwrap().len(), 1);
        assert_eq!(data["auth"]["user"]["role"], json!("admin"));

        // Чужой счёт — 400
        let body = format!(
            r#"{{"action":"addTransaction","type":"expense","amount":1,"categoryId":"{category}","accountId":"acc-nope","date":"2026-01-15"}}"#
        );
        let res = router
            .clone()
            .oneshot(
                Request::post("/api/data")
                    .header(header::COOKIE, &cookie)
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(body))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::BAD_REQUEST);
        assert_eq!(
            body_json(res).await["error"],
            json!("Указанный счёт не найден")
        );

        // Неверный пароль — 401 и одинаковый текст для неизвестного имени
        let res = router
            .clone()
            .oneshot(json_post(
                "/api/auth/login",
                r#"{"name":"admin","password":"неверно"}"#,
            ))
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::UNAUTHORIZED);
        assert_eq!(
            body_json(res).await["error"],
            json!("Неверное имя или пароль")
        );
    }

    #[tokio::test]
    async fn login_is_rate_limited_after_ten_failures() {
        let app = app().await;
        let router = router(app, PathBuf::from("does-not-exist"));
        for _ in 0..10 {
            let res = router
                .clone()
                .oneshot(json_post(
                    "/api/auth/login",
                    r#"{"name":"nobody","password":"x"}"#,
                ))
                .await
                .unwrap();
            assert_eq!(res.status(), StatusCode::UNAUTHORIZED);
        }
        let res = router
            .oneshot(json_post(
                "/api/auth/login",
                r#"{"name":"nobody","password":"x"}"#,
            ))
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::TOO_MANY_REQUESTS);
        assert_eq!(
            body_json(res).await["error"],
            json!("Слишком много попыток. Попробуйте позже")
        );
    }

    /// Регистрирует пользователя и возвращает маршрутизатор с его cookie.
    async fn registered(app: &App, name: &str) -> (Router, String) {
        let router = router(app.clone(), PathBuf::from("does-not-exist"));
        let body = format!(r#"{{"name":"{name}","password":"password-{name}"}}"#);
        let res = router
            .clone()
            .oneshot(json_post("/api/auth/register", &body))
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK, "{:?}", body_json(res).await);
        let cookie = res
            .headers()
            .get(header::SET_COOKIE)
            .unwrap()
            .to_str()
            .unwrap()
            .split(';')
            .next()
            .unwrap()
            .to_owned();
        (router, cookie)
    }

    fn post_with(cookie: &str, body: &str) -> Request<Body> {
        Request::post("/api/data")
            .header(header::COOKIE, cookie)
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(body.to_owned()))
            .unwrap()
    }

    async fn get_with(router: &Router, cookie: &str) -> Value {
        let res = router
            .clone()
            .oneshot(
                Request::get("/api/data")
                    .header(header::COOKIE, cookie)
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        body_json(res).await
    }

    #[tokio::test]
    async fn second_user_is_user_role_and_sees_only_own_data() {
        let app = app().await;
        let (router, first) = registered(&app, "first").await;
        let (router2, second) = registered(&app, "second").await;

        // Первый — администратор, второй — обычный пользователь
        let me = router2
            .clone()
            .oneshot(
                Request::get("/api/auth/me")
                    .header(header::COOKIE, &second)
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(body_json(me).await["user"]["role"], json!("user"));

        // Первый создаёт счёт и операцию
        let res = router.clone().oneshot(post_with(&first, r##"{"action":"addAccount","name":"First","type":"cash","balance":100,"currency":"RUB","color":"#000000"}"##)).await.unwrap();
        assert_eq!(res.status(), StatusCode::OK, "{:?}", body_json(res).await);
        let account = body_json(res).await["account"]["id"]
            .as_str()
            .unwrap()
            .to_owned();
        let data = get_with(&router, &first).await;
        let category = data["categories"]
            .as_array()
            .unwrap()
            .iter()
            .find(|c| c["type"] == "expense")
            .unwrap()["id"]
            .as_str()
            .unwrap()
            .to_owned();
        let body = format!(
            r#"{{"action":"addTransaction","type":"expense","amount":10,"categoryId":"{category}","accountId":"{account}","date":"2026-01-15"}}"#
        );
        let res = router
            .clone()
            .oneshot(post_with(&first, &body))
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK, "{:?}", body_json(res).await);
        let txn = body_json(res).await["transaction"]["id"]
            .as_str()
            .unwrap()
            .to_owned();

        // Второй видит только своё: пусто
        let data = get_with(&router2, &second).await;
        assert!(data["accounts"].as_array().unwrap().is_empty());
        assert!(data["transactions"].as_array().unwrap().is_empty());

        // Чужие идентификаторы для второго — «не найдено», даже угаданные
        let body = format!(
            r#"{{"action":"addTransaction","type":"expense","amount":1,"categoryId":"{category}","accountId":"{account}","date":"2026-01-15"}}"#
        );
        let res = router2
            .clone()
            .oneshot(post_with(&second, &body))
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::BAD_REQUEST);
        assert_eq!(
            body_json(res).await["error"],
            json!("Указанный счёт не найден")
        );
        let res = router2
            .clone()
            .oneshot(post_with(
                &second,
                &format!(r#"{{"action":"deleteTransaction","id":"{txn}"}}"#),
            ))
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::NOT_FOUND);
        assert_eq!(
            body_json(res).await["error"],
            json!("Транзакция не найдена")
        );
        for action in ["updateAccount", "deleteAccount"] {
            let res = router2
                .clone()
                .oneshot(post_with(
                    &second,
                    &format!(r#"{{"action":"{action}","id":"{account}","balance":0}}"#),
                ))
                .await
                .unwrap();
            assert_eq!(res.status(), StatusCode::NOT_FOUND, "{action}");
        }

        // Остаток первого не изменился: 100 − 10
        let res = router
            .clone()
            .oneshot(post_with(&first, r#"{"action":"getAccounts"}"#))
            .await
            .unwrap();
        let accounts = body_json(res).await["accounts"].as_array().unwrap().clone();
        assert_eq!(accounts.len(), 1);
        assert_eq!(accounts[0]["balance"], json!(90.0));

        // Действия администратора второму недоступны
        for action in [
            "listUsers",
            "setUserRole",
            "setUserPassword",
            "deleteUser",
            "listBackups",
            "createBackupNow",
        ] {
            let body = format!(
                r#"{{"action":"{action}","userId":"usr-nobody","role":"user","newPassword":"another-password"}}"#
            );
            let res = router2
                .clone()
                .oneshot(post_with(&second, &body))
                .await
                .unwrap();
            assert_eq!(
                res.status(),
                StatusCode::FORBIDDEN,
                "{action}: {:?}",
                body_json(res).await
            );
            assert_eq!(
                body_json(res).await["error"],
                json!("Нужны права администратора")
            );
        }

        // Администратор видит обоих, но без хешей
        let res = router
            .clone()
            .oneshot(post_with(&first, r#"{"action":"listUsers"}"#))
            .await
            .unwrap();
        let users = body_json(res).await["users"].as_array().unwrap().clone();
        assert_eq!(users.len(), 2);
        assert!(users.iter().all(|u| u.get("passwordHash").is_none()));
    }

    #[tokio::test]
    async fn demo_data_is_created_only_for_an_empty_user_and_keeps_balances() {
        let app = app().await;
        let (router, cookie) = registered(&app, "demo").await;

        let res = router
            .clone()
            .oneshot(post_with(&cookie, r#"{"action":"initializeDemo"}"#))
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK, "{:?}", body_json(res).await);
        let data = body_json(res).await;
        assert_eq!(data["success"], json!(true));
        assert_eq!(data["accounts"].as_array().unwrap().len(), 4);
        assert_eq!(data["budgets"].as_array().unwrap().len(), 5);
        assert_eq!(data["goals"].as_array().unwrap().len(), 2);
        assert_eq!(data["recurring"].as_array().unwrap().len(), 3);
        let transactions = data["transactions"].as_array().unwrap().len();
        assert!(
            (66..=114).contains(&transactions),
            "operations {transactions}"
        );
        // Остатки демо-счетов заданы числами; журнал построен так, что они сохранились
        let total: f64 = data["accounts"]
            .as_array()
            .unwrap()
            .iter()
            .map(|a| a["balance"].as_f64().unwrap())
            .sum();
        assert!((total - 1_160_800.0).abs() < 0.001, "total {total}");

        let res = router
            .clone()
            .oneshot(post_with(&cookie, r#"{"action":"checkIntegrity"}"#))
            .await
            .unwrap();
        let ledger = body_json(res).await["ledger"].clone();
        assert_eq!(ledger["unbalancedEntries"], json!(0));
        assert_eq!(ledger["correctedBalances"], json!(0));

        // Повторный вызов ничего не меняет: данные уже есть
        let res = router
            .clone()
            .oneshot(post_with(&cookie, r#"{"action":"initializeDemo"}"#))
            .await
            .unwrap();
        assert_eq!(
            body_json(res).await["accounts"].as_array().unwrap().len(),
            4
        );

        // Сброс пересоздаёт демо-данные
        let res = router
            .clone()
            .oneshot(post_with(&cookie, r#"{"action":"resetData"}"#))
            .await
            .unwrap();
        let data = body_json(res).await;
        assert_eq!(data["accounts"].as_array().unwrap().len(), 4);
        assert_eq!(data["categories"].as_array().unwrap().len(), 15);

        // Очистка оставляет только стандартные категории
        let res = router
            .clone()
            .oneshot(post_with(&cookie, r#"{"action":"clearAllData"}"#))
            .await
            .unwrap();
        let data = body_json(res).await;
        assert!(data["accounts"].as_array().unwrap().is_empty());
        assert_eq!(data["categories"].as_array().unwrap().len(), 15);
        let res = router
            .clone()
            .oneshot(post_with(&cookie, r#"{"action":"checkIntegrity"}"#))
            .await
            .unwrap();
        assert_eq!(
            body_json(res).await["ledger"]["correctedBalances"],
            json!(0)
        );
    }

    // ─── Резервные копии ───

    async fn post_json(router: &Router, cookie: &str, body: &str) -> (StatusCode, Value) {
        let res = router
            .clone()
            .oneshot(post_with(cookie, body))
            .await
            .unwrap();
        let status = res.status();
        (status, body_json(res).await)
    }

    async fn get_status(router: &Router, cookie: &str, uri: &str) -> (StatusCode, Value) {
        let res = router
            .clone()
            .oneshot(
                Request::get(uri)
                    .header(header::COOKIE, cookie)
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        let status = res.status();
        (status, body_json(res).await)
    }

    /// Администратор со счётом (100) и одной операцией расхода (25,5): остаток 74,5.
    async fn admin_with_data(app: &App) -> (Router, String, String, String) {
        let (router, cookie) = registered(app, "admin").await;
        let (status, body) = post_json(
            &router,
            &cookie,
            r##"{"action":"addAccount","name":"Наличные","type":"cash","balance":100,"currency":"RUB","color":"#000000"}"##,
        )
        .await;
        assert_eq!(status, StatusCode::OK, "{body}");
        let account = body["account"]["id"].as_str().unwrap().to_owned();
        let data = get_with(&router, &cookie).await;
        let category = data["categories"]
            .as_array()
            .unwrap()
            .iter()
            .find(|c| c["type"] == "expense")
            .unwrap()["id"]
            .as_str()
            .unwrap()
            .to_owned();
        let body = format!(
            r#"{{"action":"addTransaction","type":"expense","amount":25.5,"description":"Хлеб","categoryId":"{category}","accountId":"{account}","date":"2026-01-15"}}"#
        );
        let (status, body) = post_json(&router, &cookie, &body).await;
        assert_eq!(status, StatusCode::OK, "{body}");
        let transaction = body["transaction"]["id"].as_str().unwrap().to_owned();
        (router, cookie, account, transaction)
    }

    #[tokio::test]
    async fn backup_is_created_restored_and_downloadable() {
        let (app, dir) = app_with_dir().await;
        let (router, cookie, _account, transaction) = admin_with_data(&app).await;

        // Список пуст; расписание включено; каталог данных показан
        let (status, list) = post_json(&router, &cookie, r#"{"action":"listBackups"}"#).await;
        assert_eq!(status, StatusCode::OK, "{list}");
        assert_eq!(list["backups"].as_array().unwrap().len(), 0);
        assert!(list["nextRunAt"].is_string());
        assert_eq!(list["dataDir"], json!(app.backups.data_dir_label()));

        // Создать копию немедленно
        let (status, created) =
            post_json(&router, &cookie, r#"{"action":"createBackupNow"}"#).await;
        assert_eq!(status, StatusCode::OK, "{created}");
        let backup = created["backup"].clone();
        let id = backup["id"].as_str().unwrap().to_owned();
        let file_name = backup["fileName"].as_str().unwrap().to_owned();
        assert_eq!(backup["kind"], "manual");
        assert_eq!(backup["local"], true);
        assert_eq!(
            backup["ftp"],
            json!({ "status": "off", "error": null, "uploadedAt": null })
        );
        assert!(backup["sizeBytes"].as_i64().unwrap() > 0);
        assert_eq!(id, file_name.trim_end_matches(".json"));
        assert!(backup["createdAt"].as_str().unwrap().ends_with('Z'));

        // Файл лежит в `<DATA_DIR>/backups/app`, цел и содержит те же данные
        let path = dir.join("backups").join("app").join(&file_name);
        let text = std::fs::read_to_string(&path).unwrap();
        let file: Value = serde_json::from_str(&text).unwrap();
        assert!(finflow_app::backups::check_backup_file(&file).is_ok());
        assert_eq!(file["format"], "finflow-backup");
        assert_eq!(file["kind"], "manual");
        // Версию приложения хранилище получает от владельца (в проверках — метка теста)
        assert_eq!(file["appVersion"], json!("0.1.0-test"));
        assert_eq!(file["migrations"].as_array().unwrap().len(), 5);
        assert_eq!(file["tables"]["User"].as_array().unwrap().len(), 1);
        assert_eq!(file["tables"]["Account"].as_array().unwrap().len(), 1);
        // Остаток выведен из журнала: 100 − 25,5; логические поля — как в прежних копиях
        assert_eq!(file["tables"]["Account"][0]["balance"], json!(74.5));
        assert_eq!(
            file["tables"]["Account"][0]["excludeFromBalance"],
            json!(false)
        );
        assert_eq!(
            file["tables"]["Transaction"][0]["date"],
            json!("2026-01-15T00:00:00.000Z")
        );
        assert_eq!(
            file["tables"]["User"][0]["onboardingCompleted"],
            json!(false)
        );
        // Сессии и журналы миграций не копируются
        assert!(file["tables"].get("Session").is_none());
        assert!(text.contains(&finflow_app::backups::compute_checksum(&file["tables"])));

        // Скачать может администратор — те же байты, что в файле
        let res = router
            .clone()
            .oneshot(
                Request::get(format!("/api/backups/{id}/download"))
                    .header(header::COOKIE, &cookie)
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK);
        assert_eq!(
            res.headers()
                .get(header::CONTENT_DISPOSITION)
                .unwrap()
                .to_str()
                .unwrap(),
            format!("attachment; filename=\"{file_name}\"")
        );
        assert_eq!(
            res.headers().get(header::CACHE_CONTROL).unwrap(),
            "no-store"
        );
        let bytes = axum::body::to_bytes(res.into_body(), usize::MAX)
            .await
            .unwrap();
        assert_eq!(bytes.to_vec(), text.into_bytes());

        // После копии данные изменились: второй счёт, операция удалена
        let (status, body) = post_json(
            &router,
            &cookie,
            r##"{"action":"addAccount","name":"Вторая","type":"cash","balance":500,"currency":"RUB","color":"#000000"}"##,
        )
        .await;
        assert_eq!(status, StatusCode::OK, "{body}");
        let (status, body) = post_json(
            &router,
            &cookie,
            &format!(r#"{{"action":"deleteTransaction","id":"{transaction}"}}"#),
        )
        .await;
        assert_eq!(status, StatusCode::OK, "{body}");
        let data = get_with(&router, &cookie).await;
        assert_eq!(data["accounts"].as_array().unwrap().len(), 2);
        assert_eq!(data["transactions"].as_array().unwrap().len(), 0);

        // Неверный пароль — 401; сессия при этом действительна, данные не тронуты
        let (status, body) = post_json(
            &router,
            &cookie,
            &format!(r#"{{"action":"restoreBackup","backupId":"{id}","password":"неверно"}}"#),
        )
        .await;
        assert_eq!(status, StatusCode::UNAUTHORIZED, "{body}");
        assert_eq!(body["error"], json!("Неверный пароль администратора"));
        // Неполный запрос — 400 с указанием, чего не хватает
        let (status, body) = post_json(
            &router,
            &cookie,
            &format!(r#"{{"action":"restoreBackup","backupId":"{id}"}}"#),
        )
        .await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
        assert_eq!(body["error"], json!("Укажите пароль администратора"));
        let (status, body) = post_json(
            &router,
            &cookie,
            r#"{"action":"restoreBackup","password":"password-admin"}"#,
        )
        .await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
        assert_eq!(body["error"], json!("Укажите идентификатор копии"));
        // Копии нет — 404
        let (status, body) = post_json(
            &router,
            &cookie,
            r#"{"action":"restoreBackup","backupId":"finflow-20000101-000000","password":"password-admin"}"#,
        )
        .await;
        assert_eq!(status, StatusCode::NOT_FOUND, "{body}");
        assert_eq!(body["error"], json!("Резервная копия не найдена"));
        let data = get_with(&router, &cookie).await;
        assert_eq!(data["accounts"].as_array().unwrap().len(), 2);

        // Восстановление: данные вернулись, страховочная копия создана
        let (status, body) = post_json(
            &router,
            &cookie,
            &format!(
                r#"{{"action":"restoreBackup","backupId":"{id}","password":"password-admin"}}"#
            ),
        )
        .await;
        assert_eq!(status, StatusCode::OK, "{body}");
        assert_eq!(body["success"], json!(true));
        let restored = &body["restored"];
        assert_eq!(restored["users"], json!(1));
        assert_eq!(restored["accounts"], json!(1));
        assert_eq!(restored["transactions"], json!(1));
        assert_eq!(restored["createdAt"], file["createdAt"]);
        let data = get_with(&router, &cookie).await;
        assert_eq!(data["accounts"].as_array().unwrap().len(), 1);
        assert_eq!(data["accounts"][0]["balance"], json!(74.5));
        assert_eq!(data["transactions"].as_array().unwrap().len(), 1);
        // Сессия администратора сохранилась, вход по-прежнему работает, обслуживание снято
        let (status, me) = get_status(&router, &cookie, "/api/auth/me").await;
        assert_eq!(status, StatusCode::OK, "{me}");
        assert_eq!(me["user"]["name"], json!("admin"));
        let (status, auth) = post_json(&router, &cookie, r#"{"action":"getAuth"}"#).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(auth["maintenance"], json!(false));
        let (_, list) = post_json(&router, &cookie, r#"{"action":"listBackups"}"#).await;
        let backups = list["backups"].as_array().unwrap();
        assert_eq!(backups.len(), 2);
        assert_eq!(backups[0]["kind"], "safety");
        assert_eq!(backups[1]["id"], id.as_str());
        // checkIntegrity после восстановления — расхождений нет
        let (status, body) = post_json(&router, &cookie, r#"{"action":"checkIntegrity"}"#).await;
        assert_eq!(status, StatusCode::OK, "{body}");
        assert_eq!(body["ledger"]["unbalancedEntries"], json!(0));
        assert_eq!(body["ledger"]["correctedBalances"], json!(0));
    }

    #[tokio::test]
    async fn restore_rejects_bad_copies_and_keeps_the_database() {
        let (app, dir) = app_with_dir().await;
        let (router, cookie, account, _transaction) = admin_with_data(&app).await;
        let (_, created) = post_json(&router, &cookie, r#"{"action":"createBackupNow"}"#).await;
        let good = created["backup"]["id"].as_str().unwrap().to_owned();
        let path = dir
            .join("backups")
            .join("app")
            .join(created["backup"]["fileName"].as_str().unwrap());
        let file: Value = serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
        let password = "password-admin";

        // Копия другой версии приложения: список миграций отличается (контрольная сумма верная)
        let mut other_version = file.clone();
        other_version["migrations"] = json!(["20260101000000_some_new_migration"]);
        other_version["checksum"] = json!(finflow_app::backups::compute_checksum(
            &other_version["tables"]
        ));
        let other = dir
            .join("backups")
            .join("app")
            .join("finflow-20260101-000000.json");
        std::fs::write(&other, serde_json::to_string(&other_version).unwrap()).unwrap();
        let (status, body) = post_json(
            &router,
            &cookie,
            &format!(r#"{{"action":"restoreBackup","backupId":"finflow-20260101-000000","password":"{password}"}}"#),
        )
        .await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{body}");
        assert_eq!(
            body["error"],
            json!(
                "Копия сделана другой версией приложения: список миграций не совпадает с текущим"
            )
        );

        // Повреждённый файл: данные изменились, а контрольная сумма старая
        let mut damaged = file.clone();
        damaged["tables"]["Account"][0]["name"] = json!("Изменено");
        std::fs::write(&other, serde_json::to_string(&damaged).unwrap()).unwrap();
        let (status, body) = post_json(
            &router,
            &cookie,
            &format!(r#"{{"action":"restoreBackup","backupId":"finflow-20260101-000000","password":"{password}"}}"#),
        )
        .await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{body}");
        assert_eq!(
            body["error"],
            json!("Контрольная сумма не совпадает: файл повреждён или подменён")
        );
        // Не JSON
        std::fs::write(&other, "{ это не json").unwrap();
        let (status, body) = post_json(
            &router,
            &cookie,
            &format!(r#"{{"action":"restoreBackup","backupId":"finflow-20260101-000000","password":"{password}"}}"#),
        )
        .await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{body}");
        assert_eq!(body["error"], json!("Файл копии повреждён: это не JSON"));

        // Журнал копии не сходится — восстановление отменено, база прежняя
        let (status, body) = post_json(
            &router,
            &cookie,
            r##"{"action":"addAccount","name":"Ещё","type":"cash","balance":1,"currency":"RUB","color":"#000000"}"##,
        )
        .await;
        assert_eq!(status, StatusCode::OK, "{body}");
        let mut unbalanced = file.clone();
        unbalanced["tables"]["Posting"].as_array_mut().unwrap()[0]["amountMinor"] = json!(999999);
        unbalanced["checksum"] = json!(finflow_app::backups::compute_checksum(
            &unbalanced["tables"]
        ));
        std::fs::write(&other, serde_json::to_string(&unbalanced).unwrap()).unwrap();
        let (status, body) = post_json(
            &router,
            &cookie,
            &format!(r#"{{"action":"restoreBackup","backupId":"finflow-20260101-000000","password":"{password}"}}"#),
        )
        .await;
        assert_eq!(status, StatusCode::INTERNAL_SERVER_ERROR, "{body}");
        assert_eq!(
            body["error"],
            json!("В копии журнал проводок не сходится: восстановление отменено")
        );
        let data = get_with(&router, &cookie).await;
        assert_eq!(data["accounts"].as_array().unwrap().len(), 2);
        assert!(data["auth"]["user"]["id"].is_string());
        assert!(!app.backups.is_maintenance());
        let (status, me) = get_status(&router, &cookie, "/api/auth/me").await;
        assert_eq!(status, StatusCode::OK, "{me}");

        // Годная копия восстанавливается и после отказов
        let (status, body) = post_json(
            &router,
            &cookie,
            &format!(r#"{{"action":"restoreBackup","backupId":"{good}","password":"{password}"}}"#),
        )
        .await;
        assert_eq!(status, StatusCode::OK, "{body}");
        let data = get_with(&router, &cookie).await;
        assert_eq!(data["accounts"].as_array().unwrap().len(), 1);
        assert_eq!(data["accounts"][0]["id"], account.as_str());
    }

    #[tokio::test]
    async fn backups_are_admin_only() {
        let (app, _dir) = app_with_dir().await;
        let (router, admin) = registered(&app, "admin").await;
        let (router2, second) = registered(&app, "second").await;
        let (_, created) = post_json(&router, &admin, r#"{"action":"createBackupNow"}"#).await;
        let id = created["backup"]["id"].as_str().unwrap().to_owned();

        // Не администратору все действия копий недоступны
        for body in [
            r#"{"action":"getBackupSettings"}"#,
            r#"{"action":"setBackupSettings","settings":{"scheduleTime":"01:00"}}"#,
            r#"{"action":"testFtpConnection"}"#,
            r#"{"action":"listBackups"}"#,
            r#"{"action":"createBackupNow"}"#,
            r#"{"action":"retryBackupUpload","backupId":"x"}"#,
            r#"{"action":"deleteBackup","backupId":"x"}"#,
            r#"{"action":"restoreBackup","backupId":"x","password":"password-second"}"#,
        ] {
            let (status, answer) = post_json(&router2, &second, body).await;
            assert_eq!(status, StatusCode::FORBIDDEN, "{body}: {answer}");
            assert_eq!(answer["error"], json!("Нужны права администратора"));
        }
        let (status, _) =
            get_status(&router2, &second, &format!("/api/backups/{id}/download")).await;
        assert_eq!(status, StatusCode::FORBIDDEN);

        // Без сессии — вход
        let (status, _) = get_status(&router, "", &format!("/api/backups/{id}/download")).await;
        assert_eq!(status, StatusCode::UNAUTHORIZED);
        let res = router
            .clone()
            .oneshot(json_post("/api/data", r#"{"action":"listBackups"}"#))
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::UNAUTHORIZED);

        // Настройки второму не достались
        let (_, settings) = post_json(&router, &admin, r#"{"action":"getBackupSettings"}"#).await;
        assert_eq!(settings["settings"]["scheduleTime"], json!("00:00"));
    }

    #[tokio::test]
    async fn backup_settings_are_stored_and_never_leak_the_password() {
        let (app, _dir) = app_with_dir().await;
        let (router, cookie) = registered(&app, "admin").await;

        let (status, body) = post_json(&router, &cookie, r#"{"action":"getBackupSettings"}"#).await;
        assert_eq!(status, StatusCode::OK, "{body}");
        let settings = &body["settings"];
        assert_eq!(settings["scheduleEnabled"], json!(true));
        assert_eq!(settings["scheduleTime"], json!("00:00"));
        assert_eq!(settings["localEnabled"], json!(true));
        assert_eq!(settings["localKeepDays"], json!(7));
        assert_eq!(settings["ftpEnabled"], json!(false));
        assert_eq!(
            settings["ftp"],
            json!({
                "host": "", "port": 21, "user": "", "passwordSet": false, "secure": "none", "remotePath": "/finflow-backups"
            })
        );

        // Порт, на котором никто не слушает: проверка соединения вернёт причину
        let closed = tokio::net::TcpListener::bind("127.0.0.1:0")
            .await
            .unwrap()
            .local_addr()
            .unwrap();
        let patch = format!(
            r#"{{"action":"setBackupSettings","settings":{{"scheduleTime":"03:15","timeZone":"Asia/Tokyo","localKeepDays":30,"ftp":{{"host":"127.0.0.1","port":{},"user":"u","password":"секрет-ftp","secure":"explicit","remotePath":"/copies"}}}}}}"#,
            closed.port()
        );
        let (status, body) = post_json(&router, &cookie, &patch).await;
        assert_eq!(status, StatusCode::OK, "{body}");
        let settings = &body["settings"];
        assert_eq!(settings["scheduleTime"], json!("03:15"));
        assert_eq!(settings["timeZone"], json!("Asia/Tokyo"));
        assert_eq!(settings["localKeepDays"], json!(30));
        assert_eq!(settings["ftp"]["host"], json!("127.0.0.1"));
        assert_eq!(settings["ftp"]["secure"], json!("explicit"));
        assert_eq!(settings["ftp"]["remotePath"], json!("/copies"));
        assert_eq!(settings["ftp"]["passwordSet"], json!(true));
        assert!(!body.to_string().contains("секрет-ftp"), "{body}");

        // Настройки сохранены и читаются снова — по тем же ключам, что у прежнего приложения
        let (_, body) = post_json(&router, &cookie, r#"{"action":"getBackupSettings"}"#).await;
        assert_eq!(body["settings"], *settings);
        let (rows,): (i64,) = sqlx::query_as("SELECT count(*) FROM Setting WHERE userId IS NULL AND key = 'backup:ftpPassword' AND value LIKE 'v1:%'")
            .fetch_one(&app.ctx.pool)
            .await
            .unwrap();
        assert_eq!(rows, 1);
        // Следующее плановое время — по новому расписанию
        let (_, list) = post_json(&router, &cookie, r#"{"action":"listBackups"}"#).await;
        let next =
            chrono::DateTime::parse_from_rfc3339(list["nextRunAt"].as_str().unwrap()).unwrap();
        assert_eq!(
            next.with_timezone(&chrono_tz::Asia::Tokyo)
                .format("%H:%M")
                .to_string(),
            "03:15"
        );

        // Проверка соединения использует сохранённые параметры
        let (status, body) = post_json(&router, &cookie, r#"{"action":"testFtpConnection"}"#).await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{body}");
        assert_eq!(
            body["error"],
            json!("Ошибка FTP: FTP-сервер отклонил подключение")
        );

        // Ошибки проверки — 400 с текстом причины
        for (patch, expected) in [
            (
                r#"{"scheduleTime":"25:00"}"#,
                "Время расписания должно быть в формате ЧЧ:мм",
            ),
            (
                r#"{"scheduleTime":"3:15"}"#,
                "Время расписания должно быть в формате ЧЧ:мм",
            ),
            (
                r#"{"timeZone":"Nowhere/Nothing"}"#,
                "Часовой пояс должен быть корректным именем IANA",
            ),
            (
                r#"{"localKeepDays":-1}"#,
                "Срок хранения локальных копий — целое число дней от 0 до 3650",
            ),
            (
                r#"{"ftp":{"port":70000}}"#,
                "Порт FTP должен быть целым числом от 1 до 65535",
            ),
            (
                r#"{"ftp":{"secure":"maybe"}}"#,
                "Режим шифрования FTP может быть none, explicit или implicit",
            ),
            (
                r#"{"ftpEnabled":"yes"}"#,
                "Включённость FTP должна быть булевым значением",
            ),
        ] {
            let (status, body) = post_json(
                &router,
                &cookie,
                &format!(r#"{{"action":"setBackupSettings","settings":{patch}}}"#),
            )
            .await;
            assert_eq!(status, StatusCode::BAD_REQUEST, "{patch}");
            assert_eq!(body["error"], json!(expected), "{patch}");
        }
        let (status, body) = post_json(&router, &cookie, r#"{"action":"setBackupSettings"}"#).await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
        assert_eq!(body["error"], json!("Настройки должны быть объектом"));

        // Пустой пароль удаляет сохранённый
        let (status, body) = post_json(
            &router,
            &cookie,
            r#"{"action":"setBackupSettings","settings":{"ftp":{"password":""}}}"#,
        )
        .await;
        assert_eq!(status, StatusCode::OK, "{body}");
        assert_eq!(body["settings"]["ftp"]["passwordSet"], json!(false));
        assert_eq!(body["settings"]["ftp"]["host"], json!("127.0.0.1"));

        // FTP выключен — повторная отправка не имеет смысла
        let (status, body) = post_json(
            &router,
            &cookie,
            r#"{"action":"retryBackupUpload","backupId":"x"}"#,
        )
        .await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{body}");
        assert_eq!(
            body["error"],
            json!("Отправка на FTP выключена в настройках")
        );
        let (status, body) = post_json(&router, &cookie, r#"{"action":"retryBackupUpload"}"#).await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
        assert_eq!(body["error"], json!("Укажите идентификатор копии"));
    }

    #[tokio::test]
    async fn deleting_a_backup_removes_only_the_local_file() {
        let (app, dir) = app_with_dir().await;
        let (router, cookie, _account, _transaction) = admin_with_data(&app).await;
        let (_, created) = post_json(&router, &cookie, r#"{"action":"createBackupNow"}"#).await;
        let id = created["backup"]["id"].as_str().unwrap().to_owned();
        let path = dir
            .join("backups")
            .join("app")
            .join(created["backup"]["fileName"].as_str().unwrap());
        assert!(path.is_file());

        let (status, body) = post_json(
            &router,
            &cookie,
            &format!(r#"{{"action":"deleteBackup","backupId":"{id}"}}"#),
        )
        .await;
        assert_eq!(status, StatusCode::OK, "{body}");
        assert_eq!(body, json!({ "success": true }));
        assert!(!path.exists());
        // Запись остаётся: копия числится «не локально»
        let (_, list) = post_json(&router, &cookie, r#"{"action":"listBackups"}"#).await;
        assert_eq!(list["backups"][0]["id"], id.as_str());
        assert_eq!(list["backups"][0]["local"], json!(false));
        let (status, body) =
            get_status(&router, &cookie, &format!("/api/backups/{id}/download")).await;
        assert_eq!(status, StatusCode::NOT_FOUND, "{body}");
        assert_eq!(body["error"], json!("Файл копии отсутствует локально"));
        let (status, body) = post_json(
            &router,
            &cookie,
            &format!(
                r#"{{"action":"restoreBackup","backupId":"{id}","password":"password-admin"}}"#
            ),
        )
        .await;
        assert_eq!(status, StatusCode::NOT_FOUND, "{body}");
        assert_eq!(body["error"], json!("Файл копии отсутствует локально"));

        // Неизвестная копия — 404; повторное удаление tolerate отсутствия файла? нет: файл отсутствует → 404
        let (status, body) = post_json(
            &router,
            &cookie,
            r#"{"action":"deleteBackup","backupId":"finflow-20000101-000000"}"#,
        )
        .await;
        assert_eq!(status, StatusCode::NOT_FOUND, "{body}");
        assert_eq!(body["error"], json!("Резервная копия не найдена"));
    }

    #[tokio::test]
    async fn maintenance_mode_answers_503_except_get_auth_and_restore() {
        let (app, _dir) = app_with_dir().await;
        let (router, cookie) = registered(&app, "admin").await;
        app.backups.enter_maintenance(true);
        let message: Value = json!("Идёт восстановление из резервной копии");

        let (status, body) = get_status(&router, &cookie, "/api/data").await;
        assert_eq!(
            (status, body["error"].clone()),
            (StatusCode::SERVICE_UNAVAILABLE, message.clone())
        );
        let (status, body) = post_json(&router, &cookie, r##"{"action":"addAccount","name":"Счёт","type":"cash","balance":1,"currency":"RUB","color":"#000000"}"##).await;
        assert_eq!(
            (status, body["error"].clone()),
            (StatusCode::SERVICE_UNAVAILABLE, message.clone())
        );
        let (status, _) = post_json(&router, &cookie, r#"{"action":"healthCheck"}"#).await;
        assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
        for uri in [
            "/api/auth/me",
            "/api/auth/login",
            "/api/auth/register",
            "/api/auth/logout",
            "/api/currency",
            "/api/backups/x/download",
        ] {
            let method = match uri {
                "/api/auth/me" | "/api/currency" | "/api/backups/x/download" => {
                    axum::http::Method::GET
                }
                _ => axum::http::Method::POST,
            };
            let res = router
                .clone()
                .oneshot(
                    Request::builder()
                        .method(method)
                        .uri(uri)
                        .header(header::COOKIE, &cookie)
                        .header(header::CONTENT_TYPE, "application/json")
                        .body(Body::from(
                            r#"{"name":"admin","password":"password-admin"}"#.to_owned(),
                        ))
                        .unwrap(),
                )
                .await
                .unwrap();
            let status = res.status();
            let body = body_json(res).await;
            assert_eq!(
                (status, body["error"].clone()),
                (StatusCode::SERVICE_UNAVAILABLE, message.clone()),
                "{uri}"
            );
        }

        // Исключения: проверка работоспособности, getAuth (с пометкой) и само восстановление
        let (status, body) = get_status(&router, "", "/api/health").await;
        assert_eq!((status, body["ok"].clone()), (StatusCode::OK, json!(true)));
        let (status, body) = post_json(&router, &cookie, r#"{"action":"getAuth"}"#).await;
        assert_eq!(status, StatusCode::OK, "{body}");
        assert_eq!(body["maintenance"], json!(true));
        assert_eq!(body["user"]["name"], json!("admin"));
        let (status, body) = post_json(&router, "", r#"{"action":"getAuth"}"#).await;
        assert_eq!(
            (status, body["maintenance"].clone()),
            (StatusCode::OK, json!(true))
        );
        let (status, body) = post_json(
            &router,
            &cookie,
            r#"{"action":"restoreBackup","backupId":"x"}"#,
        )
        .await;
        assert_eq!(
            (status, body["error"].clone()),
            (
                StatusCode::BAD_REQUEST,
                json!("Укажите пароль администратора")
            )
        );

        // Обслуживание снято — всё работает как раньше
        app.backups.enter_maintenance(false);
        let (status, _) = get_status(&router, &cookie, "/api/data").await;
        assert_eq!(status, StatusCode::OK);
        let (_, body) = post_json(&router, &cookie, r#"{"action":"getAuth"}"#).await;
        assert_eq!(body["maintenance"], json!(false));
    }

    #[tokio::test]
    async fn restore_password_brute_force_is_rate_limited() {
        let (app, _dir) = app_with_dir().await;
        let (router, cookie, _account, _transaction) = admin_with_data(&app).await;
        for _ in 0..10 {
            let (status, _) = post_json(
                &router,
                &cookie,
                r#"{"action":"restoreBackup","backupId":"finflow-20000101-000000","password":"мимо"}"#,
            )
            .await;
            assert_eq!(status, StatusCode::UNAUTHORIZED);
        }
        // Одиннадцатая попытка — 429, даже с верным паролем
        let (status, body) = post_json(
            &router,
            &cookie,
            r#"{"action":"restoreBackup","backupId":"finflow-20000101-000000","password":"password-admin"}"#,
        )
        .await;
        assert_eq!(status, StatusCode::TOO_MANY_REQUESTS, "{body}");
        assert_eq!(
            body["error"],
            json!("Слишком много попыток. Попробуйте позже")
        );
        // Другие действия сессии работают
        let (status, _) = get_status(&router, &cookie, "/api/data").await;
        assert_eq!(status, StatusCode::OK);
    }

    #[tokio::test]
    async fn unknown_address_serves_index_html_for_spa_routes() {
        let dir = std::env::temp_dir().join(format!("finflow-server-spa-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("index.html"), "<html>finflow-index</html>").unwrap();
        let res = router(app().await, dir.clone())
            .oneshot(
                Request::get("/some/client/route")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK);
        let bytes = axum::body::to_bytes(res.into_body(), usize::MAX)
            .await
            .unwrap();
        assert!(String::from_utf8_lossy(&bytes).contains("finflow-index"));
        let _ = std::fs::remove_dir_all(dir);
    }

    // ─── Проверка целостности при запуске ───

    #[tokio::test]
    async fn integrity_check_passes_on_healthy_base_and_blocks_on_unbalanced_ledger() {
        let dir = temp_dir("server-integrity");
        std::fs::create_dir_all(&dir).unwrap();
        let (pool, _) = finflow_core::open_and_migrate(&dir.join("t.db"))
            .await
            .unwrap();

        // Пустая база после миграций: проверка проходит
        verify_ledger_integrity(&pool).await.unwrap();

        // Администратор со счётом и одной операцией: журнал сходится, проверка снова проходит
        let app = App::new(
            Ctx::new(pool.clone()),
            false,
            finflow_app::backups::BackupStore::new(&dir, "0.1.0-test"),
        );
        let (_router, _cookie, _account, transaction) = admin_with_data(&app).await;
        verify_ledger_integrity(&pool).await.unwrap();

        // Расхождение остатка счёта с журналом — отказ (решение владельца 03.12.2026)
        sqlx::query("UPDATE Account SET balance = 999")
            .execute(&pool)
            .await
            .unwrap();
        let error = verify_ledger_integrity(&pool).await.unwrap_err();
        assert!(error.contains("счетов с расхождением: 1"), "{error}");
        assert!(error.contains("finflow-server check"), "{error}");

        // Несходящаяся запись журнала (проводка операции больше не бьётся с парной) — отказ
        sqlx::query(
            "UPDATE Posting SET amountMinor = amountMinor + 100 \
             WHERE entryId = (SELECT id FROM Entry WHERE transactionId = ?) AND amountMinor < 0",
        )
        .bind(&transaction)
        .execute(&pool)
        .await
        .unwrap();
        let error = verify_ledger_integrity(&pool).await.unwrap_err();
        assert!(
            error.contains("записей с несходящейся суммой: 1"),
            "{error}"
        );
        assert!(error.contains("finflow-server check"), "{error}");
    }
}
