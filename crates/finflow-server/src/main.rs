//! Сервер FinFlow: HTTP-адаптер сценариев и статика веб-интерфейса.

use std::future::pending;
use std::net::SocketAddr;
use std::path::PathBuf;

use axum::http::StatusCode;
use axum::response::IntoResponse;
use axum::routing::{get, post};
use axum::{Json, Router};
use serde_json::{json, Value};

/// Конфигурация из переменных окружения (контракт — docs/01-architecture.md, раздел 8).
struct Config {
    data_dir: PathBuf,
    web_dir: PathBuf,
    hostname: String,
    port: u16,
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
        "healthcheck" => healthcheck(cfg).await,
        "migrate" => migrate(&cfg).await,
        "check" => check(&cfg).await,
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
    println!("База: {}", path.display());
    println!("Применено миграций: {}", report.applied.len());
    for name in &report.applied {
        println!("  + {name}");
    }
    println!("Распознано по журналу Prisma: {}", report.adopted.len());
    for name in &report.adopted {
        println!("  = {name}");
    }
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

async fn serve(cfg: Config) -> Result<(), Box<dyn std::error::Error>> {
    let app = router(cfg.web_dir);
    let addr: SocketAddr = format!("{}:{}", cfg.hostname, cfg.port).parse()?;
    let listener = tokio::net::TcpListener::bind(addr).await?;
    eprintln!(
        "FinFlow слушает http://{addr}, данные: {}",
        cfg.data_dir.display()
    );
    axum::serve(listener, app)
        .with_graceful_shutdown(shutdown_signal())
        .await?;
    Ok(())
}

/// Проверка изнутри контейнера (HEALTHCHECK): свой `GET /api/health` по адресу `127.0.0.1:PORT`.
/// Без HTTP-клиента: один запрос сырыми байтами, успех — код ответа 200.
async fn healthcheck(cfg: Config) -> Result<(), Box<dyn std::error::Error>> {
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
    match head.starts_with("HTTP/1.1 200") || head.starts_with("HTTP/1.0 200") {
        true => Ok(()),
        false => Err(format!(
            "Сервер не отвечает: {}",
            head.lines().next().unwrap_or("пусто")
        )
        .into()),
    }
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
    let terminate = pending::<()>();
    tokio::select! {
        _ = ctrl_c => {},
        _ = terminate => {},
    }
}

/// Маршруты API, затем статика `web_dir`. Адрес без файла отдаёт `index.html`
/// (одностраничное приложение), а без собранного `web/` — заглушку.
fn router(web_dir: PathBuf) -> Router {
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
        .route("/api/data", post(data_post))
        .fallback_service(tower_http::services::ServeDir::new(web_dir).fallback(spa))
}

/// `GET /api/health` — проверка, что сервер жив.
async fn health() -> Json<Value> {
    Json(json!({ "ok": true, "version": env!("CARGO_PKG_VERSION") }))
}

/// Единый маршрут данных. Пока отвечает только на `healthCheck`; сценарии подключаются на R2.
async fn data_post(Json(body): Json<Value>) -> (StatusCode, Json<Value>) {
    let action = body
        .get("action")
        .and_then(Value::as_str)
        .unwrap_or_default();
    match action {
        "healthCheck" => (StatusCode::OK, Json(json!({ "ok": true }))),
        _ => (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": format!("Неизвестное действие: {action}") })),
        ),
    }
}

/// Страница на время, пока `web/` не собран: видно, что сервер работает.
const FALLBACK_PAGE: &str = "<!doctype html><html lang=\"ru\"><meta charset=\"utf-8\">\
<title>FinFlow</title><body><h1>FinFlow: сервер работает</h1>\
<p>Интерфейс ещё не собран. Состояние: <a href=\"/api/health\">/api/health</a></p></body></html>";

#[cfg(test)]
mod tests {
    use super::*;
    use axum::body::Body;
    use axum::http::{header, Request};
    use tower::ServiceExt;

    fn app() -> Router {
        router(PathBuf::from("does-not-exist"))
    }

    #[tokio::test]
    async fn health_answers_ok() {
        let res = app()
            .oneshot(Request::get("/api/health").body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK);
        let body = axum::body::to_bytes(res.into_body(), usize::MAX)
            .await
            .unwrap();
        assert_eq!(
            serde_json::from_slice::<Value>(&body).unwrap()["ok"],
            json!(true)
        );
    }

    #[tokio::test]
    async fn health_check_action_answers_ok() {
        let req = Request::post("/api/data")
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(r#"{"action":"healthCheck"}"#))
            .unwrap();
        let res = app().oneshot(req).await.unwrap();
        assert_eq!(res.status(), StatusCode::OK);
    }

    #[tokio::test]
    async fn unknown_action_answers_400_in_russian() {
        let req = Request::post("/api/data")
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(r#"{"action":"nope"}"#))
            .unwrap();
        let res = app().oneshot(req).await.unwrap();
        assert_eq!(res.status(), StatusCode::BAD_REQUEST);
        let body = axum::body::to_bytes(res.into_body(), usize::MAX)
            .await
            .unwrap();
        let error = serde_json::from_slice::<Value>(&body).unwrap()["error"].clone();
        assert_eq!(error, json!("Неизвестное действие: nope"));
    }

    /// Временный каталог с собранным интерфейсом: один `index.html`.
    fn web_dir_with(tag: &str) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("finflow-server-test-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("index.html"), "<html>finflow-index</html>").unwrap();
        dir
    }

    #[tokio::test]
    async fn root_serves_index_html_of_built_web() {
        let dir = web_dir_with("root");
        let res = router(dir.clone())
            .oneshot(Request::get("/").body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK);
        let body = axum::body::to_bytes(res.into_body(), usize::MAX)
            .await
            .unwrap();
        assert!(String::from_utf8_lossy(&body).contains("finflow-index"));
        let _ = std::fs::remove_dir_all(dir);
    }

    #[tokio::test]
    async fn unknown_address_serves_index_html_for_spa_routes() {
        let dir = web_dir_with("spa");
        let res = router(dir.clone())
            .oneshot(
                Request::get("/some/client/route")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK);
        let body = axum::body::to_bytes(res.into_body(), usize::MAX)
            .await
            .unwrap();
        assert!(String::from_utf8_lossy(&body).contains("finflow-index"));
        let _ = std::fs::remove_dir_all(dir);
    }
}
