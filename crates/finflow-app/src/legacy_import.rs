//! Импорт базы прежнего приложения в десктопе (контракт `agent-ctx/R5-DESKTOP-CONTRACT.md`,
//! раздел 3е). Файл прежней базы не открывается на месте: он копируется во временный файл
//! в каталоге данных, проверяется (`PRAGMA integrity_check`, наличие таблиц прежнего
//! приложения), мигрирует (принимаются оба прежних формата — с журналом Prisma и старый
//! без журнала), журнал строится всем пользователям, выполняется проверка целостности —
//! и только после успеха временный файл заменяет базу приложения. Исходный файл не
//! изменяется; при любой ошибке база приложения остаётся прежней.

use std::path::{Path, PathBuf};

use crate::startup::startup_check;
use crate::store::prepare_ledgers;
use crate::{auth, AppError};

#[cfg(any(test, feature = "test-support"))]
use base64::Engine as _;
#[cfg(any(test, feature = "test-support"))]
use sqlx::Connection as _;

/// Итог импорта: сколько строк прежней базы вошло в базу приложения.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ImportOutcome {
    pub users: i64,
    pub accounts: i64,
    pub transactions: i64,
}

/// Импортирует базу прежнего приложения вместо пустой базы десктопа.
///
/// `app_db` — путь к базе приложения, `current` — её действующий пул, `source` —
/// выбранный файл прежней базы. Импорт возможен только при первом запуске: пока
/// в базе приложения нет ни одного пользователя. При замене файла пул `current`
/// закрывается: вызвавший код должен открыть базу заново (десктоп подменяет
/// состояние приложения новым пулом).
pub async fn import_legacy_database(
    app_db: &Path,
    current: &sqlx::SqlitePool,
    source: &Path,
) -> Result<ImportOutcome, AppError> {
    if auth::user_count(current).await? > 0 {
        return Err(AppError::new(
            409,
            "Импорт возможен только до создания первой учётной записи",
        ));
    }
    let staged = stage_import(app_db, source).await?;
    match commit_import(app_db, &staged, current).await {
        Ok(outcome) => Ok(outcome),
        Err(error) => {
            staged.discard();
            Err(error)
        }
    }
}

/// Подготовленная копия прежней базы: временный файл в каталоге данных, прошедший
/// все проверки и миграции. До замены базы существует вместе с базой приложения.
struct StagedImport {
    temp_path: PathBuf,
    outcome: ImportOutcome,
}

impl StagedImport {
    /// Удаляет временные файлы копии (сам файл и его WAL-спутники).
    fn discard(&self) {
        for suffix in ["", "-wal", "-shm"] {
            let _ = std::fs::remove_file(with_suffix(&self.temp_path, suffix));
        }
    }
}

/// Путь с добавленным суффиксом: `base.db` → `base.db-wal` и тому подобное.
fn with_suffix(path: &Path, suffix: &str) -> PathBuf {
    let mut name = path.as_os_str().to_owned();
    name.push(suffix);
    PathBuf::from(name)
}

/// Копирует файл прежней базы во временный файл рядом с базой приложения и готовит его.
async fn stage_import(app_db: &Path, source: &Path) -> Result<StagedImport, AppError> {
    let metadata = std::fs::metadata(source).map_err(|e| {
        AppError::bad_request(format!("Не удалось открыть файл базы прежней версии: {e}"))
    })?;
    if !metadata.is_file() {
        return Err(AppError::bad_request(
            "Выбранный путь — не файл базы прежней версии",
        ));
    }
    let dir = app_db
        .parent()
        .filter(|parent| !parent.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."));
    std::fs::create_dir_all(dir)
        .map_err(|e| AppError::internal(format!("Не удалось создать каталог данных: {e}")))?;
    // Уникальное имя: след незавершённого прежнего импорта не должен мешать новому
    let temp_path = dir.join(format!(
        "finflow-import-{}-{}.db",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0)
    ));
    std::fs::copy(source, &temp_path).map_err(|e| {
        AppError::bad_request(format!(
            "Не удалось скопировать файл базы прежней версии: {e}"
        ))
    })?;
    // Незавершённая работа прежнего приложения могла остаться в сопутствующем файле
    // WAL: без него копия потеряла бы последние данные. Файл -shm не нужен: SQLite
    // строит его заново.
    let source_wal = with_suffix(source, "-wal");
    if source_wal.is_file() {
        let _ = std::fs::copy(&source_wal, with_suffix(&temp_path, "-wal"));
    }
    match prepare_staged(&temp_path).await {
        Ok(outcome) => Ok(StagedImport { temp_path, outcome }),
        Err(error) => {
            let staged = StagedImport {
                temp_path,
                outcome: ImportOutcome {
                    users: 0,
                    accounts: 0,
                    transactions: 0,
                },
            };
            staged.discard();
            Err(error)
        }
    }
}

