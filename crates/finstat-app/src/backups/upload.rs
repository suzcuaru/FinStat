//! Отправка копий на FTP с обновлением состояния в manifest.json. Перенос `legacy/.../upload.ts`.
//! Общий код для планировщика, `createBackupNow` и `retryBackupUpload`: сбой отправки не отменяет
//! локальную копию; повтор разрешён с паузой, чтобы не обращаться к недоступному серверу каждую минуту.

use sqlx::SqlitePool;

use super::ftp::{self, FtpFailure};
use super::{now_iso, BackupStore, FtpState, FtpStatus, RuntimeSettings};
use crate::AppError;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UploadOutcome {
    pub status: FtpStatus,
    pub error: Option<String>,
    pub uploaded_at: Option<String>,
}

impl BackupStore {
    /// Отметить копию как ожидающую отправки (статус обновится асинхронно).
    pub async fn set_ftp_pending(&self, backup_id: &str) -> Result<(), AppError> {
        self.set_ftp_state(
            backup_id,
            FtpState {
                status: FtpStatus::Pending,
                error: None,
                uploaded_at: None,
                last_attempt_at: None,
            },
        )
        .await
    }

    pub(crate) async fn set_ftp_state(
        &self,
        backup_id: &str,
        ftp: FtpState,
    ) -> Result<(), AppError> {
        self.edit_manifest(|manifest| {
            if let Some(entry) = manifest.backups.iter_mut().find(|e| e.id == backup_id) {
                entry.ftp = ftp;
            }
        })
        .await
    }

    /// Состояние отправки копии; копии без записи в manifest — «FTP выключен».
    pub async fn ftp_state(&self, backup_id: &str) -> FtpState {
        self.entry(backup_id)
            .await
            .map(|e| e.ftp)
            .unwrap_or_default()
    }

    /// После сбоя процесса: отправка, прерванная перезапуском, осталась бы в статусе «отправляется»
    /// навсегда — повтор берёт только `pending`/`failed`. При старте такие записи помечаются
    /// неудавшимися, и планировщик повторяет их первым же тактом. Возвращает число таких записей.
    pub async fn recover_interrupted_uploads(&self) -> Result<usize, AppError> {
        let mut recovered = 0;
        self.edit_manifest(|manifest| {
            for entry in manifest.backups.iter_mut() {
                if entry.ftp.status == FtpStatus::Uploading {
                    entry.ftp = FtpState {
                        status: FtpStatus::Failed,
                        error: Some("Ошибка FTP: отправка прервана перезапуском сервера".into()),
                        uploaded_at: None,
                        last_attempt_at: None,
                    };
                    recovered += 1;
                }
            }
        })
        .await?;
        Ok(recovered)
    }
}

/// Отправить одну копию сейчас: статус `uploading` → `uploaded`/`failed` в manifest.
/// Файл должен быть локально; при отправке на FTP он остаётся на месте.
pub async fn upload_entry(
    store: &BackupStore,
    settings: &RuntimeSettings,
    backup_id: &str,
) -> UploadOutcome {
    let _ = store
        .set_ftp_state(
            backup_id,
            FtpState {
                status: FtpStatus::Uploading,
                error: None,
                uploaded_at: None,
                last_attempt_at: Some(now_iso()),
            },
        )
        .await;
    let attempt = async {
        let (_, path) = store.local_file(backup_id).await?;
        let file_name = path
            .file_name()
            .and_then(|n| n.to_str())
            .ok_or_else(|| AppError::internal("У файла копии нет имени"))?
            .to_owned();
        let remote_dir = ftp::normalize_remote_path(&settings.settings.ftp.remote_path);
        Ok::<_, AppError>(
            ftp::upload_file(&settings.access(), &path, &remote_dir, &file_name).await,
        )
    };
    // Ошибка поиска копии — с текстом ошибки сервера (как в прежней реализации)
    match attempt
        .await
        .map_err(|error| FtpFailure::new(error.message))
        .and_then(|result| result)
    {
        Ok(()) => {
            let uploaded_at = now_iso();
            let _ = store
                .set_ftp_state(
                    backup_id,
                    FtpState {
                        status: FtpStatus::Uploaded,
                        error: None,
                        uploaded_at: Some(uploaded_at.clone()),
                        last_attempt_at: Some(now_iso()),
                    },
                )
                .await;
            UploadOutcome {
                status: FtpStatus::Uploaded,
                error: None,
                uploaded_at: Some(uploaded_at),
            }
        }
        Err(error) => {
            let error = ftp::describe(&error);
            let _ = store
                .set_ftp_state(
                    backup_id,
                    FtpState {
                        status: FtpStatus::Failed,
                        error: Some(error.clone()),
                        uploaded_at: None,
                        last_attempt_at: Some(now_iso()),
                    },
                )
                .await;
            UploadOutcome {
                status: FtpStatus::Failed,
                error: Some(error),
                uploaded_at: None,
            }
        }
    }
}

/// Удалить локальный файл копии (когда локальное хранение выключено и копия уже сохранена
/// на FTP). Запись manifest остаётся — копия числится «не локально».
pub async fn remove_local_file(store: &BackupStore, backup_id: &str) {
    let Some(entry) = store.entry(backup_id).await else {
        return;
    };
    if let Err(error) = store.delete(&entry.id).await {
        eprintln!(
            "backups: не удалось удалить локальный файл копии {}: {error}",
            entry.file_name
        );
    }
}

/// Создать копию, отправить на FTP (если включён) и убрать локальный файл, если хранение
/// выключено. Очистка по сроку — после каждой копии (контракт, раздел 2).
///
/// Не ждёт очередь других копий: если идёт восстановление или создание копии, возвращает `busy`.
pub async fn create_with_upload(
    store: &BackupStore,
    pool: &SqlitePool,
    settings: &RuntimeSettings,
    kind: &str,
) -> Result<super::ManifestEntry, AppError> {
    let entry = {
        let _guard = store.operation.lock().await;
        store.create_inner(pool, kind).await?
    };
    finish_creation(store, settings, entry).await
}

/// Копия уже создана (`create_inner`): отправка, удаление локального файла, очистка.
pub(crate) async fn finish_creation(
    store: &BackupStore,
    settings: &RuntimeSettings,
    entry: super::ManifestEntry,
) -> Result<super::ManifestEntry, AppError> {
    if settings.settings.ftp_enabled {
        upload_entry(store, settings, &entry.id).await;
    }
    if !settings.settings.local_enabled {
        let state = store.ftp_state(&entry.id).await;
        // Локальный файл убирается, только когда копия точно сохранена на FTP
        let safe = !settings.settings.ftp_enabled || state.status == FtpStatus::Uploaded;
        if safe {
            remove_local_file(store, &entry.id).await;
        }
    }
    store.cleanup_inner(keep_days(settings)).await?;
    Ok(entry)
}

/// Срок хранения для очистки: при выключенном локальном хранении старые файлы не удаляются —
/// только что созданный убирается после отправки (как в прежней реализации).
pub(crate) fn keep_days(settings: &RuntimeSettings) -> i64 {
    if settings.settings.local_enabled {
        settings.settings.local_keep_days
    } else {
        0
    }
}
