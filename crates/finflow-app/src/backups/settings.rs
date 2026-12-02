//! Настройки резервного копирования: значения по умолчанию, проверка частичного обновления
//! и чтение/запись в таблице `Setting`. Перенос `legacy/.../settings.ts` с теми же ключами
//! (`backup:*`, строки с `userId = NULL`) — настройки прежнего приложения читаются как есть.
//!
//! Пароль FTP хранится зашифрованным и никогда не возвращается клиенту — только признак «задан».

use serde_json::{json, Value};
use sqlx::{SqliteConnection, SqlitePool};

use super::schedule::valid_time_zone;
use super::secret::{decrypt_secret, encrypt_secret};
use crate::ctx::now_ms;
use crate::store::db;
use crate::AppError;

pub const BACKUP_SETTINGS_PREFIX: &str = "backup:";
pub const FTP_SECURE_MODES: &[&str] = &["none", "explicit", "implicit"];

/// Параметры FTP-сервера; в базе вместо пароля лежит зашифрованное значение.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FtpSettings {
    pub host: String,
    pub port: i64,
    pub user: String,
    pub password_encrypted: Option<String>,
    pub secure: String,
    pub remote_path: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BackupSettings {
    pub schedule_enabled: bool,
    pub schedule_time: String,
    pub time_zone: String,
    pub local_enabled: bool,
    pub local_keep_days: i64,
    pub ftp_enabled: bool,
    pub ftp: FtpSettings,
}

/// То, что нужно планировщику и FTP: настройки плюс расшифрованный пароль.
#[derive(Debug, Clone)]
pub struct RuntimeSettings {
    pub settings: BackupSettings,
    pub ftp_password: Option<String>,
}

/// Часовой пояс расписания по умолчанию: переменная `TZ`, иначе Europe/Moscow.
pub fn default_time_zone() -> String {
    std::env::var("TZ")
        .ok()
        .filter(|zone| valid_time_zone(zone).is_some())
        .unwrap_or_else(|| "Europe/Moscow".to_owned())
}

impl Default for BackupSettings {
    fn default() -> Self {
        Self {
            schedule_enabled: true,
            schedule_time: "00:00".into(),
            time_zone: default_time_zone(),
            local_enabled: true,
            local_keep_days: 7,
            ftp_enabled: false,
            ftp: FtpSettings {
                host: String::new(),
                port: 21,
                user: String::new(),
                password_encrypted: None,
                secure: "none".into(),
                remote_path: "/finflow-backups".into(),
            },
        }
    }
}

impl BackupSettings {
    /// Форма для клиента (контракт, раздел 4): пароль заменён признаком «задан».
    pub fn to_client(&self) -> Value {
        json!({
            "scheduleEnabled": self.schedule_enabled,
            "scheduleTime": self.schedule_time,
            "timeZone": self.time_zone,
            "localEnabled": self.local_enabled,
            "localKeepDays": self.local_keep_days,
            "ftpEnabled": self.ftp_enabled,
            "ftp": {
                "host": self.ftp.host,
                "port": self.ftp.port,
                "user": self.ftp.user,
                "passwordSet": self.ftp.password_encrypted.is_some(),
                "secure": self.ftp.secure,
                "remotePath": self.ftp.remote_path,
            },
        })
    }
}

// ─── Проверка частичного обновления (чистая, без базы) ────────────────────

fn bad(error: &str) -> AppError {
    AppError::bad_request(error)
}

/// Целое в диапазоне; дробное и выходящее за границы не проходит.
fn int_in_range(value: &Value, min: i64, max: i64) -> Option<i64> {
    value
        .as_i64()
        .or_else(|| {
            value
                .as_f64()
                .filter(|f| f.fract() == 0.0 && f.abs() < 9_007_199_254_740_992.0)
                .map(|f| f as i64)
        })
        .filter(|n| *n >= min && *n <= max)
}