/// Готовит копию: проверка целостности, наличие таблиц прежнего приложения, миграции,
/// журнал всем пользователям, проверка целостности журнала, подсчёт строк.
async fn prepare_staged(temp_path: &Path) -> Result<ImportOutcome, AppError> {
    let pool = finflow_core::connect(temp_path).await.map_err(|e| {
        AppError::bad_request(format!("Не удалось открыть файл базы прежней версии: {e}"))
    })?;
    let prepared = prepare_staged_pool(&pool).await;
    pool.close().await;
    prepared
}

async fn prepare_staged_pool(pool: &sqlx::SqlitePool) -> Result<ImportOutcome, AppError> {
    // Файл должен быть неповреждённой базой SQLite
    let check: Vec<(String,)> = sqlx::query_as("PRAGMA integrity_check")
        .fetch_all(pool)
        .await
        .map_err(|e| {
            AppError::bad_request(format!(
                "Не удалось проверить файл базы прежней версии: {e}"
            ))
        })?;
    if check.iter().any(|(row,)| row != "ok") {
        return Err(AppError::bad_request(
            "Файл базы прежней версии повреждён: проверка целостности не пройдена",
        ));
    }
    // Любой SQLite-файл без таблиц прежнего приложения — не база прежней версии
    let (legacy_tables,): (i64,) = sqlx::query_as(
        "SELECT count(*) FROM sqlite_master \
         WHERE type = 'table' AND name IN ('Account', 'Transaction')",
    )
    .fetch_one(pool)
    .await
    .map_err(source_error)?;
    if legacy_tables < 2 {
        return Err(AppError::bad_request(
            "Это не база прежней версии FinFlow: в файле нет таблиц прежнего приложения",
        ));
    }
    // Миграции: принимаются оба прежних формата — с журналом Prisma и старый без журнала
    finflow_core::migrate(pool).await.map_err(migration_error)?;
    // Журнал всем пользователям сразу после миграций, затем проверка целостности:
    // база должна войти в приложение согласованной
    prepare_ledgers(pool).await?;
    startup_check(pool).await?;
    Ok(ImportOutcome {
        users: count_rows(pool, "SELECT count(*) FROM User").await?,
        accounts: count_rows(pool, "SELECT count(*) FROM Account").await?,
        transactions: count_rows(pool, "SELECT count(*) FROM \"Transaction\"").await?,
    })
}

async fn count_rows(pool: &sqlx::SqlitePool, sql: &str) -> Result<i64, AppError> {
    let (count,): (i64,) = sqlx::query_as(sql)
        .fetch_one(pool)
        .await
        .map_err(source_error)?;
    Ok(count)
}

fn source_error(error: sqlx::Error) -> AppError {
    AppError::bad_request(format!(
        "Не удалось прочитать файл базы прежней версии: {error}"
    ))
}

