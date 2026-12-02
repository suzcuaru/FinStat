//! Вход: пароли, сессии, проверка полей, ограничение частоты. Перенос `auth.ts` из legacy.
//! Форматы хранения совпадают с прежним приложением: существующие пароли и сессии действительны.

use base64::Engine as _;
use rand::RngCore;
use sha2::{Digest, Sha256};
use sqlx::SqlitePool;

use crate::ctx::{now_ms, Ctx, DateValue};
use crate::{AppError, Principal, Role};

/// log2(N) = 14 → N = 16384.
const LOG_N: u8 = 14;
const SCRYPT_N: u32 = 16384;
const SCRYPT_R: u32 = 8;
const SCRYPT_P: u32 = 1;
const SCRYPT_KEYLEN: usize = 64;
const SALT_BYTES: usize = 16;
const SESSION_TOKEN_BYTES: usize = 32;
const SESSION_TTL_DAYS: i64 = 30;
pub const SESSION_COOKIE_NAME: &str = "finflow_session";

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn is_hex(value: &str) -> bool {
    !value.is_empty()
        && value.len().is_multiple_of(2)
        && value.bytes().all(|b| b.is_ascii_hexdigit())
}

/// Хеш пароля: `scrypt$N$r$p$<соль hex>$<хеш hex>`.
pub fn hash_password(password: &str) -> Result<String, AppError> {
    let mut salt = [0u8; SALT_BYTES];
    rand::rng().fill_bytes(&mut salt);
    let params = scrypt::Params::new(LOG_N, SCRYPT_R, SCRYPT_P, SCRYPT_KEYLEN)
        .map_err(|_| AppError::internal("Параметры хеширования недопустимы"))?;
    let mut key = [0u8; SCRYPT_KEYLEN];
    scrypt::scrypt(password.as_bytes(), &salt, &params, &mut key)
        .map_err(|_| AppError::internal("Не удалось вычислить хеш пароля"))?;
    Ok(format!(
        "scrypt${SCRYPT_N}${SCRYPT_R}${SCRYPT_P}${}${}",
        hex(&salt),
        hex(&key)
    ))
}

/// Прежний формат: `legacy$<base64 перевёрнутого пароля>`. Только для перенесённого владельца.
fn verify_legacy_password(password: &str, stored: &str) -> bool {
    let expected = &stored["legacy$".len()..];
    let reversed: String = password.chars().rev().collect();
    let actual = base64::engine::general_purpose::STANDARD.encode(reversed.as_bytes());
    constant_time_eq(actual.as_bytes(), expected.as_bytes())
}

fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    a.len() == b.len() && a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

fn verify_scrypt_password(password: &str, stored: &str) -> bool {
    let parts: Vec<&str> = stored.split('$').collect();
    if parts.len() != 6 || parts[0] != "scrypt" {
        return false;
    }
    let (Ok(n), Ok(r), Ok(p)) = (
        parts[1].parse::<u32>(),
        parts[2].parse::<u32>(),
        parts[3].parse::<u32>(),
    ) else {
        return false;
    };
    if n == 0 || r == 0 || p == 0 || !is_hex(parts[4]) || !is_hex(parts[5]) {
        return false;
    }
    let salt = match hex_decode(parts[4]) {
        Some(s) => s,
        None => return false,
    };
    let expected = match hex_decode(parts[5]) {
        Some(e) => e,
        None => return false,
    };
    let Ok(params) = scrypt::Params::new(n.trailing_zeros() as u8, r, p, expected.len()) else {
        return false;
    };
    let mut key = vec![0u8; expected.len()];
    scrypt::scrypt(password.as_bytes(), &salt, &params, &mut key).is_ok()
        && constant_time_eq(&key, &expected)
}

fn hex_decode(text: &str) -> Option<Vec<u8>> {
    (0..text.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&text[i..i + 2], 16).ok())
        .collect()
}