fn text(value: &Value, max: usize) -> Option<&str> {
    value.as_str().filter(|s| s.chars().count() <= max)
}

/// Применить частичный патч к сохранённым настройкам. Поле `ftp.password`: строка — задать
/// новый, отсутствие поля — не менять, пустая строка — удалить. Неизвестные поля игнорируются.
/// Возвращает новые настройки и предупреждение об открытом FTP (если оно уместно).
pub fn apply_patch(
    stored: &BackupSettings,
    patch: &Value,
    key: &[u8],
) -> Result<(BackupSettings, Option<String>), AppError> {
    let Value::Object(fields) = patch else {
        return Err(bad("Настройки должны быть объектом"));
    };
    let mut next = stored.clone();
    let field = |name: &str| fields.get(name);

    if let Some(value) = field("scheduleEnabled") {
        next.schedule_enabled = value
            .as_bool()
            .ok_or(bad("Включённость расписания должна быть булевым значением"))?;
    }
    if let Some(value) = field("scheduleTime") {
        let time = value
            .as_str()
            .filter(|t| super::schedule::parse_schedule_time(t).is_some())
            .ok_or(bad("Время расписания должно быть в формате ЧЧ:мм"))?;
        next.schedule_time = time.to_owned();
    }
    if let Some(value) = field("timeZone") {
        let zone = value
            .as_str()
            .filter(|z| valid_time_zone(z).is_some())
            .ok_or(bad("Часовой пояс должен быть корректным именем IANA"))?;
        next.time_zone = zone.to_owned();
    }
    if let Some(value) = field("localEnabled") {
        next.local_enabled = value.as_bool().ok_or(bad(
            "Включённость локального хранения должна быть булевым значением",
        ))?;
    }
    if let Some(value) = field("localKeepDays") {
        next.local_keep_days = int_in_range(value, 0, 3650).ok_or(bad(
            "Срок хранения локальных копий — целое число дней от 0 до 3650",
        ))?;
    }

    // FTP применяется раньше ftpEnabled: предупреждение об открытом FTP учитывает режим шифрования из этого же патча
    if let Some(ftp) = field("ftp") {
        let Value::Object(ftp) = ftp else {
            return Err(bad("Настройки FTP должны быть объектом"));
        };
        if let Some(value) = ftp.get("host") {
            next.ftp.host = text(value, 255)
                .ok_or(bad("Хост FTP должен быть строкой до 255 символов"))?
                .to_owned();
        }
        if let Some(value) = ftp.get("port") {
            next.ftp.port = int_in_range(value, 1, 65535)
                .ok_or(bad("Порт FTP должен быть целым числом от 1 до 65535"))?;
        }
        if let Some(value) = ftp.get("user") {
            next.ftp.user = text(value, 255)
                .ok_or(bad(
                    "Имя пользователя FTP должен быть строкой до 255 символов",
                ))?
                .to_owned();
        }
        if let Some(value) = ftp.get("remotePath") {
            next.ftp.remote_path = text(value, 500)
                .ok_or(bad(
                    "Путь на FTP-сервере должен быть строкой до 500 символов",
                ))?
                .to_owned();
        }
        if let Some(value) = ftp.get("secure") {
            let mode = value
                .as_str()
                .filter(|m| FTP_SECURE_MODES.contains(m))
                .ok_or(bad(
                    "Режим шифрования FTP может быть none, explicit или implicit",
                ))?;
            next.ftp.secure = mode.to_owned();
        }
        if let Some(value) = ftp.get("password") {
            let password = value
                .as_str()
                .ok_or(bad("Пароль FTP должен быть строкой"))?;
            if password.is_empty() {
                next.ftp.password_encrypted = None;
            } else if password.chars().count() > 255 {
                return Err(bad("Пароль FTP должен быть не длиннее 255 символов"));
            } else {
                next.ftp.password_encrypted = Some(encrypt_secret(key, password)?);
            }
        }
    }

    let mut warning = None;
    if let Some(value) = field("ftpEnabled") {
        let enabled = value
            .as_bool()
            .ok_or(bad("Включённость FTP должна быть булевым значением"))?;
        if enabled && next.ftp.secure == "none" {
            warning =
                Some("Обычный FTP передаёт данные, включая пароль, в открытом виде".to_owned());
        }
        next.ftp_enabled = enabled;
    }
    Ok((next, warning))
}

