//! Обновления с GitHub (решение владельца 12.12.2026, контракт R5-DESKTOP-CONTRACT, раздел 3м):
//! проверка последней публикации, выбор установщика, скачивание через зеркала и прямой URL.
//!
//! Проверка версии — прямой GitHub API (зеркала API не проксируют). Скачивание установщика —
//! кандидаты по очереди: прямой URL релиза и зеркала; выбирается первый ответивший.

use std::path::Path;
use std::time::Duration;

use serde::Deserialize;
use serde::Serialize;

pub const GITHUB_REPO: &str = "suzcuaru/FinStat";
pub const RELEASES_API: &str = "https://api.github.com/repos/suzcuaru/FinStat/releases/latest";
/// Зеркала, проверенные 12.12.2026 (206 на релиз-ассете); неработающие в список не входят.
pub const MIRRORS: &[&str] = &[
    "https://ghfast.top/",
    "https://gh-proxy.com/",
    "https://ghproxy.net/",
];
const ATTEMPT_TIMEOUT: Duration = Duration::from_secs(10);

/// Найденное обновление: версия тега, текст заметок, имя и URL установщика.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct UpdateInfo {
    pub version: String,
    pub notes: Option<String>,
    pub asset_name: String,
    pub asset_url: String,
}

#[derive(Debug, Deserialize)]
struct Release {
    tag_name: String,
    #[serde(default)]
    body: Option<String>,
    #[serde(default)]
    assets: Vec<Asset>,
}

#[derive(Debug, Deserialize)]
struct Asset {
    name: String,
    browser_download_url: String,
}

/// Кандидаты для скачивания: прямой URL и зеркала (префикс + URL).
pub fn download_candidates(url: &str) -> Vec<String> {
    let mut candidates = vec![url.to_owned()];
    for mirror in MIRRORS {
        candidates.push(format!("{mirror}{url}"));
    }
    candidates
}

/// Числовая версия тега (`v0.2.0` → (0, 2, 0); `v1.2` → (1, 2, 0));
/// тег без числовой версии — None.
pub fn parse_version(tag: &str) -> Option<(u64, u64, u64)> {
    let trimmed = tag.trim().trim_start_matches(['v', 'V']);
    let mut parts = trimmed.split('.');
    let major = parts.next()?.trim().parse().ok()?;
    let minor = parts.next()?.trim().parse().ok()?;
    let patch = parts
        .next()
        .and_then(|part| part.trim().parse().ok())
        .unwrap_or(0);
    Some((major, minor, patch))
}

/// Есть ли обновление: версия тега строго больше текущей.
pub fn is_newer(tag: &str, current: &str) -> bool {
    match (parse_version(tag), parse_version(current)) {
        (Some(a), Some(b)) => a > b,
        _ => false,
    }
}

/// Установщик из assets релиза: имя оканчивается на `x64-setup.exe` (сборка Tauri NSIS).
fn pick_installer(release: &Release) -> Option<&Asset> {
    release
        .assets
        .iter()
        .find(|asset| asset.name.to_lowercase().ends_with("x64-setup.exe"))
}

/// Проверка: последняя публикация GitHub; Some — если версия новее текущей.
/// Релизы не опубликованы (404) — обновления нет.
pub async fn check_update(current: &str) -> Result<Option<UpdateInfo>, String> {
    let client = client()?;
    let response = client
        .get(RELEASES_API)
        .send()
        .await
        .map_err(|e| format!("GitHub не отвечает: {e}"))?;
    if response.status() == reqwest::StatusCode::NOT_FOUND {
        return Ok(None);
    }
    let text = response
        .text()
        .await
        .map_err(|e| format!("Ответ GitHub не разобран: {e}"))?;
    let release: Release =
        serde_json::from_str(&text).map_err(|e| format!("Ответ GitHub не разобран: {e}"))?;
    let Some(asset) = pick_installer(&release) else {
        return Ok(None);
    };
    if !is_newer(&release.tag_name, current) {
        return Ok(None);
    }
    let asset_name = asset.name.clone();
    let asset_url = asset.browser_download_url.clone();
    Ok(Some(UpdateInfo {
        version: release.tag_name.trim_start_matches(['v', 'V']).to_owned(),
        notes: release.body,
        asset_name,
        asset_url,
    }))
}

