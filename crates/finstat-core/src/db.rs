//! Подключение к SQLite и миграции. Схема — `docs/02-data-model.md`.

use std::path::Path;
use std::time::Duration;

use sha2::{Digest, Sha256};
use sqlx::sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions, SqliteSynchronous};
use sqlx::{Connection, Row, SqliteConnection, SqlitePool};

/// Исходная миграция прежнего приложения: схему, которую она создаёт, имеет база старого формата.
pub const BASELINE_MIGRATION: &str = "20261124000000_baseline";

/// Миграции в порядке применения. Первые четыре — прежние, без изменений; далее — новые.
const MIGRATIONS: &[(&str, &str)] = &[
    (
        BASELINE_MIGRATION,
        include_str!("../../../migrations/20261124000000_baseline/migration.sql"),
    ),
    (
        "20261124120000_ledger",
        include_str!("../../../migrations/20261124120000_ledger/migration.sql"),
    ),
    (
        "20261125100000_users_sessions",
        include_str!("../../../migrations/20261125100000_users_sessions/migration.sql"),
    ),
    (
        "20261125110000_data_ownership",
        include_str!("../../../migrations/20261125110000_data_ownership/migration.sql"),
    ),
    (
        "20261130120000_sync_and_receipts",
        include_str!("../../../migrations/20261130120000_sync_and_receipts/migration.sql"),
    ),
];

/// Ошибка базы или миграции. Текст на русском.
#[derive(Debug, thiserror::Error)]
pub enum DbError {
    #[error("База данных: {0}")]
    Sqlite(#[from] sqlx::Error),
    #[error("Миграция {name} уже применена в другом виде: контрольная сумма не совпадает")]
    ChecksumMismatch { name: String },
    #[error("База старого формата не совпадает с исходной схемой: {0}. Миграции не применялись")]
    LegacySchema(String),
    #[error("Ошибка ввода-вывода: {0}")]
    Io(#[from] std::io::Error),
}

/// Открывает (и при необходимости создаёт) базу и применяет миграции.
pub async fn open_and_migrate(path: &Path) -> Result<(SqlitePool, MigrationReport), DbError> {
    let pool = connect(path).await?;
    let report = migrate(&pool).await?;
    Ok((pool, report))
}

/// Подключение: внешние ключи включены, WAL, заданное время ожидания блокировки.
/// Один писатель: пул из одного соединения — для личных данных этого достаточно.
///
/// Перед открытием выполняется перенос старых файлов базы (совместимость R5-5):
/// если `finstat.db` нет, а рядом есть `finflow.db` — переименовываются вместе
/// все файлы базы (и WAL/SHM); иначе база без своего журнала WAL потеряет
/// последние операции.
pub async fn connect(path: &Path) -> Result<SqlitePool, DbError> {
    migrate_legacy_db_files(path)?;
    let options = SqliteConnectOptions::new()
        .filename(path)
        .create_if_missing(true)
        .foreign_keys(true)
        .journal_mode(SqliteJournalMode::Wal)
        .synchronous(SqliteSynchronous::Normal)
        .busy_timeout(Duration::from_secs(10));
    let pool = SqlitePoolOptions::new()
        .max_connections(1)
        .connect_with(options)
        .await?;
    Ok(pool)
}

/// Перенос файлов базы прежнего приложения: `finflow.db`(+`-wal`/`-shm`) →
/// `finstat.db`(+`-wal`/`-shm`) вместе, если новой базы нет, а старая есть.
/// Раздельно переименовывать нельзя. Ошибка ввода-вывода — ошибка открытия.
pub fn migrate_legacy_db_files(path: &Path) -> Result<(), DbError> {
    let Some(dir) = path.parent() else {
        return Ok(());
    };
    if path.exists() || !dir.join("finflow.db").exists() {
        return Ok(());
    }
    for suffix in ["", "-wal", "-shm"] {
        let from = dir.join(format!("finflow.db{suffix}"));
        let to = dir.join(format!("finstat.db{suffix}"));
        if from.exists() {
            std::fs::rename(&from, &to).map_err(DbError::Io)?;
        }
    }
    Ok(())
}

/// Результат применения миграций.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct MigrationReport {
    /// Имена миграций, применённых в этом запуске.
    pub applied: Vec<String>,
    /// Миграции, признанные применёнными по журналу Prisma.
    pub adopted: Vec<String>,
    /// База старого формата без журнала миграций: исходная схема совпала с базовой миграцией,
    /// и та признана применённой без выполнения.
    pub legacy_adopted: bool,
}

fn checksum(sql: &str) -> String {
    let digest = Sha256::digest(sql.as_bytes());
    digest.iter().map(|b| format!("{b:02x}")).collect()
}

/// Применяет миграции, которых нет в `_finstat_migrations`.
///
/// Прежняя база мигрировалась Prisma: если в `_prisma_migrations` миграция отмечена как завершённая,
/// она вносится в журнал без повторного выполнения. База старого формата без журналов принимается,
/// если её исходная схема совпадает с базовой миграцией (`legacy_schema_matches`).
pub async fn migrate(pool: &SqlitePool) -> Result<MigrationReport, DbError> {
    // Совместимость R5-5: старый журнал переименовывается в новый до чтения.
    rename_legacy_journal(pool).await?;
    sqlx::query(
        "CREATE TABLE IF NOT EXISTS _finstat_migrations (
            name TEXT PRIMARY KEY,
            checksum TEXT NOT NULL,
            applied_at TEXT NOT NULL
        )",
    )
    .execute(pool)
    .await?;