// ─── Чтение и запись в таблице Setting ────────────────────────────────────

fn backup_key(name: &str) -> String {
    format!("{BACKUP_SETTINGS_PREFIX}{name}")
}

fn parse_bool(value: Option<&String>, fallback: bool) -> bool {
    match value {
        Some(text) => text == "true",
        None => fallback,
    }
}

fn parse_port(value: Option<&String>, fallback: i64) -> i64 {
    value
        .and_then(|text| text.parse::<i64>().ok())
        .filter(|port| (1..=65535).contains(port))
        .unwrap_or(fallback)
}

/// Прочитать настройки из базы; отсутствующие ключи берутся из значений по умолчанию.
pub async fn load(pool: &SqlitePool) -> Result<BackupSettings, AppError> {
    let mut conn = pool.acquire().await.map_err(db)?;
    load_tx(&mut conn).await
}

async fn load_tx(tx: &mut SqliteConnection) -> Result<BackupSettings, AppError> {
    let rows: Vec<(String, String)> =
        sqlx::query_as("SELECT key, value FROM Setting WHERE userId IS NULL AND key LIKE ?")
            .bind(format!("{BACKUP_SETTINGS_PREFIX}%"))
            .fetch_all(&mut *tx)
            .await
            .map_err(db)?;
    let defaults = BackupSettings::default();
    // Повторяющийся ключ (NULL не участвует в уникальности) — важна последняя строка
    let get = |name: &str| -> Option<String> {
        rows.iter()
            .filter(|(key, _)| key.as_str() == backup_key(name))
            .map(|(_, value)| value.clone())
            .next_back()
    };
    let secure = get("ftpSecure")
        .filter(|mode| FTP_SECURE_MODES.contains(&mode.as_str()))
        .unwrap_or(defaults.ftp.secure);
    let keep_days = get("localKeepDays")
        .and_then(|text| text.parse::<i64>().ok())
        .filter(|days| *days >= 0)
        .unwrap_or(defaults.local_keep_days);
    Ok(BackupSettings {
        schedule_enabled: parse_bool(get("scheduleEnabled").as_ref(), defaults.schedule_enabled),
        schedule_time: get("scheduleTime").unwrap_or(defaults.schedule_time),
        time_zone: get("timeZone")
            .filter(|zone| valid_time_zone(zone).is_some())
            .unwrap_or(defaults.time_zone),
        local_enabled: parse_bool(get("localEnabled").as_ref(), defaults.local_enabled),
        local_keep_days: keep_days,
        ftp_enabled: parse_bool(get("ftpEnabled").as_ref(), defaults.ftp_enabled),
        ftp: FtpSettings {
            host: get("ftpHost").unwrap_or(defaults.ftp.host),
            port: parse_port(get("ftpPort").as_ref(), defaults.ftp.port),
            user: get("ftpUser").unwrap_or(defaults.ftp.user),
            password_encrypted: get("ftpPassword").filter(|p| !p.is_empty()),
            secure,
            remote_path: get("ftpRemotePath").unwrap_or(defaults.ftp.remote_path),
        },
    })
}

