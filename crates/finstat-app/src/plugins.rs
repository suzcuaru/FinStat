//! Каталог плагинов (решение владельца 12.12.2026, контракт R5-DESKTOP-CONTRACT, раздел 3н):
//! магазин берётся из репозитория `suzcuaru/finstat-plugins` (каталог `catalog/catalog.json`,
//! схема 1). Плагин предлагается, если его `minAppVersion` не больше версии приложения.
//!
//! Каталог пока пуст (`plugins: []`) — механизм готов; заполняется публикацией плагинов.

use serde::Deserialize;
use serde::Serialize;

/// Прямой URL каталога (проверен fetchable 12.12.2026).
pub const CATALOG_URL: &str =
    "https://raw.githubusercontent.com/suzcuaru/finstat-plugins/main/catalog/catalog.json";
/// Поддерживаемая схема каталога.
pub const CATALOG_SCHEMA: i64 = 1;

/// Плагин из каталога. Поля каталога — camelCase (`minAppVersion`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Plugin {
    pub id: String,
    pub name: String,
    pub description: String,
    pub version: String,
    pub min_app_version: String,
}

/// Каталог: схема, дата обновления, список плагинов.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Catalog {
    pub schema: i64,
    #[serde(default)]
    pub updated: Option<String>,
    #[serde(default)]
    pub plugins: Vec<Plugin>,
}

/// Разбор каталога: схема должна быть 1; иначе ошибка.
pub fn parse_catalog(text: &str) -> Result<Catalog, String> {
    let catalog: Catalog =
        serde_json::from_str(text).map_err(|e| format!("Каталог плагинов не разобран: {e}"))?;
    if catalog.schema != CATALOG_SCHEMA {
        return Err(format!(
            "Неподдерживаемая схема каталога: {0} (ожидается {1})",
            catalog.schema, CATALOG_SCHEMA
        ));
    }
    Ok(catalog)
}

/// Плагин предлагается, если его минимальная версия не больше версии приложения.
/// Нечисловая/пустая версия считается минимальной (0.0.0) — плагин предлагается.
pub fn is_available(plugin: &Plugin, app_version: &str) -> bool {
    let min = crate::update::parse_version(&plugin.min_app_version).unwrap_or((0, 0, 0));
    let current = crate::update::parse_version(app_version).unwrap_or((0, 0, 0));
    min <= current
}

/// Загрузить каталог: прямой URL, разбор с проверкой схемы.
pub async fn fetch_catalog() -> Result<Catalog, String> {
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(10))
        .user_agent(concat!("FinStat/", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|e| e.to_string())?;
    let response = client
        .get(CATALOG_URL)
        .send()
        .await
        .map_err(|e| format!("Каталог плагинов не отвечает: {e}"))?;
    if !response.status().is_success() {
        return Err(format!("Каталог плагинов: HTTP {}", response.status()));
    }
    let text = response
        .text()
        .await
        .map_err(|e| format!("Ответ каталога не разобран: {e}"))?;
    parse_catalog(&text)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Фикстура каталога схема 1 (как в `suzcuaru/finstat-plugins`).
    const FIXTURE: &str = r#"{
        "schema": 1,
        "updated": "2026-12-12",
        "plugins": [
            {
                "id": "t-investments",
                "name": "Т-Инвестиции",
                "description": "Мониторинг счетов и позиций",
                "version": "1.0.0",
                "minAppVersion": "0.1.0"
            },
            {
                "id": "future-plugin",
                "name": "Будущий плагин",
                "description": "Требует новую версию",
                "version": "1.0.0",
                "minAppVersion": "0.2.0"
            }
        ]
    }"#;

    #[test]
    fn catalog_fixture_is_parsed() {
        let catalog = parse_catalog(FIXTURE).unwrap();
        assert_eq!(catalog.schema, 1);
        assert_eq!(catalog.updated.as_deref(), Some("2026-12-12"));
        assert_eq!(catalog.plugins.len(), 2);
        let first = &catalog.plugins[0];
        assert_eq!(first.id, "t-investments");
        assert_eq!(first.name, "Т-Инвестиции");
        assert_eq!(first.min_app_version, "0.1.0");
    }

    #[test]
    fn empty_catalog_is_valid() {
        // Текущий каталог пуст — механизм готов, плагинов нет.
        let catalog = parse_catalog(r#"{"schema":1,"updated":"2026-12-12","plugins":[]}"#).unwrap();
        assert!(catalog.plugins.is_empty());
    }

    #[test]
    fn wrong_schema_is_rejected() {
        let err = parse_catalog(r#"{"schema":2,"plugins":[]}"#).unwrap_err();
        assert!(err.contains("Неподдерживаемая схема каталога"));
    }

    #[test]
    fn broken_catalog_is_rejected() {
        assert!(parse_catalog("not json").is_err());
    }

    #[test]
    fn min_app_version_controls_availability() {
        let plugin = |min: &str| Plugin {
            id: "x".into(),
            name: "x".into(),
            description: String::new(),
            version: "1.0.0".into(),
            min_app_version: min.into(),
        };
        // minAppVersion <= версии приложения — предлагается
        assert!(is_available(&plugin("0.1.0"), "0.1.0"));
        assert!(is_available(&plugin("0.0.9"), "0.1.0"));
        // minAppVersion больше — не предлагается
        assert!(!is_available(&plugin("0.2.0"), "0.1.0"));
        assert!(!is_available(&plugin("1.0.0"), "0.1.0"));
        // Нечисловая/пустая минимальная версия — предлагается (считается 0.0.0)
        assert!(is_available(&plugin(""), "0.1.0"));
        assert!(is_available(&plugin("beta"), "0.1.0"));
    }

    /// Сетевой smoke-тест (в обычном прогоне не запускается): каталог отвечает и разбор проходит.
    #[tokio::test]
    #[ignore = "сетевой smoke-тест каталога; запуск: cargo test -- --ignored"]
    async fn smoke_fetch_catalog() {
        let catalog = fetch_catalog().await.unwrap();
        println!(
            "fetch_catalog: schema={} plugins={}",
            catalog.schema,
            catalog.plugins.len()
        );
    }
}