fn migration_error(error: finflow_core::DbError) -> AppError {
    match error {
        // Схема старого формата не совпала с исходной миграцией: файл не той формы
        finflow_core::DbError::LegacySchema(_) => AppError::bad_request(error.to_string()),
        finflow_core::DbError::Sqlite(_) | finflow_core::DbError::Io(_) => AppError::bad_request(
            format!("Не удалось выполнить миграции файла прежней базы: {error}"),
        ),
        // Контрольные суммы нашего журнала не совпадают — проблема не в файле пользователя
        finflow_core::DbError::ChecksumMismatch { .. } => AppError::internal(error.to_string()),
    }
}

/// Заменяет базу приложения подготовленной копией. Пул `current` закрывается:
/// на Windows файл нельзя заменить, пока он открыт. Прежний файл на время замены
/// переименовывается и удаляется только после успеха — при ошибке переименования
/// база возвращается на место.
async fn commit_import(
    app_db: &Path,
    staged: &StagedImport,
    current: &sqlx::SqlitePool,
) -> Result<ImportOutcome, AppError> {
    current.close().await;
    // Сопутствующие файлы закрытой базы не должны встретиться новой базе:
    // чужой WAL, подхваченный при открытии, искажает её данные
    let _ = std::fs::remove_file(with_suffix(app_db, "-wal"));
    let _ = std::fs::remove_file(with_suffix(app_db, "-shm"));
    let old_path = with_suffix(app_db, ".import-old");
    let had_old = app_db.is_file();
    if had_old {
        std::fs::rename(app_db, &old_path)
            .map_err(|e| AppError::internal(format!("Не удалось подготовить замену базы: {e}")))?;
    }
    if let Err(error) = std::fs::rename(&staged.temp_path, app_db) {
        // Прежняя база возвращается на место; подготовленный файл удалит вызывающий код
        if had_old {
            let _ = std::fs::rename(&old_path, app_db);
        }
        return Err(AppError::internal(format!(
            "Не удалось заменить базу приложения: {error}"
        )));
    }
    if had_old {
        let _ = std::fs::remove_file(&old_path);
        let _ = std::fs::remove_file(with_suffix(&old_path, "-wal"));
        let _ = std::fs::remove_file(with_suffix(&old_path, "-shm"));
    }
    Ok(staged.outcome)
}

/// Ниже — тестовая база прежнего приложения. Она читает SQL прежних миграций из
/// `legacy/prisma/migrations`, которых нет в образе сервера, поэтому собирается только
/// для тестов (или с компонентой `test-support` — для тестов десктопа).
#[cfg(any(test, feature = "test-support"))]
const LEGACY_MIGRATIONS_BEFORE_AUTH: &[&str] = &[
    include_str!("../../../legacy/prisma/migrations/20261124000000_baseline/migration.sql"),
    include_str!("../../../legacy/prisma/migrations/20261124120000_ledger/migration.sql"),
];
#[cfg(any(test, feature = "test-support"))]
const LEGACY_MIGRATIONS_AFTER_AUTH: &[&str] = &[
    include_str!("../../../legacy/prisma/migrations/20261125100000_users_sessions/migration.sql"),
    include_str!("../../../legacy/prisma/migrations/20261125110000_data_ownership/migration.sql"),
];

/// Тестовая база прежнего приложения: SQL прежних миграций (`legacy/` — только чтение)
/// на временной базе, синтетические строки данных владельца `user-admin` и пароль в
/// прежнем формате `legacy$`. `prisma_journal` добавляет журнал `_prisma_migrations`,
/// как у базы, мигрированной Prisma; без него получается старый формат без журнала.
/// Только для тестов импорта (десктоп и этот модуль), как `enter_maintenance` —
/// для проверок сервера.
#[cfg(any(test, feature = "test-support"))]
#[doc(hidden)]
pub async fn legacy_test_database(
    path: &Path,
    prisma_journal: bool,
    password: &str,
) -> Result<(), AppError> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| AppError::internal(format!("Не удалось создать каталог теста: {e}")))?;
    }
    let options = sqlx::sqlite::SqliteConnectOptions::new()
        .filename(path)
        .create_if_missing(true);
    let mut conn = sqlx::SqliteConnection::connect_with(&options)
        .await
        .map_err(source_error)?;
    let result = build_legacy_database(&mut conn, prisma_journal, password).await;
    let _ = conn.close().await;
    result
}