/// Сверяет пароль с хешем; принимает оба формата.
pub fn verify_password(password: &str, stored: &str) -> bool {
    if stored.starts_with("legacy$") {
        return verify_legacy_password(password, stored);
    }
    verify_scrypt_password(password, stored)
}

pub fn is_legacy_hash(stored: &str) -> bool {
    stored.starts_with("legacy$")
}

/// Текст ошибки на русском или `None`, если имя допустимо.
pub fn validate_name(name: Option<&str>) -> Option<String> {
    let Some(name) = name else {
        return Some("Имя обязательно".into());
    };
    let trimmed = name.trim();
    let count = trimmed.chars().count();
    if !(2..=40).contains(&count) {
        return Some("Имя должно содержать от 2 до 40 символов".into());
    }
    if !trimmed
        .chars()
        .all(|c| c.is_alphanumeric() || c == '_' || c == '-')
    {
        return Some("Имя может содержать только буквы, цифры, дефис и подчёркивание".into());
    }
    None
}

/// Текст ошибки на русском или `None`, если пароль допустим.
pub fn validate_password(password: Option<&str>) -> Option<String> {
    let Some(password) = password else {
        return Some("Пароль обязателен".into());
    };
    if password.chars().count() < 8 {
        return Some("Пароль должен содержать не менее 8 символов".into());
    }
    if password.chars().count() > 128 {
        return Some("Пароль должен содержать не более 128 символов".into());
    }
    None
}

/// Ограничение частоты: скользящее окно попыток по ключу (адресу клиента).
#[derive(Debug, Default, Clone)]
pub struct RateLimiter {
    limit: usize,
    window_ms: i64,
    attempts: std::sync::Arc<std::sync::Mutex<std::collections::HashMap<String, Vec<i64>>>>,
}

impl RateLimiter {
    pub fn new(limit: usize, window_ms: i64) -> Self {
        Self {
            limit,
            window_ms,
            attempts: std::sync::Arc::new(std::sync::Mutex::new(std::collections::HashMap::new())),
        }
    }

    fn fresh(
        map: &mut std::collections::HashMap<String, Vec<i64>>,
        key: &str,
        window_ms: i64,
        now: i64,
    ) -> Vec<i64> {
        let fresh: Vec<i64> = map
            .get(key)
            .map(|v| v.iter().copied().filter(|t| now - t < window_ms).collect())
            .unwrap_or_default();
        if fresh.is_empty() {
            map.remove(key);
        } else {
            map.insert(key.to_owned(), fresh.clone());
        }
        fresh
    }

    pub fn count(&self, key: &str, now: i64) -> usize {
        Self::fresh(
            &mut self.attempts.lock().unwrap_or_else(|e| e.into_inner()),
            key,
            self.window_ms,
            now,
        )
        .len()
    }

    pub fn is_blocked(&self, key: &str, now: i64) -> bool {
        self.count(key, now) >= self.limit
    }

    pub fn record(&self, key: &str, now: i64) {
        let mut map = self.attempts.lock().unwrap_or_else(|e| e.into_inner());
        let mut fresh = Self::fresh(&mut map, key, self.window_ms, now);
        fresh.push(now);
        map.insert(key.to_owned(), fresh);
    }

    pub fn reset(&self, key: &str) {
        self.attempts
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(key);
    }
}

/// Ключ клиента для ограничителя: адрес доверяется только за прокси (`TRUST_PROXY=1`).
pub fn client_key(trust_proxy: bool, forwarded_for: Option<&str>, real_ip: Option<&str>) -> String {
    if !trust_proxy {
        return "local".to_owned();
    }
    if let Some(forwarded) = forwarded_for {
        return forwarded.split(',').next().unwrap_or("").trim().to_owned();
    }
    real_ip.unwrap_or("local").to_owned()
}

pub fn hash_session_token(token: &str) -> String {
    hex(&Sha256::digest(token.as_bytes()))
}