    let prisma_rows: Vec<(String, String)> = sqlx::query(
        "SELECT migration_name, checksum FROM _prisma_migrations \
         WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL",
    )
    .fetch_all(pool)
    .await
    .unwrap_or_default()
    .into_iter()
    .map(|row| (row.get(0), row.get::<String, _>(1)))
    .collect();

    let mut recorded: Vec<(String, String)> =
        sqlx::query("SELECT name, checksum FROM _finstat_migrations ORDER BY name")
            .fetch_all(pool)
            .await?
            .into_iter()
            .map(|row| (row.get(0), row.get(1)))
            .collect();

    let mut report = MigrationReport::default();

    // База старого формата без журнала миграций: есть таблицы прежнего приложения, но нет ни одного журнала.
    // Выполнять уже применённые миграции нельзя — таблицы есть; они вносятся в журнал, если исходная схема
    // совпала с одной из схем прежнего приложения (`legacy_adoption`).
    if recorded.is_empty() && prisma_rows.is_empty() {
        let adopt = legacy_adoption(pool).await?;
        if adopt > 0 {
            for (name, sql) in MIGRATIONS.iter().take(adopt) {
                let sum = checksum(sql);
                record(pool, name, &sum).await?;
                recorded.push(((*name).to_owned(), sum.clone()));
                report.adopted.push((*name).to_owned());
            }
            report.legacy_adopted = true;
        }
    }

    for (name, sql) in MIGRATIONS {
        let sum = checksum(sql);
        if let Some((_, recorded_sum)) = recorded.iter().find(|(n, _)| n == name) {
            if *recorded_sum != sum {
                return Err(DbError::ChecksumMismatch {
                    name: (*name).to_owned(),
                });
            }
            continue;
        }
        if prisma_rows.iter().any(|(n, _)| n == name) {
            record(pool, name, &sum).await?;
            report.adopted.push((*name).to_owned());
            continue;
        }
        // Без транзакции: миграции переключают PRAGMA foreign_keys, что внутри транзакции не действует.
        sqlx::raw_sql(sql)
            .execute(pool.acquire().await?.as_mut())
            .await?;
        record(pool, name, &sum).await?;
        report.applied.push((*name).to_owned());
    }

    Ok(report)
}

/// Число миграций прежнего приложения в начале `MIGRATIONS`; остальные — новые.
const LEGACY_MIGRATIONS: usize = 4;

/// База старого формата без журнала миграций. Таких две:
/// — доведённая только до исходной схемы (`legacy/deploy/entrypoint.sh` считал базовую миграцию
///   применённой и выполнял остальные);
/// — созданная `prisma db push` по итоговой схеме прежнего приложения: все миграции в ней уже есть.
///
/// Схема базы сверяется со схемой после первой миграции, затем — после всех прежних (обе строятся
/// в памяти): каждая таблица и каждый столбец должны быть в базе. Возвращает число миграций, которые
/// нужно внести в журнал без выполнения. `Ok(0)` — таблиц прежнего приложения нет (новая база).
/// Ни с одной схемой не совпало — ошибка с перечнем недостающего; база к этому моменту не изменена.
async fn legacy_adoption(pool: &SqlitePool) -> Result<usize, DbError> {
    let baseline = legacy_schema_missing(pool, 1).await?;
    let Some(baseline) = baseline else {
        return Ok(0);
    };
    if baseline.is_empty() {
        return Ok(1);
    }
    let full = legacy_schema_missing(pool, LEGACY_MIGRATIONS)
        .await?
        .unwrap_or_default();
    if full.is_empty() {
        return Ok(LEGACY_MIGRATIONS);
    }
    let missing = if full.len() < baseline.len() {
        full
    } else {
        baseline
    };
    Err(DbError::LegacySchema(missing.join(", ")))
}

