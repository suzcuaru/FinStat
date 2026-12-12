//! Планировщик резервных копий внутри процесса сервера. Перенос `legacy/.../scheduler.ts`.
//!
//! Раз в минуту (первый такт — через 5 секунд после старта):
//! - проверяет расписание и создаёт плановую копию не более одного раза на дату и время
//!   (ключ прогона хранится в manifest.json);
//! - повторяет отправку на FTP копий в состоянии `pending`/`failed` (с паузой между попытками);
//! - чистит локальные копии по сроку хранения.
//!
//! Отключение: переменная окружения `FINSTAT_JOBS=0`.

use std::sync::atomic::Ordering;
use std::sync::Arc;
use std::time::Duration;

use sqlx::SqlitePool;

use super::schedule::{schedule_decision, should_retry_upload};
use super::settings;
use super::upload::{finish_creation, keep_days, upload_entry};
use super::{BackupStore, FtpStatus};
use crate::ctx::now_ms;
use crate::AppError;

const TICK_INTERVAL: Duration = Duration::from_secs(60);
const FIRST_TICK_DELAY: Duration = Duration::from_secs(5);

/// Записывает строки журнала планировщика (сервер выводит их в свой журнал).
pub type TickLog = Arc<dyn Fn(&str) + Send + Sync>;

