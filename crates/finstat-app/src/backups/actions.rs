//! Обработчики действий резервного копирования для `POST /api/data` (контракт Э3–Э4, раздел 4).
//! Права администратора проверяет маршрутизатор; здесь — проверка тел запросов и русские
//! тексты ошибок.

use serde_json::{json, Value};
use sqlx::SqlitePool;

use super::ftp;
use super::schedule::next_run_at;
use super::settings;
use super::upload::{create_with_upload, upload_entry};
use super::{BackupStore, FILE_MISSING, NOT_FOUND};
use crate::auth::{verify_password, UserRow};
use crate::ctx::now_ms;
use crate::AppError;

/// Действия копий: все — только администратору, иначе 403.
pub const BACKUP_ACTIONS: &[&str] = &[
    "getBackupSettings",
    "setBackupSettings",
    "testFtpConnection",
    "listBackups",
    "createBackupNow",
    "retryBackupUpload",
    "deleteBackup",
    "restoreBackup",
];

pub fn is_backup_action(action: &str) -> bool {
    BACKUP_ACTIONS.contains(&action)
}

fn bad(message: &str) -> AppError {
    AppError::bad_request(message)
}

fn backup_id(data: &Value) -> Result<String, AppError> {
    data.get("backupId")
        .and_then(Value::as_str)
        .map(str::to_owned)
        .ok_or_else(|| bad("Укажите идентификатор копии"))
}

/// Элемент списка копий по идентификатору (состояние FTP — из manifest).
async fn item(store: &BackupStore, id: &str) -> Value {
    store
        .list()
        .await
        .into_iter()
        .find(|item| item["id"] == id)
        .unwrap_or(Value::Null)
}

/// Выполняет действие копий. `session_id` — хранимый идентификатор сессии администратора:
/// она остаётся действительной после восстановления.
pub async fn handle(
    store: &BackupStore,
    pool: &SqlitePool,
    user: &UserRow,
    session_id: &str,
    action: &str,
    data: &Value,
) -> Result<Value, AppError> {
    match action {
        // `{ settings }` — пароль FTP заменён признаком «задан».
        "getBackupSettings" => Ok(json!({ "settings": settings::load(pool).await?.to_client() })),

        // `{ settings: <частичный объект> }` → `{ settings }`.
        "setBackupSettings" => {
            let stored = settings::load(pool).await?;
            let (next, _) = settings::apply_patch(&stored, &data["settings"], &store.secret()?)?;
            settings::save(pool, &next).await?;
            Ok(json!({ "settings": settings::load(pool).await?.to_client() }))
        }

        // Проверяет сохранённые параметры: `{ ok: true }` или 400 с причиной.
        "testFtpConnection" => {
            let runtime = settings::load_runtime(pool, &store.secret()?).await?;
            match ftp::test_connection(&runtime.access()).await {
                Ok(()) => Ok(json!({ "ok": true })),
                Err(error) => Err(bad(&ftp::describe(&error))),
            }
        }

        // `{ backups, nextRunAt, dataDir }`.
        "listBackups" => {
            let settings = settings::load(pool).await?;
            Ok(json!({
                "backups": store.list().await,
                "nextRunAt": next_run_at(now_ms(), &settings),
                "dataDir": store.data_dir_label(),
            }))
        }

        // `{ backup }` — копия создаётся немедленно и уходит на FTP, если он включён.
        "createBackupNow" => {
            let runtime = settings::load_runtime(pool, &store.secret()?).await?;
            let entry = create_with_upload(store, pool, &runtime, "manual").await?;
            Ok(json!({ "backup": item(store, &entry.id).await }))
        }

        // `{ backupId }` → `{ backup }`; отправка идёт асинхронно, статус обновляется в manifest.
        "retryBackupUpload" => {
            let backup_id = backup_id(data)?;
            let runtime = settings::load_runtime(pool, &store.secret()?).await?;
            if !runtime.settings.ftp_enabled {
                return Err(bad("Отправка на FTP выключена в настройках"));
            }
            let entry = store
                .entry(&backup_id)
                .await
                .ok_or_else(|| AppError::not_found(NOT_FOUND))?;
            if !store.file_path_of(&entry).is_file() {
                return Err(bad(FILE_MISSING));
            }
            store.set_ftp_pending(&backup_id).await?;
            let task_store = store.clone();
            let task_id = backup_id.clone();
            tokio::spawn(async move {
                let outcome = upload_entry(&task_store, &runtime, &task_id).await;
                if let Some(error) = outcome.error {
                    eprintln!("backups: повторная отправка не удалась: {error}");
                }
            });
            Ok(json!({ "backup": item(store, &entry.id).await }))
        }

        // `{ backupId }` → `{ success: true }` — только локальный файл; на FTP ничего не удаляется.
        "deleteBackup" => {
            let backup_id = backup_id(data)?;
            store.delete(&backup_id).await?;
            Ok(json!({ "success": true }))
        }

        // `{ backupId, password }` — по разделу 3 контракта: 401 при неверном пароле,
        // 400 при ошибке проверки файла, 404 если копии нет, 500 при сбое транзакции.
        "restoreBackup" => {
            let backup_id = backup_id(data)?;
            let Some(password) = data
                .get("password")
                .and_then(Value::as_str)
                .filter(|password| !password.is_empty())
            else {
                return Err(bad("Укажите пароль администратора"));
            };
            // Перебор пароля по действующей сессии ограничен так же, как при входе
            let key = format!("restore:{}", user.id);
            if store.restore_limiter.is_blocked(&key, now_ms()) {
                return Err(AppError::new(
                    429,
                    "Слишком много попыток. Попробуйте позже",
                ));
            }
            if !verify_password(password, &user.password_hash) {
                store.restore_limiter.record(&key, now_ms());
                return Err(AppError::new(401, "Неверный пароль администратора"));
            }
            store.restore_limiter.reset(&key);
            store.restore(pool, &backup_id, user, session_id).await
        }

        other => Err(AppError::bad_request(format!(
            "Неизвестное действие: {other}"
        ))),
    }
}