/// Создаёт сессию на 30 дней; устаревшие сессии удаляются. Возвращает токен для cookie.
pub async fn create_session(pool: &SqlitePool, user_id: &str) -> Result<(String, i64), AppError> {
    let now = now_ms();
    sqlx::query("DELETE FROM Session WHERE expiresAt < ?")
        .bind(now)
        .execute(pool)
        .await
        .map_err(db)?;
    let mut bytes = [0u8; SESSION_TOKEN_BYTES];
    rand::rng().fill_bytes(&mut bytes);
    let token = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(bytes);
    let expires_at = now + SESSION_TTL_DAYS * 86_400_000;
    sqlx::query("INSERT INTO Session (id, userId, expiresAt, createdAt) VALUES (?, ?, ?, ?)")
        .bind(hash_session_token(&token))
        .bind(user_id)
        .bind(expires_at)
        .bind(now)
        .execute(pool)
        .await
        .map_err(db)?;
    Ok((token, expires_at))
}

pub async fn delete_session(pool: &SqlitePool, token: &str) -> Result<(), AppError> {
    sqlx::query("DELETE FROM Session WHERE id = ?")
        .bind(hash_session_token(token))
        .execute(pool)
        .await
        .map_err(db)?;
    Ok(())
}

fn db(error: sqlx::Error) -> AppError {
    AppError::internal(format!("Ошибка подключения к базе данных: {error}"))
}

/// Пользователь: строки, которые уходят клиенту и нужны сценариям.
#[derive(Debug, Clone, sqlx::FromRow)]
pub struct UserRow {
    pub id: String,
    pub name: String,
    #[sqlx(rename = "passwordHash")]
    pub password_hash: String,
    pub role: String,
    #[sqlx(rename = "onboardingCompleted")]
    pub onboarding_completed: bool,
    #[sqlx(rename = "aiEnabled")]
    pub ai_enabled: bool,
    #[sqlx(rename = "transactionPeriod")]
    pub transaction_period: String,
    #[sqlx(rename = "aiProviders")]
    pub ai_providers: String,
    #[sqlx(rename = "activeAiProvider")]
    pub active_ai_provider: String,
    #[sqlx(rename = "createdAtText")]
    pub created_at: String,
    /// Идентификатор сессии в базе (отпечаток токена); заполняется при проверке сессии.
    #[sqlx(skip)]
    pub session_id: Option<String>,
}

const USER_COLUMNS: &str = "id, name, passwordHash, role, onboardingCompleted, aiEnabled, transactionPeriod, aiProviders, activeAiProvider, CAST(createdAt AS TEXT) AS createdAtText";

pub async fn find_user(pool: &SqlitePool, user_id: &str) -> Result<Option<UserRow>, AppError> {
    sqlx::query_as::<_, UserRow>(&format!("SELECT {USER_COLUMNS} FROM User WHERE id = ?"))
        .bind(user_id)
        .fetch_optional(pool)
        .await
        .map_err(db)
}

pub async fn find_user_by_name(pool: &SqlitePool, name: &str) -> Result<Option<UserRow>, AppError> {
    sqlx::query_as::<_, UserRow>(&format!("SELECT {USER_COLUMNS} FROM User WHERE name = ?"))
        .bind(name)
        .fetch_optional(pool)
        .await
        .map_err(db)
}

pub async fn user_count(pool: &SqlitePool) -> Result<i64, AppError> {
    let (count,): (i64,) = sqlx::query_as("SELECT count(*) FROM User")
        .fetch_one(pool)
        .await
        .map_err(db)?;
    Ok(count)
}

impl UserRow {
    pub fn principal(&self) -> Principal {
        Principal {
            user_id: self.id.clone(),
            role: if self.role == "admin" {
                Role::Admin
            } else {
                Role::User
            },
        }
    }

    /// То, что уходит клиенту: без хеша пароля.
    pub fn session_user(&self) -> serde_json::Value {
        serde_json::json!({
            "id": self.id,
            "name": self.name,
            "role": self.role,
            "onboardingCompleted": self.onboarding_completed,
            "createdAt": DateValue::from_stored(&self.created_at).to_iso(),
        })
    }