/// Что отсутствует в базе по сравнению со схемой после первых `migrations` миграций.
/// `None` — в базе нет ни одной таблицы этой схемы.
async fn legacy_schema_missing(
    pool: &SqlitePool,
    migrations: usize,
) -> Result<Option<Vec<String>>, DbError> {
    let mut memory = SqliteConnection::connect("sqlite::memory:").await?;
    for (_, sql) in MIGRATIONS.iter().take(migrations) {
        sqlx::raw_sql(sql).execute(&mut memory).await?;
    }
    let tables: Vec<String> =
        sqlx::query("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
            .fetch_all(&mut memory)
            .await?
            .into_iter()
            .map(|row| row.get(0))
            .collect();

    let mut present = 0;
    let mut missing = Vec::new();
    for table in &tables {
        let columns: Vec<String> = sqlx::query("SELECT name FROM pragma_table_info(?)")
            .bind(table)
            .fetch_all(pool)
            .await?
            .into_iter()
            .map(|row| row.get(0))
            .collect();
        if columns.is_empty() {
            missing.push(format!("таблица {table}"));
            continue;
        }
        present += 1;
        let expected: Vec<String> = sqlx::query("SELECT name FROM pragma_table_info(?)")
            .bind(table)
            .fetch_all(&mut memory)
            .await?
            .into_iter()
            .map(|row| row.get(0))
            .collect();
        for column in expected {
            if !columns.contains(&column) {
                missing.push(format!("столбец {table}.{column}"));
            }
        }
    }
    Ok(if present == 0 { None } else { Some(missing) })
}

/// Совместимость R5-5: журнал миграций прежнего приложения `_finflow_migrations`
/// переименовывается в `_finstat_migrations`, если старая таблица есть, а новой нет.
/// Контрольные суммы и файлы миграций не меняются.
async fn rename_legacy_journal(pool: &SqlitePool) -> Result<(), DbError> {
    let has_new: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM sqlite_master WHERE type = 'table' AND name = '_finstat_migrations'",
    )
    .fetch_one(pool)
    .await?;
    if has_new > 0 {
        return Ok(());
    }
    let has_old: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM sqlite_master WHERE type = 'table' AND name = '_finflow_migrations'",
    )
    .fetch_one(pool)
    .await?;
    if has_old == 0 {
        return Ok(());
    }
    sqlx::query("ALTER TABLE _finflow_migrations RENAME TO _finstat_migrations")
        .execute(pool)
        .await?;
    Ok(())
}

async fn record(pool: &SqlitePool, name: &str, sum: &str) -> Result<(), DbError> {
    let now = now_iso();
    sqlx::query("INSERT INTO _finstat_migrations (name, checksum, applied_at) VALUES (?, ?, ?)")
        .bind(name)
        .bind(sum)
        .bind(now)
        .execute(pool)
        .await?;
    Ok(())
}

/// Текущее время UTC в формате ISO-8601 без внешних зависимостей.
pub(crate) fn now_iso() -> String {
    let secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let (y, mo, d, h, mi, s) = civil_from_unix(secs);
    format!("{y:04}-{mo:02}-{d:02}T{h:02}:{mi:02}:{s:02}Z")
}

