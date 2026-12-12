//! Тесты IPC десктопа: зеркала обработчиков HTTP (`docs/04-api-contract.md`, раздел 5).
//! Отдельный integration-тест, а не unit-тесты крейта: Tauri вшивает значок и манифест
//! только в bin (`cargo:rustc-link-arg-bins`), поэтому тестовый exe без манифеста
//! не стартует на windows-gnu — см. build.rs и отчёт R5-1a.

use std::path::PathBuf;

use serde_json::{json, Value};
use sqlx::Connection as _;

use finstat_app::ctx::Ctx;
use finstat_app::dispatch::AppState;
use finstat_desktop::{ipc, Desktop};

/// Свежий каталог во временном: номер процесса, счётчик и время — часы Windows
/// обновляются реже наносекунд, поэтому одних наносекунд параллельным тестам не хватает.
fn temp_dir() -> PathBuf {
    static SEQUENCE: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let sequence = SEQUENCE.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    std::env::temp_dir().join(format!(
        "finstat-desktop-ipc-test-{}-{sequence}",
        std::process::id()
    ))
}

/// Десктоп на пустой временной базе; каталог данных совмещён с каталогом теста.
async fn desktop() -> Desktop {
    let dir = temp_dir();
    std::fs::create_dir_all(&dir).unwrap();
    let (pool, _) = finstat_core::open_and_migrate(&dir.join("finstat.db"))
        .await
        .unwrap();
    let backups = finstat_app::backups::BackupStore::new(&dir, "0.1.0-test");
    Desktop::new(
        AppState::new(Ctx::new(pool), false, backups),
        dir.join("finstat.db"),
    )
}

/// База прежнего приложения рядом с базой теста (синтетические строки,
/// пароль в прежнем формате — см. `legacy_import::legacy_test_database`).
async fn legacy_database(dir: &std::path::Path, prisma_journal: bool, password: &str) -> PathBuf {
    let source = dir.join("custom.db");
    finstat_app::legacy_import::legacy_test_database(&source, prisma_journal, password)
        .await
        .unwrap();
    source
}

#[tokio::test]
async fn import_legacy_database_switches_state_to_imported_base() {
    let desktop = desktop().await;
    let dir = desktop.db_path().parent().unwrap().to_path_buf();
    let source = legacy_database(&dir, true, "пароль-прежней-базы").await;

    // До импорта пользователей нет: импорт разрешён только на первом запуске
    let answer = ipc::api_post(&desktop, "getAuth".into(), None)
        .await
        .unwrap();
    assert_eq!(answer["isFirstLaunch"], json!(true));

    // Импорт базы с журналом Prisma: пользователь, счёт и операция на месте
    let answer = ipc::import_legacy_database(&desktop, source.clone())
        .await
        .unwrap();
    assert_eq!(
        answer,
        json!({ "users": 1, "accounts": 1, "transactions": 1 })
    );

    // Состояние переключено на новый пул: вход под учётной записью прежней базы
    // работает (прежний хеш пароля принят) — старый пул закрыт ядром, и такой
    // ответ возможен только на заменённой базе
    let body = json!({ "name": "admin", "password": "пароль-прежней-базы" });
    let answer = ipc::auth_login(&desktop, Some(body)).await.unwrap();
    assert_eq!(answer["user"]["name"], json!("admin"));
    let me = ipc::auth_me(&desktop).await.unwrap();
    assert_eq!(me["user"]["name"], json!("admin"));
    // Данные импортированной базы доступны через общий маршрутизатор
    let answer = ipc::api_post(&desktop, "getAccounts".into(), None)
        .await
        .unwrap();
    assert_eq!(answer["accounts"].as_array().unwrap().len(), 1);
    assert_eq!(answer["accounts"][0]["name"], json!("Прежний счёт"));

    // Повторный импорт отныне запрещён: пользователь создан
    let error = ipc::import_legacy_database(&desktop, source.clone())
        .await
        .unwrap_err();
    assert_eq!(
        (error.status, error.message.as_str()),
        (
            409,
            "Импорт возможен только до создания первой учётной записи"
        )
    );
}