/// Скачивание установщика: первый ответивший кандидат; файл пишется в `dest`.
pub async fn download_asset(url: &str, dest: &Path) -> Result<(), String> {
    let client = client()?;
    let mut last_error = String::new();
    for candidate in download_candidates(url) {
        let attempt = client.get(candidate.as_str()).send().await;
        match attempt {
            Ok(response) if response.status().is_success() => {
                let bytes = response
                    .bytes()
                    .await
                    .map_err(|e| format!("{candidate}: {e}"))?;
                std::fs::write(dest, bytes).map_err(|e| format!("{candidate}: {e}"))?;
                return Ok(());
            }
            Ok(response) => last_error = format!("{candidate}: HTTP {}", response.status()),
            Err(error) => last_error = format!("{candidate}: {error}"),
        }
    }
    Err(format!(
        "установщик не скачан ни из одного источника: {last_error}"
    ))
}

fn client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .timeout(ATTEMPT_TIMEOUT)
        .user_agent(concat!("FinStat/", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn version_comparison() {
        assert!(is_newer("v0.2.0", "0.1.0"));
        assert!(!is_newer("v0.1.0", "0.1.0"));
        assert!(!is_newer("v0.1.1", "0.2.0"));
        assert!(!is_newer("nightly", "0.1.0"));
        assert_eq!(parse_version("v1.2.3"), Some((1, 2, 3)));
        assert_eq!(parse_version("1.2"), Some((1, 2, 0)));
        assert_eq!(parse_version("beta"), None);
    }

    #[test]
    fn installer_asset_is_picked_by_suffix() {
        let release = Release {
            tag_name: "v0.2.0".into(),
            body: None,
            assets: vec![
                Asset {
                    name: "FinStat_0.2.0_amd64.deb".into(),
                    browser_download_url: "x".into(),
                },
                Asset {
                    name: "FinStat_0.2.0_x64-setup.exe".into(),
                    browser_download_url: "y".into(),
                },
            ],
        };
        let asset = pick_installer(&release).unwrap();
        assert_eq!(asset.name, "FinStat_0.2.0_x64-setup.exe");
        assert_eq!(asset.browser_download_url, "y");
    }

    #[test]
    fn release_without_installer_is_not_an_update() {
        let release = Release {
            tag_name: "v0.2.0".into(),
            body: None,
            assets: vec![],
        };
        assert!(pick_installer(&release).is_none());
    }

    #[test]
    fn download_candidates_include_direct_and_mirrors() {
        let url = "https://github.com/suzcuaru/FinStat/releases/download/v0.2.0/FinStat_0.2.0_x64-setup.exe";
        let candidates = download_candidates(url);
        assert_eq!(candidates[0], url);
        assert_eq!(candidates.len(), 1 + MIRRORS.len());
        assert!(candidates[1].starts_with("https://ghfast.top/https://github.com/"));
        assert!(candidates
            .last()
            .unwrap()
            .starts_with("https://ghproxy.net/https://github.com/"));
    }

    /// Сетевой smoke-тест (в обычном прогоне не запускается): GitHub API отвечает
    /// 404, пока релизы не опубликованы — обновление не найдено, ошибки нет.
    #[tokio::test]
    #[ignore = "сетевой smoke-тест GitHub API; запуск: cargo test -- --ignored"]
    async fn smoke_check_update_against_github() {
        let result = check_update("0.1.0").await;
        assert!(result.is_ok(), "{result:?}");
        println!("check_update(0.1.0): {:?}", result.unwrap());
    }
}