    pub fn auth_payload(&self) -> serde_json::Value {
        serde_json::json!({
            "isFirstLaunch": false,
            "onboardingCompleted": self.onboarding_completed,
            "aiEnabled": self.ai_enabled,
            "transactionPeriod": self.transaction_period,
            "aiProviders": self.ai_providers,
            "activeAiProvider": self.active_ai_provider,
            "userName": self.name,
            "user": self.session_user(),
        })
    }
}

/// Пользователь сессии по токену из cookie; устаревшая сессия удаляется.
pub async fn session_user(
    pool: &SqlitePool,
    token: Option<&str>,
) -> Result<Option<UserRow>, AppError> {
    let Some(token) = token.filter(|t| !t.is_empty()) else {
        return Ok(None);
    };
    let id = hash_session_token(token);
    let row: Option<(String, i64)> =
        sqlx::query_as("SELECT userId, expiresAt FROM Session WHERE id = ?")
            .bind(&id)
            .fetch_optional(pool)
            .await
            .map_err(db)?;
    let Some((user_id, expires_at)) = row else {
        return Ok(None);
    };
    if expires_at <= now_ms() {
        let _ = sqlx::query("DELETE FROM Session WHERE id = ?")
            .bind(&id)
            .execute(pool)
            .await;
        return Ok(None);
    }
    let mut user = find_user(pool, &user_id).await?;
    if let Some(user) = &mut user {
        user.session_id = Some(id);
    }
    Ok(user)
}

/// Итог входа или регистрации.
pub struct AuthOutcome {
    pub user: serde_json::Value,
    pub token: String,
    pub expires_at: i64,
}

pub async fn login(
    ctx: &Ctx,
    name: Option<&str>,
    password: Option<&str>,
) -> Result<AuthOutcome, AppError> {
    let (Some(name), Some(password)) = (name, password) else {
        return Err(AppError::bad_request("Нужны имя и пароль"));
    };
    let user = find_user_by_name(&ctx.pool, name.trim()).await?;
    let valid = user
        .as_ref()
        .map(|u| verify_password(password, &u.password_hash))
        .unwrap_or(false);
    let Some(user) = user.filter(|_| valid) else {
        return Err(AppError::new(401, "Неверное имя или пароль"));
    };
    // Прежний хеш заменяется на scrypt при первом успешном входе
    if is_legacy_hash(&user.password_hash) {
        let new_hash = hash_password(password)?;
        sqlx::query("UPDATE User SET passwordHash = ?, updatedAt = ? WHERE id = ?")
            .bind(new_hash)
            .bind(now_ms())
            .bind(&user.id)
            .execute(&ctx.pool)
            .await
            .map_err(db)?;
    }
    let user = find_user(&ctx.pool, &user.id)
        .await?
        .ok_or_else(|| AppError::internal("Пользователь не найден"))?;
    let (token, expires_at) = create_session(&ctx.pool, &user.id).await?;
    Ok(AuthOutcome {
        user: user.session_user(),
        token,
        expires_at,
    })
}