#[tokio::test]
async fn import_legacy_format_database_without_prisma_journal() {
    let desktop = desktop().await;
    let dir = desktop.db_path().parent().unwrap().to_path_buf();
    let source = legacy_database(&dir, false, "пароль-старого-формата").await;

    // Старый формат (без журнала Prisma) принят мигратором
    let answer = ipc::import_legacy_database(&desktop, source).await.unwrap();
    assert_eq!(answer["users"], json!(1));
    assert_eq!(answer["accounts"], json!(1));
    assert_eq!(answer["transactions"], json!(1));

    // Вход под учётной записью прежней базы, журнал построен — остаток счёта
    // совпадает с прежним (вводный остаток объясняет разницу проводок)
    let body = json!({ "name": "admin", "password": "пароль-старого-формата" });
    ipc::auth_login(&desktop, Some(body)).await.unwrap();
    let answer = ipc::api_post(&desktop, "getAccounts".into(), None)
        .await
        .unwrap();
    assert_eq!(answer["accounts"][0]["balance"], json!(1250.5));
}

#[tokio::test]
async fn import_is_rejected_when_user_already_created() {
    let desktop = desktop().await;
    let dir = desktop.db_path().parent().unwrap().to_path_buf();
    let source = legacy_database(&dir, true, "пароль-прежней-базы").await;
    register(&desktop, "admin").await;

    let error = ipc::import_legacy_database(&desktop, source.clone())
        .await
        .unwrap_err();
    assert_eq!(
        (error.status, error.message.as_str()),
        (
            409,
            "Импорт возможен только до создания первой учётной записи"
        )
    );
    // Состояние приложения не меняется: сессия открыта, данные доступны
    let me = ipc::auth_me(&desktop).await.unwrap();
    assert_eq!(me["user"]["name"], json!("admin"));
    let answer = ipc::api_post(&desktop, "getAuth".into(), None)
        .await
        .unwrap();
    assert_eq!(answer["user"]["name"], json!("admin"));
}

#[tokio::test]
async fn import_of_wrong_schema_file_keeps_base_untouched() {
    let desktop = desktop().await;
    let dir = desktop.db_path().parent().unwrap().to_path_buf();

    // SQLite-файл без таблиц прежнего приложения — не база прежней версии
    let source = dir.join("notes.db");
    let mut conn = sqlx::SqliteConnection::connect_with(
        &sqlx::sqlite::SqliteConnectOptions::new()
            .filename(&source)
            .create_if_missing(true),
    )
    .await
    .unwrap();
    sqlx::query("CREATE TABLE notes (id INTEGER PRIMARY KEY, title TEXT)")
        .execute(&mut conn)
        .await
        .unwrap();
    let _ = conn.close().await;

    let error = ipc::import_legacy_database(&desktop, source.clone())
        .await
        .unwrap_err();
    assert_eq!(error.status, 400);
    assert!(
        error.message.contains("нет таблиц прежнего приложения"),
        "{}",
        error.message
    );

    // Состояние приложения не меняется: пул тот же, первого пользователя нет,
    // импорт правильной базы после отказа по-прежнему работает
    let error = ipc::api_get(&desktop, "/api/data").await.unwrap_err();
    assert_eq!(
        (error.status, error.message.as_str()),
        (401, "Требуется вход")
    );
    let answer = ipc::api_post(&desktop, "getAuth".into(), None)
        .await
        .unwrap();
    assert_eq!(answer["isFirstLaunch"], json!(true));

    let source = legacy_database(&dir, true, "пароль-прежней-базы").await;
    let answer = ipc::import_legacy_database(&desktop, source).await.unwrap();
    assert_eq!(answer["users"], json!(1));
    let body = json!({ "name": "admin", "password": "пароль-прежней-базы" });
    ipc::auth_login(&desktop, Some(body)).await.unwrap();
}

/// Регистрирует `name` и убеждается, что сессия открылась.
async fn register(desktop: &Desktop, name: &str) -> Value {
    let body = json!({ "name": name, "password": format!("пароль-{name}") });
    let answer = ipc::auth_register(desktop, Some(body)).await.unwrap();
    assert_eq!(answer["user"]["name"], json!(name), "{answer}");
    answer
}

