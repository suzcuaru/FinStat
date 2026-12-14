//! Плагин Т-Инвестиции (встроенный, id `t-investments`): клиент API и хранение токена
//! (решение владельца 12.12.2026, контракт R5-DESKTOP-CONTRACT, раздел 3н).
//!
//! Токен вводится пользователем и хранится зашифрованным тем же механизмом секрета, что у
//! FTP-пароля резервных копий: строка в таблице `Setting` (`userId = NULL`), формат `v1:...`.
//! Эндпоинты — по OpenAPI Т-Инвестиций; доступность API с машины владельца — открытый вопрос
//! (домены не отвечают с этой машины: 000), разбор ответов проверен фикстурами.

use serde::Serialize;
use serde_json::Value;
use sqlx::SqlitePool;

use crate::backups::secret::{decrypt_secret, encrypt_secret};
use crate::ctx::now_ms;
use crate::store::db;
use crate::AppError;

pub const PLUGIN_ID: &str = "t-investments";
pub const TINKOFF_API_BASE: &str = "https://invest-api.tinkoff.ru";
/// Эндпоинты по OpenAPI Т-Инвестиций (требуют проверки владельцем — API недоступен здесь).
const ACCOUNTS_PATH: &str = "/api/v3/users/accounts/getAccounts";
const POSITIONS_PATH: &str = "/api/v3/operations/getPositions";
/// Ключ строки токена в таблице `Setting` (глобальный, `userId = NULL`).
const TOKEN_SETTING_KEY: &str = "plugin:t-investments:token";

/// Счёт Т-Инвестиций.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct TinkoffAccount {
    pub id: String,
    pub kind: String,
    pub title: Option<String>,
}

/// Позиция Т-Инвестиций.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct TinkoffPosition {
    pub figi: String,
    pub ticker: Option<String>,
    pub name: Option<String>,
    pub quantity: Option<String>,
}

// ─── Хранение токена (таблица Setting, зашифрованный) ──────────────────────

/// Токен задан? (строка есть в таблице).
pub async fn token_set(pool: &SqlitePool) -> Result<bool, AppError> {
    let (count,): (i64,) =
        sqlx::query_as("SELECT count(*) FROM Setting WHERE userId IS NULL AND key = ?")
            .bind(TOKEN_SETTING_KEY)
            .fetch_one(pool)
            .await
            .map_err(db)?;
    Ok(count > 0)
}

/// Сохранить токен зашифрованным ключом установки (обновляет или вставляет строку).
pub async fn save_token(pool: &SqlitePool, key: &[u8], token: &str) -> Result<(), AppError> {
    let encrypted = encrypt_secret(key, token)?;
    let updated =
        sqlx::query("UPDATE Setting SET value = ?, updatedAt = ? WHERE userId IS NULL AND key = ?")
            .bind(&encrypted)
            .bind(now_ms())
            .bind(TOKEN_SETTING_KEY)
            .execute(pool)
            .await
            .map_err(db)?
            .rows_affected();
    if updated == 0 {
        sqlx::query(
            "INSERT INTO Setting (id, key, value, updatedAt, userId, scope) VALUES (?, ?, ?, ?, NULL, 'local')",
        )
        .bind(finstat_core::new_id("set"))
        .bind(TOKEN_SETTING_KEY)
        .bind(&encrypted)
        .bind(now_ms())
        .execute(pool)
        .await
        .map_err(db)?;
    }
    Ok(())
}

/// Удалить токен (строку настроек).
pub async fn delete_token(pool: &SqlitePool) -> Result<(), AppError> {
    sqlx::query("DELETE FROM Setting WHERE userId IS NULL AND key = ?")
        .bind(TOKEN_SETTING_KEY)
        .execute(pool)
        .await
        .map_err(db)?;
    Ok(())
}

/// Прочитать токен; на чужом ключе или повреждённых данных — `None` (не ошибкой).
pub async fn load_token(pool: &SqlitePool, key: &[u8]) -> Result<Option<String>, AppError> {
    let row: Option<(String,)> =
        sqlx::query_as("SELECT value FROM Setting WHERE userId IS NULL AND key = ?")
            .bind(TOKEN_SETTING_KEY)
            .fetch_optional(pool)
            .await
            .map_err(db)?;
    let Some((encoded,)) = row else {
        return Ok(None);
    };
    Ok(decrypt_secret(key, &encoded).ok())
}

// ─── Разбор ответов API (чистый, по фикстурам) ─────────────────────────────

