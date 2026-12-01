//! Подключение к SQLite и миграции. Схема — `docs/02-data-model.md`.

use std::path::Path;
use std::time::Duration;

use sha2::{Digest, Sha256};
use sqlx::sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions, SqliteSynchronous};
use sqlx::{Row, SqlitePool};

/// Миграции в порядке применения. Первые четыре — прежние, без изменений; далее — новые.
const MIGRATIONS: &[(&str, &str)] = &[
    (
        "20261124000000_baseline",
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
pub async fn connect(path: &Path) -> Result<SqlitePool, DbError> {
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

/// Результат применения миграций.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct MigrationReport {
    /// Имена миграций, применённых в этом запуске.
    pub applied: Vec<String>,
    /// Миграции, признанные применёнными по журналу Prisma.
    pub adopted: Vec<String>,
}

fn checksum(sql: &str) -> String {
    let digest = Sha256::digest(sql.as_bytes());
    digest.iter().map(|b| format!("{b:02x}")).collect()
}

/// Применяет миграции, которых нет в `_finflow_migrations`.
///
/// Прежняя база мигрировалась Prisma: если в `_prisma_migrations` миграция отмечена как завершённая,
/// она вносится в журнал без повторного выполнения.
pub async fn migrate(pool: &SqlitePool) -> Result<MigrationReport, DbError> {
    sqlx::query(
        "CREATE TABLE IF NOT EXISTS _finflow_migrations (
            name TEXT PRIMARY KEY,
            checksum TEXT NOT NULL,
            applied_at TEXT NOT NULL
        )",
    )
    .execute(pool)
    .await?;

    let mut report = MigrationReport::default();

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

    let recorded: Vec<(String, String)> =
        sqlx::query("SELECT name, checksum FROM _finflow_migrations ORDER BY name")
            .fetch_all(pool)
            .await?
            .into_iter()
            .map(|row| (row.get(0), row.get(1)))
            .collect();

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

async fn record(pool: &SqlitePool, name: &str, sum: &str) -> Result<(), DbError> {
    let now = now_iso();
    sqlx::query("INSERT INTO _finflow_migrations (name, checksum, applied_at) VALUES (?, ?, ?)")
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
            std::env::temp_dir().join(format!("finflow-core-test-{tag}-{}", std::process::id()));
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
            "DROP TABLE _finflow_migrations;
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

    #[test]
    fn civil_date_matches_known_values() {
        assert_eq!(civil_from_unix(0), (1970, 1, 1, 0, 0, 0));
        assert_eq!(civil_from_unix(951_827_696), (2000, 2, 29, 12, 34, 56));
    }
}