#[tokio::test]
async fn register_login_and_logout_cycle() {
    let desktop = desktop().await;

    // Первая учётная запись — администратор устройства
    let answer = register(&desktop, "admin").await;
    assert_eq!(answer["user"]["role"], json!("admin"));

    // Сессия в памяти: me и данные отвечают
    let me = ipc::auth_me(&desktop).await.unwrap();
    assert_eq!(me["user"]["name"], json!("admin"));
    let data = ipc::api_get(&desktop, "/api/data").await.unwrap();
    assert_eq!(data["categories"].as_array().unwrap().len(), 15);
    assert_eq!(data["auth"]["user"]["role"], json!("admin"));

    // Выход: сессии больше нет, повторный me — 401
    let answer = ipc::auth_logout(&desktop).await.unwrap();
    assert_eq!(answer, json!({ "success": true }));
    let error = ipc::auth_me(&desktop).await.unwrap_err();
    assert_eq!(
        (error.status, error.message.as_str()),
        (401, "Требуется вход")
    );
    let error = ipc::api_get(&desktop, "/api/data").await.unwrap_err();
    assert_eq!(error.status, 401);
}

#[tokio::test]
async fn login_answers_401_on_wrong_password_and_opens_on_right_one() {
    let desktop = desktop().await;
    register(&desktop, "admin").await;
    ipc::auth_logout(&desktop).await.unwrap();

    // Неверный пароль — 401 с тем же текстом, что у сервера
    let body = json!({ "name": "admin", "password": "неверно" });
    let error = ipc::auth_login(&desktop, Some(body)).await.unwrap_err();
    assert_eq!(
        (error.status, error.message.as_str()),
        (401, "Неверное имя или пароль")
    );
    // Неверное имя — тот же текст и статус
    let body = json!({ "name": "никто", "password": "неверно" });
    let error = ipc::auth_login(&desktop, Some(body)).await.unwrap_err();
    assert_eq!(error.status, 401);

    // Верный пароль — сессия открыта, действие выполняется
    let body = json!({ "name": "admin", "password": "пароль-admin" });
    let answer = ipc::auth_login(&desktop, Some(body)).await.unwrap();
    assert_eq!(answer["user"]["role"], json!("admin"));
    let answer = ipc::api_post(&desktop, "getAccounts".into(), None)
        .await
        .unwrap();
    assert_eq!(answer["accounts"].as_array().unwrap().len(), 0);
}

#[tokio::test]
async fn requests_without_login_answer_401() {
    let desktop = desktop().await;
    let error = ipc::api_get(&desktop, "/api/data").await.unwrap_err();
    assert_eq!(
        (error.status, error.message.as_str()),
        (401, "Требуется вход")
    );
    let error = ipc::api_post(&desktop, "getAccounts".into(), None)
        .await
        .unwrap_err();
    assert_eq!(error.status, 401);
    let error = ipc::auth_me(&desktop).await.unwrap_err();
    assert_eq!(error.status, 401);
}

#[tokio::test]
async fn admin_actions_are_forbidden_for_regular_user() {
    let desktop = desktop().await;
    register(&desktop, "admin").await;
    // Второй пользователь — уже обычный
    ipc::auth_logout(&desktop).await.unwrap();
    register(&desktop, "second").await;
    let me = ipc::auth_me(&desktop).await.unwrap();
    assert_eq!(me["user"]["role"], json!("user"));

    // Действия администратора обычному пользователю недоступны. Копии (listBackups и
    // прочие) до проверки ролей не доходят: в десктопе они не реализованы и отвечают 404
    // (проверяется в unimplemented_groups_answer_404_and_unknown_action_400).
    for action in ["listUsers", "setUserRole", "deleteUser"] {
        let error = ipc::api_post(&desktop, action.into(), None)
            .await
            .unwrap_err();
        assert_eq!(
            (error.status, error.message.as_str()),
            (403, "Нужны права администратора"),
            "{action}"
        );
    }
}