/// Записать одну строку настроек (`userId = NULL`); обновляются и возможные дубли ключа.
async fn put_setting(
    tx: &mut SqliteConnection,
    name: &str,
    value: Option<&str>,
) -> Result<(), AppError> {
    let key = backup_key(name);
    let Some(value) = value else {
        sqlx::query("DELETE FROM Setting WHERE userId IS NULL AND key = ?")
            .bind(&key)
            .execute(&mut *tx)
            .await
            .map_err(db)?;
        return Ok(());
    };
    let updated =
        sqlx::query("UPDATE Setting SET value = ?, updatedAt = ? WHERE userId IS NULL AND key = ?")
            .bind(value)
            .bind(now_ms())
            .bind(&key)
            .execute(&mut *tx)
            .await
            .map_err(db)?
            .rows_affected();
    if updated == 0 {
        sqlx::query(
            "INSERT INTO Setting (id, key, value, updatedAt, userId, scope) VALUES (?, ?, ?, ?, NULL, 'local')",
        )
        .bind(finflow_core::new_id("set"))
        .bind(&key)
        .bind(value)
        .bind(now_ms())
        .execute(&mut *tx)
        .await
        .map_err(db)?;
    }
    Ok(())
}

/// Сохранить настройки в базе одной транзакцией.
pub async fn save(pool: &SqlitePool, settings: &BackupSettings) -> Result<(), AppError> {
    let mut tx = pool.begin().await.map_err(db)?;
    save_tx(&mut tx, settings).await?;
    tx.commit().await.map_err(db)
}

async fn save_tx(tx: &mut SqliteConnection, settings: &BackupSettings) -> Result<(), AppError> {
    let flag = |on: bool| if on { Some("true") } else { Some("false") };
    put_setting(tx, "scheduleEnabled", flag(settings.schedule_enabled)).await?;
    put_setting(tx, "scheduleTime", Some(&settings.schedule_time)).await?;
    put_setting(tx, "timeZone", Some(&settings.time_zone)).await?;
    put_setting(tx, "localEnabled", flag(settings.local_enabled)).await?;
    put_setting(
        tx,
        "localKeepDays",
        Some(&settings.local_keep_days.to_string()),
    )
    .await?;
    put_setting(tx, "ftpEnabled", flag(settings.ftp_enabled)).await?;
    put_setting(tx, "ftpHost", Some(&settings.ftp.host)).await?;
    put_setting(tx, "ftpPort", Some(&settings.ftp.port.to_string())).await?;
    put_setting(tx, "ftpUser", Some(&settings.ftp.user)).await?;
    put_setting(
        tx,
        "ftpPassword",
        settings.ftp.password_encrypted.as_deref(),
    )
    .await?;
    put_setting(tx, "ftpSecure", Some(&settings.ftp.secure)).await?;
    put_setting(tx, "ftpRemotePath", Some(&settings.ftp.remote_path)).await?;
    Ok(())
}