/// Планировщик включён, если `FINSTAT_JOBS` не равен `0` (старая `FINFLOW_JOBS`
/// тоже принимается — см. `compat::env_var`).
pub fn jobs_enabled() -> bool {
    crate::compat::env_var("FINSTAT_JOBS").as_deref() != Some("0")
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct TickResult {
    pub scheduled_created: Option<String>,
    pub uploads_retried: usize,
    pub cleanup_deleted: usize,
    /// `maintenance` или `busy`, если такт пропущен.
    pub skipped: Option<&'static str>,
}

impl TickResult {
    fn skipped(reason: &'static str) -> Self {
        Self {
            skipped: Some(reason),
            ..Self::default()
        }
    }
}

/// Работает, пока живо возвращённое будущее; первый такт — через 5 секунд после старта.
pub async fn run(store: BackupStore, pool: SqlitePool, log: TickLog) {
    // Отправки, прерванные прошлым запуском процесса, — в `failed`, чтобы повтор их взял
    match store.recover_interrupted_uploads().await {
        Ok(0) => {}
        Ok(count) => log(&format!(
            "отправок прервано перезапуском и ждут повтора: {count}"
        )),
        Err(error) => log(&format!(
            "не удалось проверить прерванные отправки: {error}"
        )),
    }
    tokio::time::sleep(FIRST_TICK_DELAY).await;
    loop {
        match tick(&store, &pool).await {
            Ok(result) if result.skipped.is_none() => {
                log(&format!(
                    "такт: плановых {}, повторов отправки {}, удалено по сроку {}",
                    result.scheduled_created.as_deref().map(|_| 1).unwrap_or(0),
                    result.uploads_retried,
                    result.cleanup_deleted
                ));
            }
            Ok(_) => {}
            Err(error) => log(&format!("ошибка такта планировщика: {error}")),
        }
        tokio::time::sleep(TICK_INTERVAL).await;
    }
}

/// Один такт планировщика.
pub async fn tick(store: &BackupStore, pool: &SqlitePool) -> Result<TickResult, AppError> {
    if store.is_maintenance() {
        return Ok(TickResult::skipped("maintenance"));
    }
    if store.ticking.swap(true, Ordering::SeqCst) {
        return Ok(TickResult::skipped("busy"));
    }
    let result = tick_inner(store, pool).await;
    store.ticking.store(false, Ordering::SeqCst);
    result
}

async fn tick_inner(store: &BackupStore, pool: &SqlitePool) -> Result<TickResult, AppError> {
    let runtime = settings::load_runtime(pool, &store.secret()?).await?;
    let mut result = TickResult::default();

    // 1. Плановая копия: не более одного раза на дату и время (ключ прогона в manifest)
    let manifest = store.read_manifest().await;
    let decision = schedule_decision(
        now_ms(),
        &runtime.settings,
        manifest.last_scheduled_run.as_deref(),
    );
    if decision.fire {
        // Ручная копия или восстановление заняли очередь — ключ не отмечаем, вернёмся следующим тактом
        let Ok(_guard) = store.operation.try_lock() else {
            return Ok(TickResult::skipped("busy"));
        };
        // Отмечаем прогон до создания: даже долгая отправка не вызовет повторного запуска
        store
            .edit_manifest(|manifest| manifest.last_scheduled_run = Some(decision.run_key.clone()))
            .await?;
        match store.create_inner(pool, "scheduled").await {
            Ok(entry) => {
                drop(_guard);
                let id = entry.id.clone();
                finish_creation(store, &runtime, entry).await?;
                result.scheduled_created = Some(id);
            }
            Err(error) => eprintln!("backups: не удалось создать плановую копию: {error}"),
        }
    } else if manifest.last_scheduled_run.is_none() {
        // Первый запуск сервера: фиксируем момент, чтобы не создавать копию «задним числом»
        store
            .edit_manifest(|manifest| manifest.last_scheduled_run = Some(decision.run_key))
            .await?;
    }

    // 2. Повторная отправка копий в состоянии pending/failed (с паузой между попытками)
    if runtime.settings.ftp_enabled {
        let now = now_ms();
        let due: Vec<String> = store
            .read_manifest()
            .await
            .backups
            .iter()
            .filter(|entry| should_retry_upload(&entry.ftp, now))
            .map(|entry| entry.id.clone())
            .collect();
        for id in due {
            let outcome = upload_entry(store, &runtime, &id).await;
            match outcome.status {
                FtpStatus::Uploaded => eprintln!("backups: копия {id} отправлена на FTP"),
                _ => eprintln!(
                    "backups: не удалось отправить {id} на FTP: {}",
                    outcome.error.unwrap_or_default()
                ),
            }
            result.uploads_retried += 1;
        }
    }

    // 3. Очистка локальных копий по сроку: после каждой копии и при старте
    result.cleanup_deleted = store.cleanup_inner(keep_days(&runtime)).await?;
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::backups::settings::{self};
    use crate::backups::test_support;
    use crate::backups::upload::{create_with_upload, upload_entry};
    use crate::backups::{now_iso, schedule::run_key, BackupKind, FtpState};
    use serde_json::{json, Value};

    struct Fixture {
        pool: SqlitePool,
        store: BackupStore,
    }

    async fn fixture() -> Fixture {
        // Номер процесса и счётчик: часы Windows обновляются реже наносекунд
        static SEQUENCE: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
        let sequence = SEQUENCE.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        let dir = std::env::temp_dir().join(format!(
            "finstat-scheduler-{}-{sequence}",
            std::process::id()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        let (pool, _) = finstat_core::open_and_migrate(&dir.join("t.db"))
            .await
            .unwrap();
        Fixture {
            pool,
            store: BackupStore::new(&dir, "0.1.0-test"),
        }
    }

    async fn save_patch(f: &Fixture, patch: Value) {
        let key = f.store.secret().unwrap();
        let stored = settings::load(&f.pool).await.unwrap();
        let (next, _) = settings::apply_patch(&stored, &patch, &key).unwrap();
        settings::save(&f.pool, &next).await.unwrap();
    }

    fn ftp_patch(port: u16, local: bool, user: &str) -> Value {
        json!({
            "localEnabled": local,
            "ftpEnabled": true,
            "ftp": {"host": "127.0.0.1", "port": port, "user": user, "password": "p", "remotePath": "/copies"},
        })
    }

    #[tokio::test]
    async fn first_tick_only_records_the_moment() {
        let f = fixture().await;
        // Первый запуск сервера: копия «задним числом» не создаётся, момент фиксируется
        assert_eq!(
            tick(&f.store, &f.pool).await.unwrap(),
            TickResult::default()
        );
        assert!(f.store.list().await.is_empty());
        let zone = super::super::schedule::time_zone(&settings::load(&f.pool).await.unwrap());
        let expected = run_key(&zone, now_ms());
        assert_eq!(
            f.store.read_manifest().await.last_scheduled_run.as_deref(),
            Some(expected.as_str())
        );
        // Следующий такт в ту же минуту — тоже без копии
        assert_eq!(
            tick(&f.store, &f.pool).await.unwrap(),
            TickResult::default()
        );
        assert!(f.store.list().await.is_empty());
    }

    #[tokio::test]
    async fn scheduled_copy_is_created_once_when_the_time_has_come() {
        let f = fixture().await;
        tick(&f.store, &f.pool).await.unwrap();
        // Вчера был прогон — сегодняшнее время наступило (расписание 00:00 по умолчанию)
        f.store
            .edit_manifest(|manifest| manifest.last_scheduled_run = Some("2000-01-01 00:00".into()))
            .await
            .unwrap();
        let result = tick(&f.store, &f.pool).await.unwrap();
        let created = result.scheduled_created.clone().unwrap();
        assert_eq!(result.uploads_retried, 0);
        let list = f.store.list().await;
        assert_eq!(list.len(), 1);
        assert_eq!(list[0]["id"], created);
        assert_eq!(list[0]["kind"], "scheduled");
        assert_eq!(list[0]["local"], true);
        assert_eq!(list[0]["ftp"]["status"], "off");
        // Копия целая и читается
        let file = f.store.read_file(&created).await.unwrap();
        assert_eq!(file["kind"], "scheduled");
        assert_eq!(file["appVersion"], "0.1.0-test");
        // Повторных плановых копий в тот же день нет
        assert_eq!(
            tick(&f.store, &f.pool).await.unwrap(),
            TickResult::default()
        );
        assert_eq!(f.store.list().await.len(), 1);
        // Расписание выключено — копий нет
        save_patch(&f, json!({"scheduleEnabled": false})).await;
        f.store
            .edit_manifest(|manifest| manifest.last_scheduled_run = Some("2000-01-01 00:00".into()))
            .await
            .unwrap();
        assert_eq!(
            tick(&f.store, &f.pool).await.unwrap(),
            TickResult::default()
        );
        assert_eq!(f.store.list().await.len(), 1);
    }

    #[tokio::test]
    async fn tick_is_skipped_during_maintenance() {
        let f = fixture().await;
        f.store.maintenance.store(true, Ordering::SeqCst);
        let result = tick(&f.store, &f.pool).await.unwrap();
        assert_eq!(result, TickResult::skipped("maintenance"));
        f.store.maintenance.store(false, Ordering::SeqCst);
        assert_eq!(
            tick(&f.store, &f.pool).await.unwrap(),
            TickResult::default()
        );
    }

    #[tokio::test]
    async fn copy_is_uploaded_and_local_file_removed_when_storage_is_off() {
        let f = fixture().await;
        let (addr, log) = test_support::spawn().await;
        save_patch(&f, ftp_patch(addr.port(), false, "user")).await;
        let key = f.store.secret().unwrap();
        let runtime = settings::load_runtime(&f.pool, &key).await.unwrap();

        let entry = create_with_upload(&f.store, &f.pool, &runtime, "manual")
            .await
            .unwrap();
        let local = f.store.file_path_of(&entry);
        // На сервере лежит целая копия
        let uploaded = log
            .file(&entry.file_name)
            .expect("копия должна лежать на сервере");
        let parsed: Value = serde_json::from_slice(&uploaded).unwrap();
        assert!(crate::backups::check_backup_file(&parsed).is_ok());
        assert_eq!(parsed["kind"], "manual");
        assert_eq!(parsed["appVersion"], "0.1.0-test");
        // Локальное хранение выключено и копия на FTP — локального файла нет, запись в manifest есть
        assert!(!local.exists());
        let list = f.store.list().await;
        assert_eq!(list.len(), 1);
        assert_eq!(list[0]["local"], false);
        assert_eq!(list[0]["ftp"]["status"], "uploaded");
        assert!(list[0]["ftp"]["uploadedAt"].is_string());
        assert!(list[0]["ftp"]["error"].is_null());
        assert!(
            log.commands().contains(&"MKD copies".to_owned()),
            "{:?}",
            log.commands()
        );

        // Локальное хранение включено: файл остаётся
        save_patch(&f, json!({"localEnabled": true})).await;
        let runtime = settings::load_runtime(&f.pool, &key).await.unwrap();
        let entry = create_with_upload(&f.store, &f.pool, &runtime, "manual")
            .await
            .unwrap();
        assert!(f.store.file_path_of(&entry).is_file());
        assert!(log.file(&entry.file_name).is_some());
    }

    #[tokio::test]
    async fn failed_upload_keeps_the_local_copy_and_is_retried_after_a_pause() {
        let f = fixture().await;
        let (addr, _log) = test_support::spawn().await;
        save_patch(&f, ftp_patch(addr.port(), false, "bad")).await;
        let key = f.store.secret().unwrap();
        let runtime = settings::load_runtime(&f.pool, &key).await.unwrap();

        let entry = create_with_upload(&f.store, &f.pool, &runtime, "manual")
            .await
            .unwrap();
        // Отправка не удалась: локальный файл остаётся, в manifest — причина
        assert!(f.store.file_path_of(&entry).is_file());
        let state = f.store.ftp_state(&entry.id).await;
        assert_eq!(state.status, FtpStatus::Failed);
        assert_eq!(
            state.error.as_deref(),
            Some("Ошибка FTP: Неверное имя пользователя или пароль")
        );
        assert!(state.last_attempt_at.is_some());

        // Пауза между попытками ещё не вышла — такт повторяет нечего
        let result = tick(&f.store, &f.pool).await.unwrap();
        assert_eq!(result.uploads_retried, 0);

        // Сервер «починили» и пауза вышла: повторная отправка успешна
        save_patch(&f, json!({"ftp": {"user": "user"}})).await;
        f.store
            .edit_manifest(|manifest| {
                if let Some(first) = manifest.backups.first_mut() {
                    first.ftp.last_attempt_at = Some("2000-01-01T00:00:00.000Z".into());
                }
            })
            .await
            .unwrap();
        let result = tick(&f.store, &f.pool).await.unwrap();
        assert_eq!(result.uploads_retried, 1);
        assert_eq!(
            f.store.ftp_state(&entry.id).await.status,
            FtpStatus::Uploaded
        );
    }

    #[tokio::test]
    async fn upload_interrupted_by_restart_is_retried() {
        let f = fixture().await;
        let (addr, _log) = test_support::spawn().await;
        save_patch(&f, ftp_patch(addr.port(), true, "user")).await;
        let key = f.store.secret().unwrap();
        let runtime = settings::load_runtime(&f.pool, &key).await.unwrap();
        let entry = create_with_upload(&f.store, &f.pool, &runtime, "manual")
            .await
            .unwrap();
        assert_eq!(
            f.store.ftp_state(&entry.id).await.status,
            FtpStatus::Uploaded
        );

        // Процесс оборвался во время отправки: в manifest осталось «отправляется»
        f.store
            .set_ftp_state(
                &entry.id,
                FtpState {
                    status: FtpStatus::Uploading,
                    error: None,
                    uploaded_at: None,
                    last_attempt_at: Some(now_iso()),
                },
            )
            .await
            .unwrap();
        assert_eq!(tick(&f.store, &f.pool).await.unwrap().uploads_retried, 0);
        assert_eq!(
            f.store.ftp_state(&entry.id).await.status,
            FtpStatus::Uploading
        );

        // Старт сервера: запись помечена неудавшейся и отправлена первым же тактом
        assert_eq!(f.store.recover_interrupted_uploads().await.unwrap(), 1);
        assert_eq!(f.store.recover_interrupted_uploads().await.unwrap(), 0);
        let state = f.store.ftp_state(&entry.id).await;
        assert_eq!(state.status, FtpStatus::Failed);
        assert!(state.last_attempt_at.is_none());
        assert_eq!(tick(&f.store, &f.pool).await.unwrap().uploads_retried, 1);
        assert_eq!(
            f.store.ftp_state(&entry.id).await.status,
            FtpStatus::Uploaded
        );
    }

    #[tokio::test]
    async fn direct_upload_reports_success_and_failure() {
        let f = fixture().await;
        let (addr, log) = test_support::spawn().await;
        save_patch(&f, ftp_patch(addr.port(), true, "user")).await;
        let key = f.store.secret().unwrap();
        let runtime = settings::load_runtime(&f.pool, &key).await.unwrap();
        let entry = f.store.create(&f.pool, "manual").await.unwrap();

        let outcome = upload_entry(&f.store, &runtime, &entry.id).await;
        assert_eq!(outcome.status, FtpStatus::Uploaded);
        assert!(outcome.error.is_none());
        assert!(log.file(&entry.file_name).is_some());
        // Файл остаётся локально при отправке
        assert!(f.store.file_path_of(&entry).is_file());

        // Копии нет — тоже «сбой» с текстом причины
        let outcome = upload_entry(&f.store, &runtime, "finstat-20000101-000000").await;
        assert_eq!(outcome.status, FtpStatus::Failed);
        assert_eq!(
            outcome.error.as_deref(),
            Some("Ошибка FTP: Резервная копия не найдена")
        );
    }

    #[tokio::test]
    async fn tick_cleans_old_local_copies_by_manifest_date() {
        let f = fixture().await;
        let old = f.store.create(&f.pool, "manual").await.unwrap();
        // Вторая копия — в другую секунду, чтобы имя не совпало
        tokio::time::sleep(std::time::Duration::from_millis(1100)).await;
        let fresh = f.store.create(&f.pool, "manual").await.unwrap();
        f.store
            .edit_manifest(|manifest| {
                if let Some(first) = manifest.backups.iter_mut().find(|e| e.id == old.id) {
                    first.created_at = "2020-01-01T00:00:00.000Z".into();
                }
            })
            .await
            .unwrap();
        let result = tick(&f.store, &f.pool).await.unwrap();
        assert_eq!(result.cleanup_deleted, 1);
        assert!(!f.store.file_path_of(&old).exists());
        assert!(f.store.file_path_of(&fresh).is_file());
        // Запись manifest остаётся: копия числится «не локально»
        let list = f.store.list().await;
        assert_eq!(list.len(), 2);
        assert_eq!(
            list.iter().find(|item| item["id"] == old.id).unwrap()["local"],
            json!(false)
        );
        // Срок 0 — не удалять никогда
        save_patch(&f, json!({"localKeepDays": 0})).await;
        f.store
            .edit_manifest(|manifest| {
                for entry in &mut manifest.backups {
                    entry.created_at = "2020-01-01T00:00:00.000Z".into();
                }
            })
            .await
            .unwrap();
        let result = tick(&f.store, &f.pool).await.unwrap();
        assert_eq!(result.cleanup_deleted, 0);
        assert!(f.store.file_path_of(&fresh).is_file());
        assert_eq!(fresh.kind, BackupKind::Manual);
    }
}