fn civil_from_unix(secs: u64) -> (i64, u32, u32, u32, u32, u32) {
    let days = (secs / 86_400) as i64;
    let rem = secs % 86_400;
    let (h, mi, s) = (
        (rem / 3600) as u32,
        ((rem % 3600) / 60) as u32,
        (rem % 60) as u32,
    );
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let m = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    let y = if m <= 2 { y + 1 } else { y };
    (y, m, d, h, mi, s)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_db(tag: &str) -> std::path::PathBuf {
        let dir =
            std::env::temp_dir().join(format!("finstat-core-test-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir.join("test.db")
    }

    fn cleanup(path: &std::path::Path) {
        for suffix in ["", "-wal", "-shm"] {
            let _ = std::fs::remove_file(format!("{}{suffix}", path.display()));
        }
        let _ = std::fs::remove_dir_all(path.parent().unwrap());
    }

    #[tokio::test]
    async fn fresh_database_gets_all_migrations() {
        let path = temp_db("fresh");
        let (pool, report) = open_and_migrate(&path).await.unwrap();
        assert_eq!(report.applied.len(), MIGRATIONS.len());
        assert!(report.adopted.is_empty());
        let tables: i64 = sqlx::query(
            "SELECT count(*) FROM sqlite_master WHERE type = 'table' AND name = 'Entry'",
        )
        .fetch_one(&pool)
        .await
        .unwrap()
        .get(0);
        assert_eq!(tables, 1);
        cleanup(&path);
    }

    #[tokio::test]
    async fn second_run_applies_nothing() {
        let path = temp_db("twice");
        let (pool, _) = open_and_migrate(&path).await.unwrap();
        let report = migrate(&pool).await.unwrap();
        assert!(report.applied.is_empty());
        assert!(report.adopted.is_empty());
        cleanup(&path);
    }

    #[tokio::test]
    async fn prisma_migrated_database_is_adopted_without_reapplying() {
        let path = temp_db("prisma");
        let (pool, _) = open_and_migrate(&path).await.unwrap();
        // Имитируем прежнюю базу: журнал Prisma есть, нашего журнала нет.
        let names: Vec<String> = MIGRATIONS.iter().map(|(n, _)| format!("'{}'", n)).collect();
        let rows: Vec<String> = names
            .iter()
            .map(|n| format!("({n}, 'x', '2026-11-25T00:00:00', {n}, '2026-11-25T00:00:00', 1)"))
            .collect();
        sqlx::raw_sql(&format!(
            "DROP TABLE _finstat_migrations;
             CREATE TABLE _prisma_migrations (id TEXT PRIMARY KEY, checksum TEXT NOT NULL,
                 finished_at TEXT, migration_name TEXT NOT NULL, started_at TEXT NOT NULL,
                 applied_steps_count INTEGER NOT NULL, rolled_back_at TEXT);
             INSERT INTO _prisma_migrations (id, checksum, finished_at, migration_name, started_at, applied_steps_count) VALUES {};",
            rows.join(", ")))
        .execute(&pool)
        .await
        .unwrap();
        let report = migrate(&pool).await.unwrap();
        assert_eq!(report.adopted.len(), MIGRATIONS.len());
        assert!(report.applied.is_empty());
        // Таблицы на месте и не пересозданы.
        let users: i64 = sqlx::query("SELECT count(*) FROM User")
            .fetch_one(&pool)
            .await
            .unwrap()
            .get(0);
        assert_eq!(users, 0);
        cleanup(&path);
    }

    #[tokio::test]
    async fn legacy_database_without_journal_is_adopted() {
        let path = temp_db("legacy");
        let pool = connect(&path).await.unwrap();
        // База прежнего приложения без журнала миграций: только исходная схема
        sqlx::raw_sql(MIGRATIONS[0].1).execute(&pool).await.unwrap();
        let report = migrate(&pool).await.unwrap();
        assert!(report.legacy_adopted);
        assert_eq!(report.adopted, vec![BASELINE_MIGRATION.to_owned()]);
        assert_eq!(report.applied.len(), MIGRATIONS.len() - 1);
        let entries: i64 = sqlx::query(
            "SELECT count(*) FROM sqlite_master WHERE type = 'table' AND name = 'Entry'",
        )
        .fetch_one(&pool)
        .await
        .unwrap()
        .get(0);
        assert_eq!(entries, 1);
        // Повторный запуск ничего не применяет и базу не считает старым форматом
        let again = migrate(&pool).await.unwrap();
        assert!(!again.legacy_adopted);
        assert!(again.applied.is_empty() && again.adopted.is_empty());
        cleanup(&path);
    }

    /// База, созданная `prisma db push` по итоговой схеме прежнего приложения: все прежние миграции
    /// в ней уже выполнены, журнала нет (таблицы `Auth` больше нет).
    #[tokio::test]
    async fn legacy_database_at_final_schema_without_journal_is_adopted() {
        let path = temp_db("legacy-final");
        let pool = connect(&path).await.unwrap();
        for (_, sql) in MIGRATIONS.iter().take(LEGACY_MIGRATIONS) {
            sqlx::raw_sql(sql).execute(&pool).await.unwrap();
        }
        let report = migrate(&pool).await.unwrap();
        assert!(report.legacy_adopted);
        assert_eq!(report.adopted.len(), LEGACY_MIGRATIONS);
        assert_eq!(report.applied.len(), MIGRATIONS.len() - LEGACY_MIGRATIONS);
        // Повторный запуск ничего не применяет
        let again = migrate(&pool).await.unwrap();
        assert!(!again.legacy_adopted);
        assert!(again.applied.is_empty() && again.adopted.is_empty());
        cleanup(&path);
    }

    #[tokio::test]
    async fn legacy_database_with_other_schema_is_rejected() {
        let path = temp_db("legacy-other");
        let pool = connect(&path).await.unwrap();
        // Таблицы прежнего приложения есть, но схема другая; журналов нет
        sqlx::raw_sql(
            "CREATE TABLE Account (id TEXT PRIMARY KEY);
             CREATE TABLE \"Transaction\" (id TEXT PRIMARY KEY);",
        )
        .execute(&pool)
        .await
        .unwrap();
        let error = migrate(&pool).await.unwrap_err();
        let text = error.to_string();
        assert!(
            text.starts_with("База старого формата не совпадает с исходной схемой"),
            "{text}"
        );
        assert!(text.contains("таблица Auth"), "{text}");
        assert!(text.contains("столбец Account.name"), "{text}");
        // Ничего не применено и в журнал ничего не записано
        let recorded: i64 = sqlx::query("SELECT count(*) FROM _finstat_migrations")
            .fetch_one(&pool)
            .await
            .unwrap()
            .get(0);
        assert_eq!(recorded, 0);
        let entries: i64 = sqlx::query(
            "SELECT count(*) FROM sqlite_master WHERE type = 'table' AND name = 'Entry'",
        )
        .fetch_one(&pool)
        .await
        .unwrap()
        .get(0);
        assert_eq!(entries, 0);
        cleanup(&path);
    }

    /// Совместимость R5-5: файлы базы прежнего приложения переименовываются
    /// вместе (и WAL/SHM), если новой базы нет, а старая есть.
    #[test]
    fn legacy_db_files_are_renamed_together() {
        let dir =
            std::env::temp_dir().join(format!("finstat-core-test-trio-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("finflow.db"), b"x").unwrap();
        std::fs::write(dir.join("finflow.db-wal"), b"w").unwrap();
        std::fs::write(dir.join("finflow.db-shm"), b"s").unwrap();
        let target = dir.join("finstat.db");
        migrate_legacy_db_files(&target).unwrap();
        assert!(target.exists());
        assert!(dir.join("finstat.db-wal").exists());
        assert!(dir.join("finstat.db-shm").exists());
        assert!(!dir.join("finflow.db").exists());
        // Повторный вызов ничего не делает
        migrate_legacy_db_files(&target).unwrap();
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Совместимость R5-5: журнал `_finflow_migrations` переименовывается в
    /// `_finstat_migrations` до чтения; записи сохраняются.
    #[tokio::test]
    async fn legacy_migration_journal_is_renamed() {
        let path = temp_db("journal");
        let pool = connect(&path).await.unwrap();
        // База прежнего приложения: исходная схема + старый журнал с её записью
        sqlx::raw_sql(MIGRATIONS[0].1).execute(&pool).await.unwrap();
        let sum = checksum(MIGRATIONS[0].1);
        sqlx::raw_sql(&format!(
            "CREATE TABLE _finflow_migrations (name TEXT PRIMARY KEY, checksum TEXT NOT NULL, applied_at TEXT NOT NULL);
             INSERT INTO _finflow_migrations (name, checksum, applied_at) VALUES ('{}', '{}', '2026-11-24T00:00:00Z');",
            MIGRATIONS[0].0,
            sum
        ))
        .execute(&pool)
        .await
        .unwrap();
        let report = migrate(&pool).await.unwrap();
        assert!(report.adopted.is_empty());
        assert_eq!(report.applied.len(), MIGRATIONS.len() - 1);
        // Запись старого журнала перенесена в новый и сохранена
        let baseline: i64 =
            sqlx::query_scalar("SELECT count(*) FROM _finstat_migrations WHERE name = ?")
                .bind(MIGRATIONS[0].0)
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(baseline, 1);
        let old: i64 = sqlx::query_scalar(
            "SELECT count(*) FROM sqlite_master WHERE type = 'table' AND name = '_finflow_migrations'",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(old, 0);
        cleanup(&path);
    }

    #[test]
    fn civil_date_matches_known_values() {
        assert_eq!(civil_from_unix(0), (1970, 1, 1, 0, 0, 0));
        assert_eq!(civil_from_unix(951_827_696), (2000, 2, 29, 12, 34, 56));
    }
}