/// Загрузить настройки и расшифровать пароль FTP. Когда пароль не расшифровывается ключом
/// этой установки, он считается незаданным.
pub async fn load_runtime(pool: &SqlitePool, key: &[u8]) -> Result<RuntimeSettings, AppError> {
    let settings = load(pool).await?;
    let ftp_password = settings
        .ftp
        .password_encrypted
        .as_deref()
        .and_then(|encoded| decrypt_secret(key, encoded).ok());
    Ok(RuntimeSettings {
        settings,
        ftp_password,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn stored() -> BackupSettings {
        BackupSettings {
            time_zone: "UTC".into(),
            ..BackupSettings::default()
        }
    }

    fn apply(
        stored: &BackupSettings,
        patch: Value,
    ) -> Result<(BackupSettings, Option<String>), AppError> {
        apply_patch(stored, &patch, b"test-key")
    }

    fn error_of(patch: Value) -> String {
        apply(&stored(), patch).unwrap_err().message
    }

    #[test]
    fn client_form_hides_the_password() {
        let settings = BackupSettings {
            ftp: FtpSettings {
                password_encrypted: Some("v1:a:b:c".into()),
                ..stored().ftp
            },
            ..stored()
        };
        let client = settings.to_client();
        assert_eq!(client["ftp"]["passwordSet"], json!(true));
        assert!(client.to_string().find("v1:a").is_none());
        assert_eq!(client["ftp"]["port"], json!(21));
        assert_eq!(client["scheduleTime"], json!("00:00"));
    }

    #[test]
    fn patch_errors_use_legacy_texts() {
        let cases = vec![
            (json!("x"), "Настройки должны быть объектом"),
            (
                json!({"scheduleEnabled": "yes"}),
                "Включённость расписания должна быть булевым значением",
            ),
            (
                json!({"scheduleTime": "9:30"}),
                "Время расписания должно быть в формате ЧЧ:мм",
            ),
            (
                json!({"timeZone": "Mars/Olympus"}),
                "Часовой пояс должен быть корректным именем IANA",
            ),
            (
                json!({"localEnabled": 1}),
                "Включённость локального хранения должна быть булевым значением",
            ),
            (
                json!({"localKeepDays": 7.5}),
                "Срок хранения локальных копий — целое число дней от 0 до 3650",
            ),
            (
                json!({"localKeepDays": 3651}),
                "Срок хранения локальных копий — целое число дней от 0 до 3650",
            ),
            (
                json!({"localKeepDays": -1}),
                "Срок хранения локальных копий — целое число дней от 0 до 3650",
            ),
            (json!({"ftp": []}), "Настройки FTP должны быть объектом"),
            (
                json!({"ftp": {"host": "x".repeat(256)}}),
                "Хост FTP должен быть строкой до 255 символов",
            ),
            (
                json!({"ftp": {"port": 0}}),
                "Порт FTP должен быть целым числом от 1 до 65535",
            ),
            (
                json!({"ftp": {"port": 65536}}),
                "Порт FTP должен быть целым числом от 1 до 65535",
            ),
            (
                json!({"ftp": {"user": 5}}),
                "Имя пользователя FTP должен быть строкой до 255 символов",
            ),
            (
                json!({"ftp": {"remotePath": "p".repeat(501)}}),
                "Путь на FTP-сервере должен быть строкой до 500 символов",
            ),
            (
                json!({"ftp": {"secure": "tls"}}),
                "Режим шифрования FTP может быть none, explicit или implicit",
            ),
            (
                json!({"ftp": {"password": 123}}),
                "Пароль FTP должен быть строкой",
            ),
            (
                json!({"ftp": {"password": "p".repeat(256)}}),
                "Пароль FTP должен быть не длиннее 255 символов",
            ),
            (
                json!({"ftpEnabled": "on"}),
                "Включённость FTP должна быть булевым значением",
            ),
        ];
        for (patch, expected) in cases {
            assert_eq!(error_of(patch.clone()), expected, "{patch}");
        }
    }

    #[test]
    fn patch_changes_only_present_fields_and_handles_the_password() {
        let before = stored();
        let (after, warning) = apply(
            &before,
            json!({"scheduleTime": "09:30", "unknown": 1, "localKeepDays": 0.0, "ftp": {"host": "nas.lan", "port": 2121, "password": "секрет"}}),
        )
        .unwrap();
        assert!(warning.is_none());
        assert_eq!(after.schedule_time, "09:30");
        assert_eq!(after.local_keep_days, 0);
        assert_eq!(after.ftp.host, "nas.lan");
        assert_eq!(after.ftp.port, 2121);
        assert_eq!(after.ftp.remote_path, before.ftp.remote_path);
        assert!(after.schedule_enabled);
        let encrypted = after.ftp.password_encrypted.clone().unwrap();
        assert!(encrypted.starts_with("v1:"));
        assert_eq!(decrypt_secret(b"test-key", &encrypted).unwrap(), "секрет");
        // Пароль не передан — прежний сохраняется; пустая строка — удаляется
        let (same, _) = apply(&after, json!({"ftp": {"user": "u"}})).unwrap();
        assert_eq!(
            same.ftp.password_encrypted.as_deref(),
            Some(encrypted.as_str())
        );
        let (cleared, _) = apply(&after, json!({"ftp": {"password": ""}})).unwrap();
        assert_eq!(cleared.ftp.password_encrypted, None);
    }

    #[test]
    fn plain_ftp_warning_considers_secure_mode_from_the_same_patch() {
        let (after, warning) = apply(&stored(), json!({"ftpEnabled": true})).unwrap();
        assert!(after.ftp_enabled);
        assert_eq!(
            warning.as_deref(),
            Some("Обычный FTP передаёт данные, включая пароль, в открытом виде")
        );
        let (after, warning) = apply(
            &stored(),
            json!({"ftp": {"secure": "explicit"}, "ftpEnabled": true}),
        )
        .unwrap();
        assert!(after.ftp_enabled);
        assert!(warning.is_none());
    }

    async fn test_pool() -> SqlitePool {
        let dir = std::env::temp_dir().join(format!(
            "finflow-backup-settings-{}-{:?}",
            std::process::id(),
            std::thread::current().id()
        ));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let (pool, _) = finflow_core::open_and_migrate(&dir.join("t.db"))
            .await
            .unwrap();
        pool
    }

    #[tokio::test]
    async fn settings_round_trip_through_the_setting_table() {
        let pool = test_pool().await;
        // Пустая база — значения по умолчанию
        let empty = load(&pool).await.unwrap();
        assert!(empty.schedule_enabled);
        assert_eq!(empty.ftp.port, 21);
        assert_eq!(empty.ftp.password_encrypted, None);

        let (changed, _) = apply(
            &empty,
            json!({
                "scheduleEnabled": false, "scheduleTime": "03:15", "timeZone": "Asia/Tokyo",
                "localEnabled": false, "localKeepDays": 30, "ftpEnabled": true,
                "ftp": {"host": "nas.lan", "port": 990, "user": "u", "password": "п", "secure": "implicit", "remotePath": "/copies"},
            }),
        )
        .unwrap();
        save(&pool, &changed).await.unwrap();
        let loaded = load(&pool).await.unwrap();
        assert_eq!(loaded, changed);
        // Срок 0 сохраняется как 0 — «не удалять никогда»
        let (zero, _) = apply(&loaded, json!({"localKeepDays": 0})).unwrap();
        save(&pool, &zero).await.unwrap();
        assert_eq!(load(&pool).await.unwrap().local_keep_days, 0);

        // Ключи те же, что у прежнего приложения; пароль лежит зашифрованным и без пользователя
        let rows: Vec<(String, String)> =
            sqlx::query_as("SELECT key, value FROM Setting WHERE userId IS NULL AND key LIKE 'backup:%' ORDER BY key")
                .fetch_all(&pool)
                .await
                .unwrap();
        let keys: Vec<&str> = rows.iter().map(|(k, _)| k.as_str()).collect();
        assert!(
            keys.contains(&"backup:ftpPassword")
                && keys.contains(&"backup:timeZone")
                && keys.contains(&"backup:ftpRemotePath")
        );
        let stored_password = rows
            .iter()
            .find(|(k, _)| k == "backup:ftpPassword")
            .unwrap()
            .1
            .clone();
        assert_ne!(stored_password, "п");
        assert_eq!(decrypt_secret(b"test-key", &stored_password).unwrap(), "п");

        let runtime = load_runtime(&pool, b"test-key").await.unwrap();
        assert_eq!(runtime.ftp_password.as_deref(), Some("п"));
        // Чужой ключ: пароль считается незаданным, а не ошибкой
        let other = load_runtime(&pool, b"other-key").await.unwrap();
        assert_eq!(other.ftp_password, None);

        // Удаление пароля убирает строку
        let (cleared, _) = apply(&loaded, json!({"ftp": {"password": ""}})).unwrap();
        save(&pool, &cleared).await.unwrap();
        assert_eq!(load(&pool).await.unwrap().ftp.password_encrypted, None);
        let (left,): (i64,) =
            sqlx::query_as("SELECT count(*) FROM Setting WHERE key = 'backup:ftpPassword'")
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(left, 0);
    }
}
