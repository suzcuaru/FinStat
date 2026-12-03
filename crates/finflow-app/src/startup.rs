//! Проверка целостности журнала перед запуском. Одна и та же для сервера (`serve`) и десктопа:
//! несходящиеся записи журнала и расхождения остатков прерывают запуск, база не меняется
//! (`docs/01-architecture.md`, раздел 10). Подсказка в тексте — команда `finflow-server check`:
//! она показывает подробности по любой базе, включая базу десктопа.

use sqlx::SqlitePool;

use crate::AppError;

/// Проверяет журнал всех пользователей и остатки счетов. `Err` — запускать приложение нельзя.
pub async fn startup_check(pool: &SqlitePool) -> Result<(), AppError> {
    let mut conn = pool
        .acquire()
        .await
        .map_err(|e| AppError::internal(e.to_string()))?;
    let integrity = finflow_core::ledger_integrity(&mut conn, None)
        .await
        .map_err(|e| AppError::internal(e.to_string()))?;
    if integrity.unbalanced_entries > 0 {
        return Err(AppError::internal(format!(
            "Журнал проводок не сходится: записей с несходящейся суммой: {}. \
             Запуск прерван, база не изменена. Выполните «finflow-server check» \
             и при необходимости восстановите базу из копии.",
            integrity.unbalanced_entries
        )));
    }
    if !integrity.mismatches.is_empty() {
        return Err(AppError::internal(format!(
            "Остатки счетов не совпадают с журналом: счетов с расхождением: {}. \
             Запуск прерван, база не изменена. Выполните «finflow-server check» \
             и при необходимости восстановите базу из копии.",
            integrity.mismatches.len()
        )));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Свежий каталог во временном каталоге системы (убирается scripts\test).
    fn temp_dir() -> std::path::PathBuf {
        static SEQUENCE: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
        let sequence = SEQUENCE.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        std::env::temp_dir().join(format!(
            "finflow-startup-test-{}-{sequence}",
            std::process::id()
        ))
    }

    #[tokio::test]
    async fn empty_base_passes_and_broken_balance_blocks_startup() {
        let dir = temp_dir();
        std::fs::create_dir_all(&dir).unwrap();
        let (pool, _) = finflow_core::open_and_migrate(&dir.join("t.db"))
            .await
            .unwrap();

        // Пустая база после миграций: проверка проходит
        startup_check(&pool).await.unwrap();

        // Расхождение хранимого остатка с журналом — запуск невозможен
        sqlx::query("INSERT INTO User (id, name, passwordHash, role, onboardingCompleted, aiEnabled, transactionPeriod, aiProviders, activeAiProvider, createdAt, updatedAt) VALUES ('usr-1', 'u', 'хеш', 'admin', 0, 0, 'this-month', '[]', '', 0, 0)")
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query("INSERT INTO Account (id, userId, name, type, balance, currency, color, excludeFromBalance, createdAt, updatedAt) VALUES ('acc-1', 'usr-1', 'Счёт', 'cash', 100, 'RUB', '#000000', 0, 0, 0)")
            .execute(&pool)
            .await
            .unwrap();
        let error = startup_check(&pool).await.unwrap_err();
        assert_eq!(error.status, 500);
        assert!(
            error.message.contains("счетов с расхождением: 1"),
            "{}",
            error.message
        );
        assert!(error.message.contains("finflow-server check"));
        // На Windows каталог с открытым файлом базы не удаляется — пул закрывается
        pool.close().await;
        let _ = std::fs::remove_dir_all(&dir);
    }
}
