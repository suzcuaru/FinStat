//! `manifest.json` — состояние каталога копий: каждая копия и её отправка на FTP,
//! время последнего планового прогона. Запись атомарная (временный файл + переименование).

use std::path::Path;

use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::now_iso;
use crate::AppError;

/// Состояние копии на FTP (`off` — FTP не используется для этой копии).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum FtpStatus {
    Off,
    Pending,
    Uploading,
    Uploaded,
    Failed,
}

impl FtpStatus {
    fn parse(value: &str) -> Self {
        match value {
            "pending" => Self::Pending,
            "uploading" => Self::Uploading,
            "uploaded" => Self::Uploaded,
            "failed" => Self::Failed,
            _ => Self::Off,
        }
    }
}

/// Отправка копии на FTP. `last_attempt_at` — служебное: пауза между повторами.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FtpState {
    pub status: FtpStatus,
    pub error: Option<String>,
    pub uploaded_at: Option<String>,
    pub last_attempt_at: Option<String>,
}

impl Default for FtpState {
    fn default() -> Self {
        Self {
            status: FtpStatus::Off,
            error: None,
            uploaded_at: None,
            last_attempt_at: None,
        }
    }
}

impl FtpState {
    /// То, что уходит клиенту: без служебного времени последней попытки.
    pub fn client_value(&self) -> Value {
        serde_json::json!({
            "status": self.status,
            "error": self.error,
            "uploadedAt": self.uploaded_at,
        })
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum BackupKind {
    Scheduled,
    Manual,
    Safety,
}

impl BackupKind {
    pub(crate) fn parse(value: &str) -> Option<Self> {
        match value {
            "scheduled" => Some(Self::Scheduled),
            "manual" => Some(Self::Manual),
            "safety" => Some(Self::Safety),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ManifestEntry {
    pub id: String,
    pub file_name: String,
    pub created_at: String,
    pub size_bytes: i64,
    pub kind: BackupKind,
    pub ftp: FtpState,
}

impl ManifestEntry {
    /// Запись по данным произвольного JSON: неверные поля заменяются значениями по умолчанию,
    /// запись без имени файла или даты отбрасывается.
    fn normalize(raw: &Value) -> Option<Self> {
        let file_name = raw.get("fileName")?.as_str()?.to_owned();
        let created_at = raw.get("createdAt")?.as_str()?.to_owned();
        Some(Self {
            id: raw
                .get("id")
                .and_then(Value::as_str)
                .map(str::to_owned)
                .unwrap_or_else(|| super::entry_id(&file_name)),
            file_name,
            created_at,
            size_bytes: raw
                .get("sizeBytes")
                .and_then(Value::as_i64)
                .filter(|v| *v >= 0)
                .unwrap_or(0),
            kind: raw
                .get("kind")
                .and_then(Value::as_str)
                .and_then(BackupKind::parse)
                .unwrap_or(BackupKind::Manual),
            ftp: FtpState {
                status: raw
                    .pointer("/ftp/status")
                    .and_then(Value::as_str)
                    .map(FtpStatus::parse)
                    .unwrap_or(FtpStatus::Off),
                error: raw
                    .pointer("/ftp/error")
                    .and_then(Value::as_str)
                    .map(str::to_owned),
                uploaded_at: raw
                    .pointer("/ftp/uploadedAt")
                    .and_then(Value::as_str)
                    .map(str::to_owned),
                last_attempt_at: raw
                    .pointer("/ftp/lastAttemptAt")
                    .and_then(Value::as_str)
                    .map(str::to_owned),
            },
        })
    }

    pub fn matches_file(file_name: &str) -> bool {
        super::file_pattern().is_match(file_name)
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Manifest {
    pub version: u64,
    /// Ключ последнего планового прогона «YYYY-MM-DD HH:mm» в поясе расписания.
    pub last_scheduled_run: Option<String>,
    pub backups: Vec<ManifestEntry>,
}

impl Default for Manifest {
    fn default() -> Self {
        Self {
            version: 1,
            last_scheduled_run: None,
            backups: Vec::new(),
        }
    }
}

impl Manifest {
    pub fn find(&self, backup_id: &str) -> Option<&ManifestEntry> {
        self.backups.iter().find(|e| e.id == backup_id)
    }

    /// Заменяет запись с тем же идентификатором или добавляет в конец.
    pub fn upsert(&mut self, entry: ManifestEntry) {
        match self.backups.iter_mut().find(|e| e.id == entry.id) {
            Some(existing) => *existing = entry,
            None => self.backups.push(entry),
        }
    }

    /// Запись для файла копии, которого нет в manifest (например, оставшегося от прошлого manifest'а).
    pub fn orphan(
        &self,
        dir: &Path,
        file_names: &[String],
        backup_id: &str,
    ) -> Option<ManifestEntry> {
        let known = |name: &str| self.backups.iter().any(|e| e.file_name == name);
        file_names
            .iter()
            .filter(|name| ManifestEntry::matches_file(name) && !known(name))
            .find(|name| super::entry_id(name) == backup_id)
            .map(|name| {
                let path = dir.join(name);
                let created = std::fs::metadata(&path)
                    .and_then(|m| m.modified())
                    .map(|t| {
                        chrono::DateTime::<chrono::Utc>::from(t)
                            .to_rfc3339_opts(chrono::SecondsFormat::Millis, true)
                    })
                    .unwrap_or_else(|_| now_iso());
                ManifestEntry {
                    id: super::entry_id(name),
                    file_name: name.clone(),
                    created_at: created,
                    size_bytes: std::fs::metadata(&path)
                        .map(|m| m.len() as i64)
                        .unwrap_or(0),
                    kind: BackupKind::Manual,
                    ftp: FtpState::default(),
                }
            })
    }
}

fn path(dir: &Path) -> std::path::PathBuf {
    dir.join("manifest.json")
}

/// Читает `manifest.json`; отсутствующий или повреждённый файл — пустой manifest.
pub fn read(dir: &Path) -> Manifest {
    let Ok(text) = std::fs::read_to_string(path(dir)) else {
        return Manifest::default();
    };
    let Ok(parsed) = serde_json::from_str::<Value>(&text) else {
        return Manifest::default();
    };
    let backups = parsed
        .get("backups")
        .and_then(Value::as_array)
        .map(|raw| raw.iter().filter_map(ManifestEntry::normalize).collect())
        .unwrap_or_default();
    Manifest {
        version: 1,
        last_scheduled_run: parsed
            .get("lastScheduledRun")
            .and_then(Value::as_str)
            .map(str::to_owned),
        backups,
    }
}

/// Записывает `manifest.json` атомарно.
pub fn write(dir: &Path, manifest: &Manifest) -> Result<(), AppError> {
    std::fs::create_dir_all(dir)
        .map_err(|e| AppError::internal(format!("Не удалось создать каталог копий: {e}")))?;
    let final_path = path(dir);
    let tmp = final_path.with_extension("json.tmp");
    let mut text = serde_json::to_string_pretty(manifest).unwrap_or_default();
    text.push('\n');
    std::fs::write(&tmp, text)
        .map_err(|e| AppError::internal(format!("Не удалось записать manifest.json: {e}")))?;
    std::fs::rename(&tmp, &final_path)
        .map_err(|e| AppError::internal(format!("Не удалось обновить manifest.json: {e}")))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn damaged_or_missing_manifest_is_empty() {
        let dir = std::env::temp_dir().join(format!("finflow-manifest-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        assert_eq!(read(&dir), Manifest::default());
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(path(&dir), "{ not json").unwrap();
        assert_eq!(read(&dir), Manifest::default());
        std::fs::write(path(&dir), "[1,2]").unwrap();
        assert_eq!(read(&dir), Manifest::default());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn entries_are_normalized_and_bad_ones_dropped() {
        let dir = std::env::temp_dir().join(format!("finflow-manifest-n-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(
            path(&dir),
            r#"{"version":1,"lastScheduledRun":"2026-12-01 00:00","backups":[
                {"fileName":"finflow-20261201-000000.json","createdAt":"2026-12-01T00:00:00.000Z","ftp":{"status":"weird","uploadedAt":"x"}},
                {"fileName":"finflow-20261201-000001.json","createdAt":"2026-12-01T00:00:01.000Z","sizeBytes":-5,"kind":"strange","ftp":{"status":"uploaded"}},
                {"fileName":"no-date.json"},
                "junk"
            ]}"#,
        )
        .unwrap();
        let manifest = read(&dir);
        assert_eq!(
            manifest.last_scheduled_run.as_deref(),
            Some("2026-12-01 00:00")
        );
        assert_eq!(manifest.backups.len(), 2);
        let first = &manifest.backups[0];
        assert_eq!(first.id, "finflow-20261201-000000");
        assert_eq!(first.kind, BackupKind::Manual);
        assert_eq!(first.ftp.status, FtpStatus::Off);
        assert_eq!(first.ftp.uploaded_at.as_deref(), Some("x"));
        let second = &manifest.backups[1];
        assert_eq!(second.size_bytes, 0);
        assert_eq!(second.ftp.status, FtpStatus::Uploaded);

        write(&dir, &manifest).unwrap();
        assert_eq!(read(&dir), manifest);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn only_backup_files_match_the_pattern() {
        assert!(ManifestEntry::matches_file("finflow-20261201-235959.json"));
        for name in [
            "manifest.json",
            "finflow-20261201-235959.json.tmp",
            "finflow-2026121-235959.json",
            "finflow-20261201-2359.json",
            "../finflow-20261201-235959.json",
            "finflow-20261201-23595a.json",
        ] {
            assert!(!ManifestEntry::matches_file(name), "{name}");
        }
    }
}
