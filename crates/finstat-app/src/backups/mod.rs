//! Резервные копии и восстановление: перенос `legacy/src/lib/finance/backups/**`
//! по контракту `legacy/agent-ctx/E3-E4-CONTRACT.md`. Логика без транспорта — сервер,
//! планировщик и приложение пользуются одними и теми же функциями.

pub mod actions;
pub mod ftp;
mod manifest;
pub mod schedule;
pub mod scheduler;
pub(crate) mod secret;
pub mod settings;
#[cfg(test)]
mod test_support;
pub mod upload;

pub use manifest::{BackupKind, FtpState, FtpStatus, Manifest, ManifestEntry};
pub use settings::{BackupSettings, RuntimeSettings};
pub use upload::UploadOutcome;

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, LazyLock, OnceLock};
use std::time::Duration;

use chrono::Utc;
use serde_json::{json, Map, Value};
use sha2::Digest as _;
use sqlx::sqlite::SqliteRow;
use sqlx::{
    Column as _, Decode, Row as _, Sqlite, SqliteConnection, SqlitePool, Type, ValueRef as _,
};
use tokio::sync::Mutex as AsyncMutex;

use crate::auth::{RateLimiter, UserRow};
use crate::ctx::{now_ms, parse_client_date, DateValue};
use crate::store::db;
use crate::AppError;

pub const BACKUP_FORMAT: &str = "finstat-backup";
/// Формат копий прежнего приложения: восстановление принимает оба (совместимость R5-5).
pub const LEGACY_BACKUP_FORMAT: &str = "finflow-backup";
pub const BACKUP_FORMAT_VERSION: u64 = 1;
/// Ответ на все запросы к API, кроме `getAuth` и самого восстановления, пока идёт восстановление.
pub const MAINTENANCE_MESSAGE: &str = "Идёт восстановление из резервной копии";
/// Копия сделана другой версией приложения.
pub const MIGRATIONS_MISMATCH: &str =
    "Копия сделана другой версией приложения: список миграций не совпадает с текущим";
const NOT_FOUND: &str = "Резервная копия не найдена";
const FILE_MISSING: &str = "Файл копии отсутствует локально";

/// Имена файлов копий: `finstat-<ГГГГММДД-ЧЧММСС>.json`; старые файлы
/// `finflow-<…>.json` тоже принимаются (совместимость R5-5).
static FILE_PATTERN: LazyLock<regex::Regex> =
    LazyLock::new(|| regex::Regex::new(r"^(?:finflow|finstat)-\d{8}-\d{6}\.json$").unwrap());

fn file_pattern() -> &'static regex::Regex {
    &FILE_PATTERN
}

fn entry_id(file_name: &str) -> String {
    file_name.trim_end_matches(".json").to_owned()
}

pub(crate) fn now_iso() -> String {
    iso(&Utc::now())
}

fn iso(at: &chrono::DateTime<Utc>) -> String {
    at.to_rfc3339_opts(chrono::SecondsFormat::Millis, true)
}

fn bad(message: impl Into<String>) -> AppError {
    AppError::bad_request(message)
}

// ─── Таблицы ───────────────────────────────────────────────────────────────

/// Таблица копии: поля дат и необязательные поля дат. Порядок — порядок вставки при восстановлении.
#[derive(Debug, Clone, Copy)]
struct TableSpec {
    name: &'static str,
    date_fields: &'static [&'static str],
    nullable_date_fields: &'static [&'static str],
}

const NONE: &[&str] = &[];

/// Таблицы в порядке вставки (пользователи раньше своих данных); удаление — в обратном порядке.
/// `_prisma_migrations`, `_finstat_migrations` и `Session` в копию не входят: сессии не переносятся.
const TABLES: &[TableSpec] = &[
    TableSpec {
        name: "User",
        date_fields: &["createdAt", "updatedAt"],
        nullable_date_fields: NONE,
    },
    TableSpec {
        name: "Account",
        date_fields: &["createdAt", "updatedAt"],
        nullable_date_fields: NONE,
    },
    TableSpec {
        name: "Category",
        date_fields: NONE,
        nullable_date_fields: NONE,
    },
    TableSpec {
        name: "Transaction",
        date_fields: &["date", "createdAt", "updatedAt"],
        nullable_date_fields: NONE,
    },
    TableSpec {
        name: "Budget",
        date_fields: NONE,
        nullable_date_fields: NONE,
    },
    TableSpec {
        name: "Goal",
        date_fields: &["createdAt", "updatedAt"],
        nullable_date_fields: &["deadline"],
    },
    TableSpec {
        name: "RecurringTransaction",
        date_fields: &["startDate", "createdAt", "updatedAt"],
        nullable_date_fields: &["endDate", "lastGenerated"],
    },
    TableSpec {
        name: "Setting",
        date_fields: &["updatedAt"],
        nullable_date_fields: NONE,
    },
    TableSpec {
        name: "CurrencyRate",
        date_fields: &["fetchedAt"],
        nullable_date_fields: NONE,
    },
    TableSpec {
        name: "Backup",
        date_fields: &["createdAt"],
        nullable_date_fields: NONE,
    },
    TableSpec {
        name: "AiChatMessage",
        date_fields: &["createdAt"],
        nullable_date_fields: NONE,
    },
    TableSpec {
        name: "LedgerAccount",
        date_fields: &["createdAt"],
        nullable_date_fields: NONE,
    },
    TableSpec {
        name: "Entry",
        date_fields: &["date", "createdAt"],
        nullable_date_fields: NONE,
    },
    TableSpec {
        name: "Posting",
        date_fields: NONE,
        nullable_date_fields: NONE,
    },
    TableSpec {
        name: "OutboxItem",
        date_fields: &["createdAt"],
        nullable_date_fields: NONE,
    },
    TableSpec {
        name: "ReceiptDraft",
        date_fields: &["createdAt"],
        nullable_date_fields: NONE,
    },
    TableSpec {
        name: "SyncState",
        date_fields: NONE,
        nullable_date_fields: NONE,
    },
];

fn is_date_field(spec: &TableSpec, column: &str) -> bool {
    spec.date_fields.contains(&column) || spec.nullable_date_fields.contains(&column)
}