pub async fn register(
    ctx: &Ctx,
    name: Option<&str>,
    password: Option<&str>,
) -> Result<AuthOutcome, AppError> {
    if let Some(error) = validate_name(name) {
        return Err(AppError::bad_request(error));
    }
    if let Some(error) = validate_password(password) {
        return Err(AppError::bad_request(error));
    }
    let (name, password) = (name.unwrap_or("").trim().to_owned(), password.unwrap_or(""));
    if find_user_by_name(&ctx.pool, &name).await?.is_some() {
        return Err(AppError::new(409, "Это имя уже занято"));
    }
    let first = user_count(&ctx.pool).await? == 0;
    let id = finflow_core::new_id("usr");
    let now = now_ms();
    let hash = hash_password(password)?;
    let mut tx = ctx.pool.begin().await.map_err(db)?;
    sqlx::query(
        "INSERT INTO User (id, name, passwordHash, role, onboardingCompleted, aiEnabled, transactionPeriod, aiProviders, activeAiProvider, createdAt, updatedAt)
         VALUES (?, ?, ?, ?, 0, 0, 'this-month', '[]', '', ?, ?)",
    )
    .bind(&id)
    .bind(&name)
    .bind(hash)
    .bind(if first { "admin" } else { "user" })
    .bind(now)
    .bind(now)
    .execute(&mut *tx)
    .await
    .map_err(db)?;
    crate::store::seed_default_categories(&mut tx, &id).await?;
    tx.commit().await.map_err(db)?;
    let user = find_user(&ctx.pool, &id)
        .await?
        .ok_or_else(|| AppError::internal("Пользователь не найден"))?;
    let (token, expires_at) = create_session(&ctx.pool, &id).await?;
    Ok(AuthOutcome {
        user: user.session_user(),
        token,
        expires_at,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scrypt_round_trip_and_tampering() {
        let hash = hash_password("правильный пароль").unwrap();
        assert!(hash.starts_with("scrypt$16384$8$1$"));
        assert!(verify_password("правильный пароль", &hash));
        assert!(!verify_password("неправильный пароль", &hash));
    }

    #[test]
    fn legacy_hash_is_accepted_and_empty_hash_is_not() {
        let reversed: String = "секрет".chars().rev().collect();
        let legacy = format!(
            "legacy${}",
            base64::engine::general_purpose::STANDARD.encode(reversed.as_bytes())
        );
        assert!(is_legacy_hash(&legacy));
        assert!(verify_password("секрет", &legacy));
        assert!(!verify_password("другой", &legacy));
        assert!(!verify_password("", "legacy$*"));
    }

    #[test]
    fn malformed_scrypt_hashes_never_verify() {
        assert!(!verify_password("x", "scrypt$0$8$1$00$00"));
        assert!(!verify_password("x", "scrypt$16384$8$1$$"));
        assert!(!verify_password("x", "scrypt$16384$8$1$zz$zz"));
        assert!(!verify_password("x", "мусор"));
    }

    #[test]
    fn validation_texts() {
        assert_eq!(
            validate_name(Some("a")),
            Some("Имя должно содержать от 2 до 40 символов".into())
        );
        assert_eq!(
            validate_name(Some("имя с пробелом")),
            Some("Имя может содержать только буквы, цифры, дефис и подчёркивание".into())
        );
        assert_eq!(validate_name(None), Some("Имя обязательно".into()));
        assert_eq!(validate_name(Some("Иван_1")), None);
        assert_eq!(
            validate_password(Some("short")),
            Some("Пароль должен содержать не менее 8 символов".into())
        );
        assert_eq!(validate_password(Some("достаточно длинный")), None);
    }

    #[test]
    fn rate_limiter_sliding_window() {
        let limiter = RateLimiter::new(2, 1000);
        assert!(!limiter.is_blocked("a", 0));
        limiter.record("a", 0);
        limiter.record("a", 10);
        assert!(limiter.is_blocked("a", 20));
        assert!(!limiter.is_blocked("a", 1001));
        assert!(!limiter.is_blocked("b", 20));
        limiter.record("b", 20);
        limiter.reset("b");
        assert_eq!(limiter.count("b", 30), 0);
    }

    #[test]
    fn client_key_trusts_forwarded_for_only_behind_proxy() {
        assert_eq!(
            client_key(false, Some("1.2.3.4, 5.6.7.8"), Some("9.9.9.9")),
            "local"
        );
        assert_eq!(client_key(true, Some("1.2.3.4, 5.6.7.8"), None), "1.2.3.4");
        assert_eq!(client_key(true, None, Some("9.9.9.9")), "9.9.9.9");
        assert_eq!(client_key(true, None, None), "local");
    }
}