fn account_from(value: &Value) -> Option<TinkoffAccount> {
    let id = value.get("id").and_then(Value::as_str)?;
    Some(TinkoffAccount {
        id: id.to_owned(),
        kind: value
            .get("type")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_owned(),
        title: value
            .get("title")
            .and_then(Value::as_str)
            .map(|s| s.to_owned()),
    })
}

fn position_from(value: &Value) -> Option<TinkoffPosition> {
    let figi = value
        .get("figi")
        .and_then(Value::as_str)
        .or_else(|| value.get("id").and_then(Value::as_str))?;
    Some(TinkoffPosition {
        figi: figi.to_owned(),
        ticker: value
            .get("ticker")
            .and_then(Value::as_str)
            .map(|s| s.to_owned()),
        name: value
            .get("name")
            .and_then(Value::as_str)
            .map(|s| s.to_owned()),
        quantity: as_display_string(value.get("quantity")),
    })
}

/// Строковое представление числа или строки (количество позиции).
fn as_display_string(value: Option<&Value>) -> Option<String> {
    let value = value?;
    if let Some(text) = value.as_str() {
        return Some(text.to_owned());
    }
    if let Some(number) = value.as_i64() {
        return Some(number.to_string());
    }
    if let Some(number) = value.as_f64() {
        return Some(number.to_string());
    }
    None
}

/// Разбор списка счетов: `{"accounts": [...]}` или голый массив.
pub fn parse_accounts(text: &str) -> Result<Vec<TinkoffAccount>, String> {
    let value: Value =
        serde_json::from_str(text).map_err(|e| format!("Ответ Т-Инвестиций не разобран: {e}"))?;
    let array = match value.get("accounts") {
        Some(items) if items.is_array() => items.clone(),
        _ => value,
    };
    let items = array
        .as_array()
        .ok_or_else(|| "Ответ Т-Инвестиций не содержит список счетов".to_owned())?;
    Ok(items.iter().filter_map(account_from).collect())
}

/// Разбор списка позиций: `{"positions": [...]}`, `{"operations": [...]}` или голый массив.
pub fn parse_positions(text: &str) -> Result<Vec<TinkoffPosition>, String> {
    let value: Value =
        serde_json::from_str(text).map_err(|e| format!("Ответ Т-Инвестиций не разобран: {e}"))?;
    let array = match value.get("positions").or_else(|| value.get("operations")) {
        Some(items) if items.is_array() => items.clone(),
        _ => value,
    };
    let items = array
        .as_array()
        .ok_or_else(|| "Ответ Т-Инвестиций не содержит список позиций".to_owned())?;
    Ok(items.iter().filter_map(position_from).collect())
}

// ─── Клиент API (сетевой; доступность — открытый вопрос) ──────────────────

fn client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .user_agent(concat!("FinStat/", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|e| e.to_string())
}

/// Счета по токену.
pub async fn fetch_accounts(token: &str) -> Result<Vec<TinkoffAccount>, String> {
    let client = client()?;
    let response = client
        .get(format!("{TINKOFF_API_BASE}{ACCOUNTS_PATH}"))
        .header("Authorization", format!("Bearer {token}"))
        .send()
        .await
        .map_err(|e| format!("Т-Инвестиции не отвечает: {e}"))?;
    if !response.status().is_success() {
        return Err(format!("Т-Инвестиции: HTTP {}", response.status()));
    }
    let text = response
        .text()
        .await
        .map_err(|e| format!("Ответ Т-Инвестиций не разобран: {e}"))?;
    parse_accounts(&text)
}

/// Позиции счёта по токену и id счёта.
pub async fn fetch_positions(
    token: &str,
    account_id: &str,
) -> Result<Vec<TinkoffPosition>, String> {
    let client = client()?;
    let body = serde_json::json!({ "accountId": account_id }).to_string();
    let response = client
        .post(format!("{TINKOFF_API_BASE}{POSITIONS_PATH}"))
        .header("Authorization", format!("Bearer {token}"))
        .header("Content-Type", "application/json")
        .body(body)
        .send()
        .await
        .map_err(|e| format!("Т-Инвестиции не отвечает: {e}"))?;
    if !response.status().is_success() {
        return Err(format!("Т-Инвестиции: HTTP {}", response.status()));
    }
    let text = response
        .text()
        .await
        .map_err(|e| format!("Ответ Т-Инвестиций не разобран: {e}"))?;
    parse_positions(&text)
}