// ─── Формат файла ──────────────────────────────────────────────────────────

/// Максимальное целое, которое JavaScript хранит точно.
const MAX_SAFE_INTEGER: i64 = 9_007_199_254_740_991;

/// Целое число без дробной части, как его напечатал бы JavaScript (`JSON.stringify`).
pub(crate) fn number_like_js(value: f64) -> Value {
    if value.fract() == 0.0 && value.abs() < 1e15 {
        json!(value as i64)
    } else {
        json!(value)
    }
}

/// Число в том виде, в каком его печатает JavaScript (ECMA-262, `Number::toString`).
fn js_number(value: &Value) -> String {
    let integer = value
        .as_i64()
        .filter(|i| i.unsigned_abs() <= MAX_SAFE_INTEGER as u64);
    if let Some(integer) = integer {
        return integer.to_string();
    }
    let float = value.as_f64().unwrap_or(0.0);
    if float == 0.0 {
        return "0".to_owned();
    }
    let sign = if float.is_sign_negative() { "-" } else { "" };
    // `{:e}` даёт кратчайшую запись, которая читается обратно в то же число
    let text = format!("{:e}", float.abs());
    let (mantissa, exponent) = text.split_once('e').unwrap_or((&text, "0"));
    let digits = mantissa.replace('.', "");
    let digits = digits.trim_end_matches('0');
    let digits = if digits.is_empty() { "0" } else { digits };
    let n = exponent.parse::<i32>().unwrap_or(0) + 1;
    let k = digits.len() as i32;
    let body = if (1..=21).contains(&n) && k <= n {
        format!("{digits}{}", "0".repeat((n - k) as usize))
    } else if (1..=21).contains(&n) {
        format!("{}.{}", &digits[..n as usize], &digits[n as usize..])
    } else if (-5..=0).contains(&n) {
        format!("0.{}{digits}", "0".repeat((-n) as usize))
    } else {
        let e = n - 1;
        if k == 1 {
            format!("{digits}e{e:+}")
        } else {
            format!("{}.{}e{e:+}", &digits[..1], &digits[1..])
        }
    };
    format!("{sign}{body}")
}

/// Канонический JSON: ключи объектов отсортированы — одинаковые данные дают одинаковую строку.
pub fn canonical_json(value: &Value) -> String {
    match value {
        Value::Object(map) => {
            let mut keys: Vec<&String> = map.keys().collect();
            keys.sort();
            let body: Vec<String> = keys
                .iter()
                .map(|key| {
                    format!(
                        "{}:{}",
                        serde_json::to_string(key).unwrap(),
                        canonical_json(&map[*key])
                    )
                })
                .collect();
            format!("{{{}}}", body.join(","))
        }
        Value::Array(items) => format!(
            "[{}]",
            items
                .iter()
                .map(canonical_json)
                .collect::<Vec<_>>()
                .join(",")
        ),
        Value::Number(_) => js_number(value),
        other => serde_json::to_string(other).unwrap_or_else(|_| "null".into()),
    }
}