#[tokio::test]
async fn unimplemented_groups_answer_404_and_unknown_action_400() {
    let desktop = desktop().await;
    register(&desktop, "admin").await;

    // Копии, синхронизация, чеки, модели и курсы валют пока не реализованы
    for action in [
        "listBackups",
        "createBackupNow",
        "restoreBackup",
        "getBackupSettings",
        "sync_push",
        "receipt_scan",
        "model_list",
    ] {
        let error = ipc::api_post(&desktop, action.into(), None)
            .await
            .unwrap_err();
        assert_eq!(
            (error.status, error.message.as_str()),
            (404, format!("Неизвестное действие: {action}").as_str()),
            "{action}"
        );
    }
    let error = ipc::api_get(&desktop, "/api/currency").await.unwrap_err();
    assert_eq!(
        (error.status, error.message.as_str()),
        (404, "Неизвестный маршрут: /api/currency")
    );

    // Неизвестное действие — как у сервера
    let error = ipc::api_post(&desktop, "nope".into(), None)
        .await
        .unwrap_err();
    assert_eq!(
        (error.status, error.message.as_str()),
        (400, "Неизвестное действие: nope")
    );
}

#[tokio::test]
async fn api_post_changes_data_through_the_same_scenarios() {
    let desktop = desktop().await;
    register(&desktop, "admin").await;

    // Счёт с начальным остатком
    let body = json!({
        "name": "Наличные",
        "type": "cash",
        "balance": 100,
        "currency": "RUB",
        "color": "#000000"
    });
    let answer = ipc::api_post(&desktop, "addAccount".into(), Some(body))
        .await
        .unwrap();
    let account = answer["account"]["id"].as_str().unwrap().to_owned();

    // Категория и операция расхода
    let answer = ipc::api_post(&desktop, "getCategories".into(), None)
        .await
        .unwrap();
    let category = answer["categories"]
        .as_array()
        .unwrap()
        .iter()
        .find(|c| c["type"] == "expense")
        .unwrap()["id"]
        .as_str()
        .unwrap()
        .to_owned();
    let body = json!({
        "type": "expense",
        "amount": 25.5,
        "description": "Хлеб",
        "categoryId": category,
        "accountId": account,
        "date": "2026-01-15"
    });
    ipc::api_post(&desktop, "addTransaction".into(), Some(body))
        .await
        .unwrap();

    // Остаток выведен из журнала: 100 − 25,5
    let answer = ipc::api_post(&desktop, "getAccounts".into(), None)
        .await
        .unwrap();
    assert_eq!(answer["accounts"][0]["balance"], json!(74.5));

    // Чужой счёт — 400 с тем же текстом, что у сервера
    let body = json!({
        "type": "expense",
        "amount": 1,
        "categoryId": category,
        "accountId": "acc-nope",
        "date": "2026-01-15"
    });
    let error = ipc::api_post(&desktop, "addTransaction".into(), Some(body))
        .await
        .unwrap_err();
    assert_eq!(
        (error.status, error.message.as_str()),
        (400, "Указанный счёт не найден")
    );

    // Тело не объект — 400, как на HTTP
    let error = ipc::api_post(&desktop, "getAccounts".into(), Some(json!("строка")))
        .await
        .unwrap_err();
    assert_eq!(
        (error.status, error.message.as_str()),
        (400, "Ожидается объект JSON")
    );
}

#[tokio::test]
async fn incomplete_login_body_is_counted_as_attempt() {
    let desktop = desktop().await;
    // Неполное тело — 400 «Укажите имя и пароль», как у сервера
    let error = ipc::auth_login(&desktop, Some(json!({ "name": "admin" })))
        .await
        .unwrap_err();
    assert_eq!(
        (error.status, error.message.as_str()),
        (400, "Укажите имя и пароль")
    );
    let error = ipc::auth_login(&desktop, None).await.unwrap_err();
    assert_eq!(error.status, 400);
    // Регистрация с телом не объект — «Некорректный JSON»
    let error = ipc::auth_register(&desktop, Some(json!("строка")))
        .await
        .unwrap_err();
    assert_eq!(
        (error.status, error.message.as_str()),
        (400, "Некорректный JSON")
    );
}