#[cfg(test)]
mod tests {
    use super::*;

    const ACCOUNTS_FIXTURE: &str = r#"{
        "accounts": [
            { "id": "acc-1", "type": "Tinkoff", "title": "Брокерский счёт" },
            { "id": "acc-2", "type": "Tinkoff" }
        ]
    }"#;

    const POSITIONS_FIXTURE: &str = r#"{
        "positions": [
            { "figi": "figi-1", "ticker": "SBER", "name": "Сбербанк", "quantity": 10 },
            { "figi": "figi-2", "ticker": "GAZP", "quantity": "2.5" }
        ]
    }"#;

    #[test]
    fn accounts_fixture_is_parsed() {
        let accounts = parse_accounts(ACCOUNTS_FIXTURE).unwrap();
        assert_eq!(accounts.len(), 2);
        assert_eq!(accounts[0].id, "acc-1");
        assert_eq!(accounts[0].kind, "Tinkoff");
        assert_eq!(accounts[0].title.as_deref(), Some("Брокерский счёт"));
        assert_eq!(accounts[1].title, None);
    }

    #[test]
    fn accounts_bare_array_is_parsed() {
        let accounts = parse_accounts(r#"[{"id":"x","type":"Tinkoff"}]"#).unwrap();
        assert_eq!(accounts.len(), 1);
        assert_eq!(accounts[0].id, "x");
    }

    #[test]
    fn positions_fixture_is_parsed() {
        let positions = parse_positions(POSITIONS_FIXTURE).unwrap();
        assert_eq!(positions.len(), 2);
        assert_eq!(positions[0].figi, "figi-1");
        assert_eq!(positions[0].ticker.as_deref(), Some("SBER"));
        assert_eq!(positions[0].quantity.as_deref(), Some("10"));
        assert_eq!(positions[1].quantity.as_deref(), Some("2.5"));
    }

    #[test]
    fn positions_under_operations_are_parsed() {
        let positions = parse_positions(r#"{"operations":[{"figi":"f","ticker":"XYZ"}]}"#).unwrap();
        assert_eq!(positions.len(), 1);
        assert_eq!(positions[0].figi, "f");
    }

    #[test]
    fn broken_response_is_rejected() {
        assert!(parse_accounts("not json").is_err());
        assert!(parse_positions("{}").is_err());
    }

    async fn test_pool() -> SqlitePool {
        let dir = std::env::temp_dir().join(format!(
            "finstat-tinkoff-{}-{:?}",
            std::process::id(),
            std::thread::current().id()
        ));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let (pool, _) = finstat_core::open_and_migrate(&dir.join("t.db"))
            .await
            .unwrap();
        pool
    }

    #[tokio::test]
    async fn token_round_trip_and_wrong_key() {
        let pool = test_pool().await;
        // Нет токена — не задан
        assert!(!token_set(&pool).await.unwrap());
        assert!(load_token(&pool, b"key").await.unwrap().is_none());

        // Сохранение зашифровывает; чтение тем же ключом возвращает
        save_token(&pool, b"key", "секретный-токен").await.unwrap();
        assert!(token_set(&pool).await.unwrap());
        assert_eq!(
            load_token(&pool, b"key").await.unwrap().as_deref(),
            Some("секретный-токен")
        );
        // Чужой ключ — токен не расшифровывается (считается незаданным, не ошибкой)
        assert!(load_token(&pool, b"other").await.unwrap().is_none());

        // В открытом виде токен в базе не лежит
        let (stored,): (String,) =
            sqlx::query_as("SELECT value FROM Setting WHERE userId IS NULL AND key = ?")
                .bind(TOKEN_SETTING_KEY)
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_ne!(stored, "секретный-токен");
        assert!(stored.starts_with("v1:"));

        // Повторное сохранение обновляет строку (один ряд)
        save_token(&pool, b"key", "другой-токен").await.unwrap();
        let (count,): (i64,) =
            sqlx::query_as("SELECT count(*) FROM Setting WHERE userId IS NULL AND key = ?")
                .bind(TOKEN_SETTING_KEY)
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(count, 1);
        assert_eq!(
            load_token(&pool, b"key").await.unwrap().as_deref(),
            Some("другой-токен")
        );

        // Удаление убирает строку
        delete_token(&pool).await.unwrap();
        assert!(!token_set(&pool).await.unwrap());
        assert!(load_token(&pool, b"key").await.unwrap().is_none());
    }
}