/// SHA-256 канонического JSON таблиц копии.
pub fn compute_checksum(tables: &Value) -> String {
    hex(&sha2::Sha256::digest(canonical_json(tables).as_bytes()))
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// Разобрать и проверить файл копии: формат, версия, вид, контрольная сумма, список миграций.
/// Ошибка проверки — 400 с текстом на русском.
pub fn check_backup_file(parsed: &Value) -> Result<&Value, AppError> {
    let Value::Object(file) = parsed else {
        return Err(bad("Файл копии повреждён: это не объект JSON"));
    };
    if file.get("format").and_then(Value::as_str) != Some(BACKUP_FORMAT)
        && file.get("format").and_then(Value::as_str) != Some(LEGACY_BACKUP_FORMAT)
    {
        return Err(bad("Это не файл резервной копии FinStat"));
    }
    if file.get("version").and_then(Value::as_u64) != Some(BACKUP_FORMAT_VERSION) {
        return Err(bad("Неподдерживаемая версия формата копии"));
    }
    if !file
        .get("createdAt")
        .and_then(Value::as_str)
        .is_some_and(|s| chrono::DateTime::parse_from_rfc3339(s).is_ok())
    {
        return Err(bad("В файле копии нет корректной даты создания"));
    }
    if file.get("appVersion").and_then(Value::as_str).is_none() {
        return Err(bad("В файле копии нет версии приложения"));
    }
    if !file
        .get("kind")
        .and_then(Value::as_str)
        .is_some_and(|k| ["scheduled", "manual", "safety"].contains(&k))
    {
        return Err(bad("В файле копии неизвестный вид копии"));
    }
    let migrations_ok = file
        .get("migrations")
        .and_then(Value::as_array)
        .is_some_and(|a| a.iter().all(Value::is_string));
    if !migrations_ok {
        return Err(bad("В файле копии некорректный список миграций"));
    }
    let Some(tables) = file.get("tables").filter(|t| t.is_object()) else {
        return Err(bad("В файле копии нет данных таблиц"));
    };
    if !tables
        .as_object()
        .is_some_and(|t| t.values().all(Value::is_array))
    {
        return Err(bad("В файле копии таблицы должны быть массивами строк"));
    }
    let Some(checksum) = file.get("checksum").and_then(Value::as_str) else {
        return Err(bad("В файле копии нет контрольной суммы"));
    };
    if checksum != compute_checksum(tables) {
        return Err(bad(
            "Контрольная сумма не совпадает: файл повреждён или подменён",
        ));
    }
    Ok(parsed)
}

// ─── Хранилище копий ───────────────────────────────────────────────────────

/// Каталог копий `<DATA_DIR>/backups/app` с `manifest.json`, секрет установки и режим обслуживания.
#[derive(Debug, Clone)]
pub struct BackupStore {
    /// Корень данных: база, копии, секрет.
    pub data_dir: PathBuf,
    dir: PathBuf,
    app_version: String,
    /// На время восстановления приложение закрыто для остальных запросов.
    maintenance: Arc<AtomicBool>,
    /// Не даёт запустить два восстановления, две копии или две очистки одновременно.
    operation: Arc<AsyncMutex<()>>,
    /// Чтение-запись `manifest.json`.
    manifest_lock: Arc<AsyncMutex<()>>,
    /// Такт планировщика уже выполняется — повторный такт пропускается.
    ticking: Arc<AtomicBool>,
    /// Перебор пароля при восстановлении: 10 неудач за 15 минут, затем 429.
    pub(crate) restore_limiter: RateLimiter,
    /// Ключ шифрования секретов; читается при первом обращении.
    secret: Arc<OnceLock<Result<Vec<u8>, String>>>,
}

/// Каталог копий: `${DATA_DIR}/backups/app/` (контракт, раздел 2).
pub fn backups_dir(data_dir: &Path) -> PathBuf {
    data_dir.join("backups").join("app")
}

/// Значение поля даты при вставке: мс эпохи, исходный текст (если это не дата) или NULL.
enum DateBind {
    Ms(i64),
    Text(String),
    Null,
}

impl BackupStore {
    pub fn new(data_dir: impl Into<PathBuf>, app_version: &str) -> Self {
        let data_dir = data_dir.into();
        Self {
            dir: backups_dir(&data_dir),
            data_dir,
            app_version: app_version.to_owned(),
            maintenance: Arc::new(AtomicBool::new(false)),
            operation: Arc::new(AsyncMutex::new(())),
            manifest_lock: Arc::new(AsyncMutex::new(())),
            ticking: Arc::new(AtomicBool::new(false)),
            restore_limiter: RateLimiter::new(10, 15 * 60 * 1000),
            secret: Arc::new(OnceLock::new()),
        }
    }

    /// Каталог данных в том виде, в каком его показывает интерфейс.
    pub fn data_dir_label(&self) -> String {
        std::path::absolute(&self.data_dir)
            .unwrap_or_else(|_| self.data_dir.clone())
            .display()
            .to_string()
    }

    /// Путь к файлу копии по записи manifest (файл может отсутствовать).
    pub fn file_path_of(&self, entry: &ManifestEntry) -> PathBuf {
        self.dir.join(&entry.file_name)
    }

    pub fn is_maintenance(&self) -> bool {
        self.maintenance.load(Ordering::SeqCst)
    }

    /// Включает или выключает режим обслуживания вручную — только для проверок сервера.
    #[doc(hidden)]
    pub fn enter_maintenance(&self, on: bool) {
        self.maintenance.store(on, Ordering::SeqCst);
    }

    /// Ключ шифрования секретов: `FINSTAT_SECRET` (старая `FINFLOW_SECRET` тоже
    /// принимается), иначе файл `<DATA_DIR>/.finstat-secret` (старый `.finflow-secret`
    /// переименовывается при первом обращении).
    pub fn secret(&self) -> Result<Vec<u8>, AppError> {
        self.secret
            .get_or_init(|| secret::load_secret(&self.data_dir).map_err(|e| e.to_string()))
            .clone()
            .map_err(AppError::internal)
    }

    /// Имена файлов копий, соответствующих образцу, по алфавиту.
    pub(crate) fn file_names(&self) -> Vec<String> {
        let Ok(entries) = std::fs::read_dir(&self.dir) else {
            return Vec::new();
        };
        let mut names: Vec<String> = entries
            .filter_map(|e| e.ok())
            .map(|e| e.file_name().to_string_lossy().to_string())
            .filter(|n| file_pattern().is_match(n))
            .collect();
        names.sort();
        names
    }

    pub(crate) async fn read_manifest(&self) -> Manifest {
        let _guard = self.manifest_lock.lock().await;
        manifest::read(&self.dir)
    }

    /// Изменить `manifest.json` (чтение, изменение, атомарная запись — под блокировкой).
    pub(crate) async fn edit_manifest(
        &self,
        change: impl FnOnce(&mut Manifest),
    ) -> Result<(), AppError> {
        let _guard = self.manifest_lock.lock().await;
        let mut current = manifest::read(&self.dir);
        change(&mut current);
        manifest::write(&self.dir, &current)
    }

    /// Запись manifest по идентификатору копии; файл без записи регистрируется.
    pub(crate) async fn entry(&self, backup_id: &str) -> Option<ManifestEntry> {
        let _guard = self.manifest_lock.lock().await;
        let mut current = manifest::read(&self.dir);
        if let Some(found) = current.find(backup_id) {
            return Some(found.clone());
        }
        let names = self.file_names();
        let orphan = current.orphan(&self.dir, &names, backup_id)?;
        let entry = orphan.clone();
        current.upsert(orphan);
        let _ = manifest::write(&self.dir, &current);
        Some(entry)
    }

    /// Запись и путь к локальному файлу копии; файл должен существовать.
    pub async fn local_file(&self, backup_id: &str) -> Result<(ManifestEntry, PathBuf), AppError> {
        let entry = self
            .entry(backup_id)
            .await
            .ok_or_else(|| AppError::not_found(NOT_FOUND))?;
        let path = self.dir.join(&entry.file_name);
        if !path.is_file() {
            return Err(AppError::not_found(FILE_MISSING));
        }
        Ok((entry, path))
    }

    /// Создать копию: дамп всех таблиц, контрольная сумма, атомарная запись, запись в manifest.
    pub async fn create(&self, pool: &SqlitePool, kind: &str) -> Result<ManifestEntry, AppError> {
        let _guard = self.operation.lock().await;
        self.create_inner(pool, kind).await
    }

    /// То же без ожидания очереди — для того, кто уже держит `operation`.
    pub(crate) async fn create_inner(
        &self,
        pool: &SqlitePool,
        kind: &str,
    ) -> Result<ManifestEntry, AppError> {
        // Одна транзакция чтения: все таблицы снимаются с одного состояния базы
        let mut tx = pool.begin().await.map_err(db)?;
        let tables = dump_tables(&mut tx).await?;
        let migrations = applied_migrations_tx(&mut tx).await?;
        tx.commit().await.map_err(db)?;

        std::fs::create_dir_all(&self.dir)
            .map_err(|e| AppError::internal(format!("Не удалось создать каталог копий: {e}")))?;
        let (file_name, created_at) = self.unique_name().await?;
        let file = json!({
            "format": BACKUP_FORMAT,
            "version": BACKUP_FORMAT_VERSION,
            "createdAt": created_at,
            "appVersion": self.app_version,
            "migrations": migrations,
            "kind": kind,
            "checksum": compute_checksum(&tables),
            "tables": tables,
        });
        // Атомарная запись: временный файл, затем переименование
        let final_path = self.dir.join(&file_name);
        let tmp_path = self.dir.join(format!("{file_name}.tmp"));
        let body = serde_json::to_vec(&file).unwrap_or_default();
        tokio::fs::write(&tmp_path, &body)
            .await
            .map_err(|e| AppError::internal(format!("Не удалось записать копию: {e}")))?;
        tokio::fs::rename(&tmp_path, &final_path)
            .await
            .map_err(|e| {
                let _ = std::fs::remove_file(&tmp_path);
                AppError::internal(format!("Не удалось сохранить копию: {e}"))
            })?;
        let entry = ManifestEntry {
            id: entry_id(&file_name),
            file_name,
            created_at,
            size_bytes: body.len() as i64,
            kind: BackupKind::parse(kind).unwrap_or(BackupKind::Manual),
            ftp: FtpState::default(),
        };
        self.edit_manifest({
            let entry = entry.clone();
            move |manifest| manifest.upsert(entry)
        })
        .await?;
        Ok(entry)
    }

    /// Имя файла по моменту создания (UTC). Если за эту секунду копия уже создана,
    /// ждём следующей секунды, чтобы не перезаписать её.
    async fn unique_name(&self) -> Result<(String, String), AppError> {
        for _ in 0..10 {
            let now = Utc::now();
            let name = schedule::backup_file_name(&now);
            if !self.dir.join(&name).exists() {
                return Ok((name, iso(&now)));
            }
            tokio::time::sleep(Duration::from_millis(350)).await;
        }
        Err(AppError::internal("Не удалось выбрать имя файла копии"))
    }

    /// Список копий: записи manifest и файлы без записи; новые сверху.
    pub async fn list(&self) -> Vec<Value> {
        let manifest = self.read_manifest().await;
        let mut items: Vec<Value> = manifest
            .backups
            .iter()
            .map(|e| client_item(e, &self.dir))
            .collect();
        let names = self.file_names();
        let known: Vec<String> = manifest
            .backups
            .iter()
            .map(|e| e.file_name.clone())
            .collect();
        for name in names.iter().filter(|n| !known.contains(n)) {
            if let Some(entry) =
                manifest.orphan(&self.dir, std::slice::from_ref(name), &entry_id(name))
            {
                items.push(client_item(&entry, &self.dir));
            }
        }
        items.sort_by(|a, b| b["createdAt"].as_str().cmp(&a["createdAt"].as_str()));
        items
    }

    /// Прочитать и проверить локальный файл копии.
    pub(crate) async fn read_file(&self, backup_id: &str) -> Result<Value, AppError> {
        let (_, path) = self.local_file(backup_id).await?;
        let text = tokio::fs::read_to_string(&path)
            .await
            .map_err(|e| AppError::internal(format!("Не удалось прочитать копию: {e}")))?;
        let parsed: Value =
            serde_json::from_str(&text).map_err(|_| bad("Файл копии повреждён: это не JSON"))?;
        check_backup_file(&parsed).cloned()
    }

    /// Удалить только локальный файл копии; запись manifest и файл на FTP остаются.
    pub async fn delete(&self, backup_id: &str) -> Result<(), AppError> {
        let entry = self
            .entry(backup_id)
            .await
            .ok_or_else(|| AppError::not_found(NOT_FOUND))?;
        let path = self.dir.join(&entry.file_name);
        if path.exists() {
            tokio::fs::remove_file(&path)
                .await
                .map_err(|e| AppError::internal(format!("Не удалось удалить копию: {e}")))?;
        }
        Ok(())
    }

    /// Удалить локальные файлы копий старше `keep_days` дней (0 — не удалять никогда).
    /// Записи manifest остаются: они хранят состояние отправки на FTP.
    pub async fn cleanup(&self, keep_days: i64) -> Result<usize, AppError> {
        let _guard = self.operation.lock().await;
        self.cleanup_inner(keep_days).await
    }

    pub(crate) async fn cleanup_inner(&self, keep_days: i64) -> Result<usize, AppError> {
        let manifest = self.read_manifest().await;
        let mut removed = 0;
        for id in schedule::select_expired(&manifest.backups, now_ms(), keep_days) {
            let Some(entry) = manifest.find(&id) else {
                continue;
            };
            let path = self.dir.join(&entry.file_name);
            if !path.exists() {
                continue;
            }
            match tokio::fs::remove_file(&path).await {
                Ok(()) => removed += 1,
                Err(e) => eprintln!("backups: не удалось удалить файл {}: {e}", entry.file_name),
            }
        }
        Ok(removed)
    }

    /// Восстановить базу из копии (контракт, раздел 3). Пароль администратора проверяет
    /// вызывающий код. `keep_session_id` — хранимый идентификатор сессии администратора,
    /// которая должна остаться действительной.
    ///
    /// Работает в отдельной задаче: обрыв соединения с клиентом не оставляет базу наполовину
    /// заменённой и не держит режим обслуживания.
    pub async fn restore(
        &self,
        pool: &SqlitePool,
        backup_id: &str,
        admin: &UserRow,
        keep_session_id: &str,
    ) -> Result<Value, AppError> {
        // Блокировка принадлежит задаче восстановления: она переезжает туда вместе с очередью
        let operation = Arc::clone(&self.operation);
        let _guard = operation.lock_owned().await;
        // Файл проверяется до включения обслуживания, чтобы 400 не оставил следа
        let file = self.read_file(backup_id).await?;
        let current = applied_migrations(pool).await?;
        let file_migrations: Vec<String> = file["migrations"]
            .as_array()
            .map(|a| {
                a.iter()
                    .filter_map(Value::as_str)
                    .map(str::to_owned)
                    .collect()
            })
            .unwrap_or_default();
        if !same_migrations(&file_migrations, &current) {
            return Err(bad(MIGRATIONS_MISMATCH));
        }
        // Страховочная копия текущего состояния — до каких-либо изменений
        self.create_inner(pool, "safety").await?;
        let store = self.clone();
        let pool = pool.clone();
        let admin_id = admin.id.clone();
        let keep = keep_session_id.to_owned();
        let task = tokio::spawn(async move {
            // Очередь остаётся занятой, пока задача не закончит восстановление
            let _guard = _guard;
            store.maintenance.store(true, Ordering::SeqCst);
            let _reset = ResetOnDrop(store.maintenance.clone());
            let restored = store.replace_data(&pool, &file, &admin_id, &keep).await?;
            Ok::<Value, AppError>(json!({ "success": true, "restored": restored }))
        });
        match task.await {
            Ok(value) => value,
            Err(error) => Err(AppError::internal(format!(
                "Восстановление прервано: {error}"
            ))),
        }
    }

    /// Замена данных в одной транзакции: удаление в порядке, безопасном для внешних ключей,
    /// затем вставка в порядке зависимостей; в конце — остатки счетов из журнала и его проверка.
    async fn replace_data(
        &self,
        pool: &SqlitePool,
        file: &Value,
        admin_id: &str,
        keep_session_id: &str,
    ) -> Result<Value, AppError> {
        let tables = file["tables"]
            .as_object()
            .ok_or_else(|| bad("В файле копии нет данных таблиц"))?;
        let mut tx = pool.begin().await.map_err(db)?;
        let outcome = async {
            sqlx::query("PRAGMA defer_foreign_keys = ON")
                .execute(&mut *tx)
                .await
                .map_err(db)?;

            // 1. Удаление в порядке, обратном зависимостям (User — отдельно, см. ниже)
            for spec in TABLES.iter().rev().filter(|s| s.name != "User") {
                let sql = format!("DELETE FROM \"{}\"", spec.name);
                sqlx::query(&sql).execute(&mut *tx).await.map_err(db)?;
            }
            // 2. Сессии: все, кроме сессии администратора, выполняющего восстановление
            sqlx::query("DELETE FROM Session WHERE id <> ?")
                .bind(keep_session_id)
                .execute(&mut *tx)
                .await
                .map_err(db)?;
            // 3. Пользователи: все, кроме текущего администратора
            sqlx::query("DELETE FROM User WHERE id <> ?")
                .bind(admin_id)
                .execute(&mut *tx)
                .await
                .map_err(db)?;

            // 4. Вставка в порядке зависимостей
            for spec in TABLES {
                let Some(rows) = tables.get(spec.name).and_then(Value::as_array) else {
                    continue;
                };
                let columns = table_columns(&mut tx, spec.name).await?;
                for row in rows {
                    insert_row(&mut tx, spec, &columns, row, admin_id).await?;
                }
            }

            // 4а. Копия без журнала (снята до первой загрузки данных): остатки счетов в ней
            // единственный источник вводных остатков, поэтому журнал строится до пересчёта
            let user_ids: Vec<String> = tables
                .get("User")
                .and_then(Value::as_array)
                .map(|rows| {
                    rows.iter()
                        .filter_map(|row| row["id"].as_str().map(str::to_owned))
                        .collect()
                })
                .unwrap_or_default();
            for user_id in &user_ids {
                crate::store::ensure_ledger_tx(&mut tx, user_id).await?;
            }
            // 5. Остатки счетов всегда производная журнала
            finstat_core::refresh_account_balances(&mut tx, &[], None)
                .await
                .map_err(|e| AppError::internal(format!("Не удалось пересчитать остатки: {e}")))?;
            // 6. Целостность журнала: каждая запись должна сходиться в ноль
            let integrity = finstat_core::ledger_integrity(&mut tx, None)
                .await
                .map_err(|e| AppError::internal(format!("Не удалось проверить журнал: {e}")))?;
            if integrity.unbalanced_entries > 0 {
                return Err(AppError::internal(
                    "В копии журнал проводок не сходится: восстановление отменено",
                ));
            }
            Ok::<(), AppError>(())
        }
        .await;
        match outcome {
            Ok(()) => tx.commit().await.map_err(db)?,
            Err(error) => {
                let _ = tx.rollback().await;
                // Транзакция откатилась: база осталась прежней
                return Err(match error.message.starts_with("В копии журнал") {
                    true => error,
                    false => AppError::internal(format!(
                        "Не удалось восстановить копию: {}",
                        error.message
                    )),
                });
            }
        }
        let count = |table: &str| {
            tables
                .get(table)
                .and_then(Value::as_array)
                .map(|rows| rows.len())
                .unwrap_or(0)
        };
        Ok(json!({
            "createdAt": file["createdAt"],
            "users": count("User"),
            "accounts": count("Account"),
            "transactions": count("Transaction"),
        }))
    }
}

/// Снимает режим обслуживания, даже если восстановление прервано паникой.
struct ResetOnDrop(Arc<AtomicBool>);

impl Drop for ResetOnDrop {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

/// Форма копии для клиента (контракт, раздел 4).
fn client_item(entry: &ManifestEntry, dir: &Path) -> Value {
    let path = dir.join(&entry.file_name);
    let local = path.is_file();
    let size = std::fs::metadata(&path)
        .map(|m| m.len() as i64)
        .unwrap_or(entry.size_bytes);
    json!({
        "id": entry.id,
        "fileName": entry.file_name,
        "createdAt": entry.created_at,
        "sizeBytes": size,
        "kind": entry.kind,
        "local": local,
        "ftp": entry.ftp.client_value(),
    })
}

fn same_migrations(a: &[String], b: &[String]) -> bool {
    let mut left = a.to_vec();
    let mut right = b.to_vec();
    left.sort();
    right.sort();
    left == right
}

/// Имена применённых миграций — сравниваются при восстановлении.
pub async fn applied_migrations(pool: &SqlitePool) -> Result<Vec<String>, AppError> {
    let mut conn = pool.acquire().await.map_err(db)?;
    applied_migrations_tx(&mut conn).await
}

async fn applied_migrations_tx(tx: &mut SqliteConnection) -> Result<Vec<String>, AppError> {
    let rows: Vec<(String,)> = sqlx::query_as("SELECT name FROM _finstat_migrations ORDER BY name")
        .fetch_all(&mut *tx)
        .await
        .map_err(db)?;
    let mut names: Vec<String> = rows.into_iter().map(|(name,)| name).collect();
    // База, мигрированная Prisma и ещё не тронутая нашим журналом
    if let Ok(extra) = sqlx::query_as::<_, (String,)>(
        "SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL",
    )
    .fetch_all(&mut *tx)
    .await
    {
        for (name,) in extra {
            if !names.contains(&name) {
                names.push(name);
            }
        }
    }
    names.sort();
    Ok(names)
}

/// Все строки таблицы; поля дат — строки ISO, логические поля — `true`/`false`.
async fn dump_tables(tx: &mut SqliteConnection) -> Result<Value, AppError> {
    let mut tables = Map::new();
    for spec in TABLES {
        let booleans = boolean_columns(tx, spec.name).await?;
        let sql = format!("SELECT * FROM \"{}\"", spec.name);
        let rows: Vec<SqliteRow> = sqlx::query(&sql).fetch_all(&mut *tx).await.map_err(db)?;
        let mut out = Vec::with_capacity(rows.len());
        for row in rows {
            let mut object = Map::new();
            for (i, column) in row.columns().iter().enumerate() {
                let name = column.name();
                let value = cell(&row, i, booleans.contains(name), is_date_field(spec, name))?;
                object.insert(name.to_owned(), value);
            }
            out.push(Value::Object(object));
        }
        tables.insert(spec.name.to_owned(), Value::Array(out));
    }
    Ok(Value::Object(tables))
}

/// Столбцы таблицы с объявленным типом `BOOLEAN`: в файле копии они записываются как `true`/`false`.
async fn boolean_columns(
    tx: &mut SqliteConnection,
    table: &str,
) -> Result<BTreeSet<String>, AppError> {
    let rows: Vec<(String, String)> = sqlx::query_as("SELECT name, type FROM pragma_table_info(?)")
        .bind(table)
        .fetch_all(&mut *tx)
        .await
        .map_err(db)?;
    Ok(rows
        .into_iter()
        .filter(|(_, kind)| kind.eq_ignore_ascii_case("BOOLEAN"))
        .map(|(name, _)| name)
        .collect())
}

/// Имена столбцов таблицы в базе.
async fn table_columns(tx: &mut SqliteConnection, table: &str) -> Result<Vec<String>, AppError> {
    let rows: Vec<(String,)> = sqlx::query_as("SELECT name FROM pragma_table_info(?)")
        .bind(table)
        .fetch_all(&mut *tx)
        .await
        .map_err(db)?;
    Ok(rows.into_iter().map(|(name,)| name).collect())
}

fn unreadable(error: impl std::fmt::Display) -> AppError {
    AppError::internal(format!("Не удалось прочитать данные базы: {error}"))
}

/// Значение ячейки → JSON. Даты приводятся к строкам ISO — как их отдал бы прежний сервер.
fn cell(row: &SqliteRow, index: usize, boolean: bool, date: bool) -> Result<Value, AppError> {
    let raw = row.try_get_raw(index).map_err(unreadable)?;
    let info = raw.type_info();
    let value = if raw.is_null() {
        Value::Null
    } else if *info == <i64 as Type<Sqlite>>::type_info() {
        let integer: i64 = <i64 as Decode<Sqlite>>::decode(raw).map_err(unreadable)?;
        if boolean {
            json!(integer != 0)
        } else {
            json!(integer)
        }
    } else if *info == <f64 as Type<Sqlite>>::type_info() {
        number_like_js(<f64 as Decode<Sqlite>>::decode(raw).map_err(unreadable)?)
    } else if *info == <String as Type<Sqlite>>::type_info() {
        json!(<String as Decode<Sqlite>>::decode(raw).map_err(unreadable)?)
    } else if *info == <Vec<u8> as Type<Sqlite>>::type_info() {
        json!(<Vec<u8> as Decode<Sqlite>>::decode(raw).map_err(unreadable)?)
    } else {
        Value::Null
    };
    Ok(if date { date_to_iso(&value) } else { value })
}

/// Поле даты из базы → строка ISO. Текст, который не разбирается как дата, остаётся как есть.
fn date_to_iso(value: &Value) -> Value {
    match value {
        Value::Number(n) => json!(DateValue::Ms(n.as_i64().unwrap_or(0)).to_iso()),
        Value::String(text) => match parse_client_date(text) {
            Some(at) => json!(at.to_rfc3339_opts(chrono::SecondsFormat::Millis, true)),
            None => value.clone(),
        },
        other => other.clone(),
    }
}

fn date_bind(value: &Value) -> DateBind {
    match value {
        Value::Null => DateBind::Null,
        Value::Number(n) => n.as_i64().map(DateBind::Ms).unwrap_or(DateBind::Null),
        Value::String(text) if text.trim().is_empty() => DateBind::Null,
        Value::String(text) => match parse_client_date(text) {
            Some(at) => DateBind::Ms(at.timestamp_millis()),
            None => DateBind::Text(text.clone()),
        },
        _ => DateBind::Null,
    }
}

/// Значение JSON → параметр SQL.
fn bind_value<'q>(
    query: sqlx::query::Query<'q, Sqlite, sqlx::sqlite::SqliteArguments<'q>>,
    value: &'q Value,
) -> sqlx::query::Query<'q, Sqlite, sqlx::sqlite::SqliteArguments<'q>> {
    match value {
        Value::Null => query.bind(Option::<i64>::None),
        Value::Bool(flag) => query.bind(*flag),
        Value::Number(n) => match n.as_i64() {
            Some(integer) => query.bind(integer),
            None => query.bind(n.as_f64().unwrap_or(0.0)),
        },
        Value::String(text) => query.bind(text.as_str()),
        Value::Array(_) | Value::Object(_) => query.bind(value.to_string()),
    }
}

/// Вставить строку копии. Строка текущего администратора обновляется без хеша пароля:
/// администратор остаётся со своим паролем, сессия и вход сохраняются.
async fn insert_row(
    tx: &mut SqliteConnection,
    spec: &'static TableSpec,
    columns: &[String],
    row: &Value,
    admin_id: &str,
) -> Result<(), AppError> {
    let Some(object) = row.as_object() else {
        return Err(AppError::internal(format!(
            "строка таблицы {} — не объект",
            spec.name
        )));
    };
    let names: Vec<&str> = object.keys().map(String::as_str).collect();
    if let Some(unknown) = names.iter().find(|n| !columns.iter().any(|c| c == *n)) {
        return Err(AppError::internal(format!(
            "неизвестный столбец {unknown} в таблице {}",
            spec.name
        )));
    }
    let update_admin =
        spec.name == "User" && object.get("id").and_then(Value::as_str) == Some(admin_id);
    if spec.name == "User" && object.get("id").and_then(Value::as_str).is_none() {
        return Err(AppError::internal(
            "в копии есть пользователь без идентификатора",
        ));
    }
    let names: Vec<&str> = if update_admin {
        names
            .into_iter()
            .filter(|n| *n != "id" && *n != "passwordHash")
            .collect()
    } else {
        names
    };
    if names.is_empty() {
        return Ok(());
    }
    let quoted = || {
        names
            .iter()
            .map(|n| format!("\"{n}\""))
            .collect::<Vec<_>>()
            .join(", ")
    };
    let sql = if update_admin {
        format!(
            "UPDATE \"User\" SET {} WHERE id = ?",
            names
                .iter()
                .map(|n| format!("\"{n}\" = ?"))
                .collect::<Vec<_>>()
                .join(", ")
        )
    } else {
        format!(
            "INSERT INTO \"{}\" ({}) VALUES ({})",
            spec.name,
            quoted(),
            vec!["?"; names.len()].join(",")
        )
    };
    let mut query = sqlx::query(&sql);
    for name in &names {
        let value = &object[*name];
        query = if is_date_field(spec, name) {
            match date_bind(value) {
                DateBind::Ms(ms) => query.bind(ms),
                DateBind::Text(text) => query.bind(text),
                DateBind::Null => query.bind(Option::<String>::None),
            }
        } else {
            bind_value(query, value)
        };
    }
    let result = if update_admin {
        query.bind(admin_id).execute(&mut *tx).await
    } else {
        query.execute(&mut *tx).await
    };
    result.map_err(|e| {
        AppError::internal(format!("не удалось вставить строку в {}: {e}", spec.name))
    })?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sorted_json(text: &str) -> String {
        canonical_json(&serde_json::from_str(text).unwrap())
    }

    #[test]
    fn canonical_json_sorts_keys_and_prints_numbers_like_javascript() {
        assert_eq!(
            sorted_json(r#"{"b":[1,2.5,"x",null,true],"a":{"d":"ы","c":[]}}"#),
            r#"{"a":{"c":[],"d":"ы"},"b":[1,2.5,"x",null,true]}"#
        );
        for (text, expected) in [
            ("100.0", "100"),
            ("25.5", "25.5"),
            ("0.1", "0.1"),
            ("0.3333333333333333", "0.3333333333333333"),
            ("1e21", "1e+21"),
            ("1e20", "100000000000000000000"),
            ("1e-7", "1e-7"),
            ("0.000001", "0.000001"),
            ("1.5e-7", "1.5e-7"),
            ("-0.0", "0"),
            ("123456789012345670000", "123456789012345670000"),
            ("9007199254740993", "9007199254740992"),
        ] {
            assert_eq!(sorted_json(text), expected, "{text}");
        }
    }

    #[test]
    fn checksum_depends_on_data_not_on_key_order() {
        let a = sorted_json(r#"{"User":[{"id":"u","name":"a"}],"Account":[]}"#);
        let b = sorted_json(r#"{"Account":[],"User":[{"name":"a","id":"u"}]}"#);
        assert_eq!(a, b);
        let tables = serde_json::from_str::<Value>(r#"{"User":[{"id":"u"}]}"#).unwrap();
        assert_eq!(compute_checksum(&tables).len(), 64);
    }

    /// База, где у пользователя есть счёт с остатком, но журнала ещё нет —
    /// так выглядит база старого формата сразу после миграций.
    async fn pool_with_unjournaled_account(tag: &str) -> (SqlitePool, PathBuf) {
        let dir =
            std::env::temp_dir().join(format!("finstat-restore-test-{tag}-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let (pool, _) = finstat_core::open_and_migrate(&dir.join("t.db"))
            .await
            .unwrap();
        let now = now_ms();
        sqlx::query(
            "INSERT INTO User (id, name, passwordHash, role, onboardingCompleted, aiEnabled, transactionPeriod, aiProviders, activeAiProvider, createdAt, updatedAt)
             VALUES ('u-restore', 'restore-test', 'x', 'admin', 1, 0, 'this-month', '[]', '', ?, ?)",
        )
        .bind(now)
        .bind(now)
        .execute(&pool)
        .await
        .unwrap();
        sqlx::query(
            "INSERT INTO Account (id, name, type, balance, currency, color, excludeFromBalance, createdAt, updatedAt, userId)
             VALUES ('a-restore', 'Тестовый счёт', 'cash', 1250.5, 'RUB', '#123456', 0, ?, ?, 'u-restore')",
        )
        .bind(now)
        .bind(now)
        .execute(&pool)
        .await
        .unwrap();
        (pool, dir)
    }

    #[tokio::test]
    async fn prepare_ledgers_builds_missing_journal_once() {
        let (pool, dir) = pool_with_unjournaled_account("prepare").await;
        assert_eq!(crate::store::prepare_ledgers(&pool).await.unwrap(), 1);
        let (entries,): (i64,) =
            sqlx::query_as("SELECT count(*) FROM Entry WHERE userId = 'u-restore'")
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(entries, 1, "вводный остаток становится записью журнала");
        let mut probe = pool.acquire().await.unwrap();
        let integrity = finstat_core::ledger_integrity(&mut probe, None)
            .await
            .unwrap();
        drop(probe);
        assert!(integrity.mismatches.is_empty());
        assert_eq!(crate::store::prepare_ledgers(&pool).await.unwrap(), 0);
        let _ = std::fs::remove_dir_all(dir);
    }

    /// Копия, снятая до постройки журнала, не должна обнулять остатки при восстановлении.
    #[tokio::test]
    async fn restore_of_copy_without_journal_keeps_balances() {
        let (pool, dir) = pool_with_unjournaled_account("restore").await;
        let store = BackupStore::new(&dir, "0.1.0-test");
        let entry = store.create_inner(&pool, "manual").await.unwrap();
        let file = store.read_file(&entry.id).await.unwrap();
        for table in ["LedgerAccount", "Entry", "Posting"] {
            assert!(
                file["tables"][table]
                    .as_array()
                    .unwrap()
                    .iter()
                    .all(|row| { row["userId"].as_str() != Some("u-restore") && table != "Entry" }),
                "в копии нет журнала пользователя: {table}"
            );
        }
        let admin = crate::auth::find_user(&pool, "u-restore")
            .await
            .unwrap()
            .unwrap();
        store
            .restore(&pool, &entry.id, &admin, "keep")
            .await
            .unwrap();
        let (balance, entries): (f64, i64) = sqlx::query_as(
            "SELECT a.balance, (SELECT count(*) FROM Entry e WHERE e.userId = a.userId)
             FROM Account a WHERE a.id = 'a-restore'",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(balance, 1250.5, "остаток счёта переживает восстановление");
        assert!(entries > 0, "журнал построен при восстановлении");
        let mut probe = pool.acquire().await.unwrap();
        let integrity = finstat_core::ledger_integrity(&mut probe, None)
            .await
            .unwrap();
        assert!(integrity.mismatches.is_empty());
        assert_eq!(integrity.unbalanced_entries, 0);
        let _ = std::fs::remove_dir_all(dir);
    }

    /// Контрольная строка из прежней реализации (`canonicalJson` на JavaScript).
    #[test]
    fn checksum_matches_the_javascript_implementation() {
        let tables = serde_json::from_str::<Value>(
            r#"{"Account":[{"balance":100,"name":"Наличные","excludeFromBalance":false}],"Entry":[]}"#,
        )
        .unwrap();
        let digest = sha2::Sha256::digest(
            r#"{"Account":[{"balance":100,"excludeFromBalance":false,"name":"Наличные"}],"Entry":[]}"#.as_bytes(),
        );
        assert_eq!(compute_checksum(&tables), hex(&digest));
    }

    fn file(tables: Value) -> Value {
        json!({
            "format": BACKUP_FORMAT, "version": 1, "createdAt": "2026-12-01T10:00:00.000Z", "appVersion": "0.1.0",
            "migrations": ["a"], "kind": "manual", "checksum": compute_checksum(&tables), "tables": tables,
        })
    }

    /// Совместимость R5-5: копия старого формата принимается при проверке.
    #[test]
    fn legacy_backup_format_is_accepted() {
        let mut old = file(json!({ "User": [] }));
        old["format"] = json!(LEGACY_BACKUP_FORMAT);
        assert!(check_backup_file(&old).is_ok());
    }

    #[test]
    fn file_check_rejects_tampering_with_russian_texts() {
        let tables = json!({ "User": [] });
        assert!(check_backup_file(&file(tables.clone())).is_ok());
        let mut broken = file(tables);
        broken["tables"] = json!({ "User": [{ "id": "x" }] });
        assert_eq!(
            check_backup_file(&broken).unwrap_err().message,
            "Контрольная сумма не совпадает: файл повреждён или подменён"
        );

        let cases: Vec<(&str, Value, &str)> = vec![
            ("format", json!("x"), "Это не файл резервной копии FinStat"),
            ("version", json!(2), "Неподдерживаемая версия формата копии"),
            (
                "createdAt",
                json!("yesterday"),
                "В файле копии нет корректной даты создания",
            ),
            (
                "appVersion",
                json!(1),
                "В файле копии нет версии приложения",
            ),
            (
                "kind",
                json!("other"),
                "В файле копии неизвестный вид копии",
            ),
            (
                "migrations",
                json!(["a", 1]),
                "В файле копии некорректный список миграций",
            ),
            ("tables", json!("nope"), "В файле копии нет данных таблиц"),
            ("checksum", json!(5), "В файле копии нет контрольной суммы"),
        ];
        let not_object = json!([]);
        assert_eq!(
            check_backup_file(&not_object).unwrap_err().message,
            "Файл копии повреждён: это не объект JSON"
        );
        for (field, value, expected) in cases {
            let mut wrong = file(json!({ "User": [] }));
            wrong[field] = value;
            assert_eq!(
                check_backup_file(&wrong).unwrap_err().message,
                expected,
                "{field}"
            );
        }
        let mut not_arrays = file(json!({ "User": [] }));
        not_arrays["tables"] = json!({ "User": {} });
        assert_eq!(
            check_backup_file(&not_arrays).unwrap_err().message,
            "В файле копии таблицы должны быть массивами строк"
        );
    }

    #[test]
    fn migration_lists_compare_as_sets() {
        assert!(same_migrations(
            &["b".into(), "a".into()],
            &["a".into(), "b".into()]
        ));
        assert!(!same_migrations(&["a".into()], &["a".into(), "b".into()]));
    }

    #[test]
    fn dates_round_trip_and_keep_unparseable_text() {
        assert_eq!(
            date_to_iso(&json!(1_768_435_200_000i64)),
            json!("2026-01-15T00:00:00.000Z")
        );
        assert_eq!(
            date_to_iso(&json!("2026-01-15T00:00:00.000Z")),
            json!("2026-01-15T00:00:00.000Z")
        );
        assert_eq!(date_to_iso(&json!("не дата")), json!("не дата"));
        assert_eq!(date_to_iso(&Value::Null), Value::Null);
        assert!(matches!(
            date_bind(&json!("2026-01-15T00:00:00.000Z")),
            DateBind::Ms(1_768_435_200_000)
        ));
        assert!(matches!(date_bind(&json!("")), DateBind::Null));
        assert!(matches!(date_bind(&Value::Null), DateBind::Null));
        assert!(matches!(date_bind(&json!("не дата")), DateBind::Text(_)));
    }
}