#[cfg(any(test, feature = "test-support"))]
async fn build_legacy_database(
    conn: &mut sqlx::SqliteConnection,
    prisma_journal: bool,
    password: &str,
) -> Result<(), AppError> {
    for sql in LEGACY_MIGRATIONS_BEFORE_AUTH {
        sqlx::raw_sql(sql)
            .execute(&mut *conn)
            .await
            .map_err(source_error)?;
    }
    // Строка `Auth`, как её создаёт прежнее приложение: хеш пароля в прежнем формате,
    // имя пустое — миграция users_sessions даст владельцу имя `admin`
    // Префикс «legacy$» добавляет миграция users_sessions — в `Auth` хеш без него.
    let reversed: String = password.chars().rev().collect();
    let hash = base64::engine::general_purpose::STANDARD.encode(reversed.as_bytes());
    sqlx::query(
        "INSERT INTO Auth (id, passwordHash, userName, updatedAt) VALUES ('main', ?, '', ?)",
    )
    .bind(&hash)
    .bind(1_700_000_000_000i64)
    .execute(&mut *conn)
    .await
    .map_err(source_error)?;
    for sql in LEGACY_MIGRATIONS_AFTER_AUTH {
        sqlx::raw_sql(sql)
            .execute(&mut *conn)
            .await
            .map_err(source_error)?;
    }
    // Данные владельца: категория, счёт с остатком и одна операция (синтетика)
    sqlx::query(
        "INSERT INTO Category (id, name, type, icon, color, userId) \
         VALUES ('cat-old', 'Прежняя категория', 'expense', 'ShoppingCart', '#123456', 'user-admin')",
    )
    .execute(&mut *conn)
    .await
    .map_err(source_error)?;
    sqlx::query(
        "INSERT INTO Account (id, name, type, balance, currency, color, excludeFromBalance, \
         creditLimit, interestRate, gracePeriodDays, paymentDueDay, minimumPayment, \
         createdAt, updatedAt, userId) \
         VALUES ('acc-old', 'Прежний счёт', 'cash', 1250.5, 'RUB', '#123456', 0, \
         NULL, NULL, NULL, NULL, NULL, ?, ?, 'user-admin')",
    )
    .bind(1_700_000_000_000i64)
    .bind(1_700_000_000_000i64)
    .execute(&mut *conn)
    .await
    .map_err(source_error)?;
    sqlx::query(
        "INSERT INTO \"Transaction\" (id, type, amount, description, categoryId, accountId, \
         toAccountId, date, createdAt, updatedAt, userId) \
         VALUES ('trx-old', 'expense', 100.0, 'Прежняя операция', 'cat-old', 'acc-old', \
         NULL, ?, ?, ?, 'user-admin')",
    )
    .bind(1_700_000_000_000i64)
    .bind(1_700_000_000_000i64)
    .bind(1_700_000_000_000i64)
    .execute(&mut *conn)
    .await
    .map_err(source_error)?;
    if prisma_journal {
        sqlx::raw_sql(
            "CREATE TABLE _prisma_migrations (id TEXT PRIMARY KEY, checksum TEXT NOT NULL, \
             finished_at TEXT, migration_name TEXT NOT NULL, started_at TEXT NOT NULL, \
             applied_steps_count INTEGER NOT NULL, rolled_back_at TEXT);",
        )
        .execute(&mut *conn)
        .await
        .map_err(source_error)?;
        for name in [
            "20261124000000_baseline",
            "20261124120000_ledger",
            "20261125100000_users_sessions",
            "20261125110000_data_ownership",
        ] {
            sqlx::query(
                "INSERT INTO _prisma_migrations (id, checksum, finished_at, migration_name, \
                 started_at, applied_steps_count) VALUES (?, 'x', '2026-11-25 00:00:00', ?, \
                 '2026-11-25 00:00:00', 1)",
            )
            .bind(format!("{name}-id"))
            .bind(name)
            .execute(&mut *conn)
            .await
            .map_err(source_error)?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ctx::Ctx;

    /// Свежий каталог во временном каталоге системы (убирается scripts\test).
    fn temp_dir() -> PathBuf {
        static SEQUENCE: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
        let sequence = SEQUENCE.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        let dir = std::env::temp_dir().join(format!(
            "finflow-import-test-{}-{sequence}",
            std::process::id()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    /// Контрольная сумма файла: исходник импорта не должен измениться.
    fn checksum(path: &Path) -> String {
        let bytes = std::fs::read(path).unwrap();
        use sha2::Digest as _;
        sha2::Sha256::digest(&bytes)
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect()
    }

    async fn count(pool: &sqlx::SqlitePool, sql: &str) -> i64 {
        let (count,): (i64,) = sqlx::query_as(sql).fetch_one(pool).await.unwrap();
        count
    }

    /// Убирает временный каталог (на Windows каталог с открытым файлом не удаляется).
    async fn cleanup(pools: Vec<sqlx::SqlitePool>, dir: PathBuf) {
        for pool in pools {
            pool.close().await;
        }
        let _ = std::fs::remove_dir_all(dir);
    }

    #[tokio::test]
    async fn imports_prisma_journaled_database() {
        let dir = temp_dir();
        let db_path = dir.join("finflow.db");
        let (pool, _) = finflow_core::open_and_migrate(&db_path).await.unwrap();
        let source = dir.join("custom.db");
        legacy_test_database(&source, true, "прежний-пароль")
            .await
            .unwrap();
        let source_before = checksum(&source);

        let outcome = import_legacy_database(&db_path, &pool, &source)
            .await
            .unwrap();
        assert_eq!(
            outcome,
            ImportOutcome {
                users: 1,
                accounts: 1,
                transactions: 1,
            }
        );
        assert_eq!(checksum(&source), source_before, "исходный файл не изменён");

        // Заменённая база открывается без применения миграций и согласована:
        // журнал построен, остатки совпадают с журналом
        let (new_pool, report) = finflow_core::open_and_migrate(&db_path).await.unwrap();
        assert!(report.applied.is_empty() && report.adopted.is_empty());
        assert_eq!(count(&new_pool, "SELECT count(*) FROM User").await, 1);
        assert_eq!(count(&new_pool, "SELECT count(*) FROM Account").await, 1);
        assert_eq!(
            count(&new_pool, "SELECT count(*) FROM \"Transaction\"").await,
            1
        );
        let (entries,): (i64,) =
            sqlx::query_as("SELECT count(*) FROM Entry WHERE userId = 'user-admin'")
                .fetch_one(&new_pool)
                .await
                .unwrap();
        assert!(entries > 0, "журнал построен");
        startup_check(&new_pool).await.unwrap();

        // Вход под учётной записью прежней версии: прежний хеш пароля принят
        let login = auth::login(
            &Ctx::new(new_pool.clone()),
            Some("admin"),
            Some("прежний-пароль"),
        )
        .await
        .unwrap();
        assert_eq!(login.user["name"], "admin");
        cleanup(vec![pool, new_pool], dir).await;
    }

    #[tokio::test]
    async fn imports_legacy_database_without_journal() {
        let dir = temp_dir();
        let db_path = dir.join("finflow.db");
        let (pool, _) = finflow_core::open_and_migrate(&db_path).await.unwrap();
        let source = dir.join("custom.db");
        legacy_test_database(&source, false, "другой-пароль")
            .await
            .unwrap();
        let source_before = checksum(&source);

        let outcome = import_legacy_database(&db_path, &pool, &source)
            .await
            .unwrap();
        assert_eq!(outcome.users, 1);
        assert_eq!(outcome.accounts, 1);
        assert_eq!(checksum(&source), source_before);

        // Старый формат принят: журнал построен, целостность чистая
        let (new_pool, _) = finflow_core::open_and_migrate(&db_path).await.unwrap();
        let (entries,): (i64,) =
            sqlx::query_as("SELECT count(*) FROM Entry WHERE userId = 'user-admin'")
                .fetch_one(&new_pool)
                .await
                .unwrap();
        assert!(entries > 0, "журнал построен");
        startup_check(&new_pool).await.unwrap();
        // Вводный остаток объясняет разницу: остаток счёта сохранён
        let (balance,): (f64,) = sqlx::query_as("SELECT balance FROM Account WHERE id = 'acc-old'")
            .fetch_one(&new_pool)
            .await
            .unwrap();
        assert_eq!(balance, 1250.5);
        cleanup(vec![pool, new_pool], dir).await;
    }

    #[tokio::test]
    async fn rejects_file_of_other_schema_and_keeps_base_untouched() {
        let dir = temp_dir();
        let db_path = dir.join("finflow.db");
        let (pool, _) = finflow_core::open_and_migrate(&db_path).await.unwrap();
        let base_before = checksum(&db_path);
        // SQLite-файл без таблиц прежнего приложения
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

        let error = import_legacy_database(&db_path, &pool, &source)
            .await
            .unwrap_err();
        assert_eq!(error.status, 400);
        assert!(
            error.message.contains("нет таблиц прежнего приложения"),
            "{}",
            error.message
        );
        // База приложения не менялась
        assert_eq!(checksum(&db_path), base_before);
        assert_eq!(auth::user_count(&pool).await.unwrap(), 0);
        cleanup(vec![pool], dir).await;
    }

    #[tokio::test]
    async fn rejects_garbage_and_truncated_file() {
        let dir = temp_dir();
        let db_path = dir.join("finflow.db");
        let (pool, _) = finflow_core::open_and_migrate(&db_path).await.unwrap();
        let base_before = checksum(&db_path);

        // Не SQLite вовсе
        let garbage = dir.join("мусор.db");
        std::fs::write(&garbage, "это точно не база данных").unwrap();
        let error = import_legacy_database(&db_path, &pool, &garbage)
            .await
            .unwrap_err();
        assert_eq!(error.status, 400, "{}", error.message);

        // Обрезанный файл прежней базы: заголовок цел, содержимое оборвано
        let truncated = dir.join("обрезанная.db");
        legacy_test_database(&truncated, true, "пароль-пароль")
            .await
            .unwrap();
        let bytes = std::fs::read(&truncated).unwrap();
        std::fs::write(&truncated, &bytes[..bytes.len() / 2]).unwrap();
        let error = import_legacy_database(&db_path, &pool, &truncated)
            .await
            .unwrap_err();
        assert_eq!(error.status, 400, "{}", error.message);

        assert_eq!(checksum(&db_path), base_before);
        assert_eq!(auth::user_count(&pool).await.unwrap(), 0);
        cleanup(vec![pool], dir).await;
    }

    #[tokio::test]
    async fn rejects_when_user_already_exists() {
        let dir = temp_dir();
        let db_path = dir.join("finflow.db");
        let (pool, _) = finflow_core::open_and_migrate(&db_path).await.unwrap();
        let base_before = checksum(&db_path);
        let outcome = auth::register(
            &Ctx::new(pool.clone()),
            Some("admin"),
            Some("пароль-пароль"),
        )
        .await
        .unwrap();
        drop(outcome);
        let source = dir.join("custom.db");
        legacy_test_database(&source, true, "прежний-пароль")
            .await
            .unwrap();

        let error = import_legacy_database(&db_path, &pool, &source)
            .await
            .unwrap_err();
        assert_eq!(error.status, 409);
        assert_eq!(
            error.message,
            "Импорт возможен только до создания первой учётной записи"
        );
        assert_eq!(checksum(&db_path), base_before);
        cleanup(vec![pool], dir).await;
    }
}
