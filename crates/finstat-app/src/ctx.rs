//! Контекст сценариев: доступ к базе, время и даты.

use chrono::TimeZone as _;
use sqlx::SqlitePool;

/// Доступ к данным для сценариев. Транспортов не знает.
#[derive(Clone)]
pub struct Ctx {
    pub pool: SqlitePool,
}

impl Ctx {
    pub fn new(pool: SqlitePool) -> Self {
        Self { pool }
    }
}

/// Сейчас, в миллисекундах эпохи. Так Prisma хранит дата-время в SQLite.
pub fn now_ms() -> i64 {
    chrono::Utc::now().timestamp_millis()
}

/// Значение дата-времени из базы: число миллисекунд (так пишет Prisma)
/// или текст (так записали миграции).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DateValue {
    Ms(i64),
    Text(String),
}

impl DateValue {
    /// Из текста, полученного как `CAST(колонка AS TEXT)`.
    pub fn from_stored(text: &str) -> Self {
        let t = text.trim();
        if !t.is_empty() && t.chars().all(|c| c.is_ascii_digit()) {
            Self::Ms(t.parse().unwrap_or(0))
        } else {
            Self::Text(t.to_owned())
        }
    }

    pub fn ms(&self) -> i64 {
        match self {
            Self::Ms(ms) => *ms,
            Self::Text(text) => parse_client_date(text)
                .map(|d| d.timestamp_millis())
                .unwrap_or(0),
        }
    }

    /// Строка ISO-8601 в UTC с миллисекундами, как `toISOString()` в JavaScript.
    pub fn to_iso(&self) -> String {
        let ms = self.ms();
        let secs = ms.div_euclid(1000);
        let millis = ms.rem_euclid(1000);
        match chrono::DateTime::from_timestamp(secs, (millis as u32) * 1_000_000) {
            Some(dt) => dt.format("%Y-%m-%dT%H:%M:%S%.3fZ").to_string(),
            None => String::new(),
        }
    }
}

/// Дата, пришедшая от клиента: ISO-8601, `ГГГГ-ММ-ДД` (полночь UTC, как `new Date('ГГГГ-ММ-ДД'`)
/// или `ГГГГ-ММ-ДД ЧЧ:ММ:СС` (местное время).
pub fn parse_client_date(text: &str) -> Option<chrono::DateTime<chrono::Utc>> {
    let t = text.trim();
    if t.is_empty() {
        return None;
    }
    if let Ok(dt) = chrono::DateTime::parse_from_rfc3339(t) {
        return Some(dt.with_timezone(&chrono::Utc));
    }
    if let Ok(date) = chrono::NaiveDate::parse_from_str(t, "%Y-%m-%d") {
        return date
            .and_hms_opt(0, 0, 0)
            .map(|nd| chrono::DateTime::<chrono::Utc>::from_naive_utc_and_offset(nd, chrono::Utc));
    }
    for format in [
        "%Y-%m-%d %H:%M:%S%.f",
        "%Y-%m-%dT%H:%M:%S%.f",
        "%Y-%m-%d %H:%M:%S",
    ] {
        if let Ok(nd) = chrono::NaiveDateTime::parse_from_str(t, format) {
            return chrono::Local
                .from_local_datetime(&nd)
                .single()
                .map(|d| d.with_timezone(&chrono::Utc));
        }
    }
    None
}

/// Массив целых из JSON-значения; не массив — пусто.
pub fn as_array(value: &serde_json::Value) -> Vec<serde_json::Value> {
    value.as_array().cloned().unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ms_dates_render_like_javascript() {
        assert_eq!(DateValue::Ms(0).to_iso(), "1970-01-01T00:00:00.000Z");
        assert_eq!(
            DateValue::Ms(1_704_067_200_000).to_iso(),
            "2024-01-01T00:00:00.000Z"
        );
        assert_eq!(
            DateValue::Ms(1_770_616_410_500).to_iso(),
            "2026-02-09T05:53:30.500Z"
        );
    }

    #[test]
    fn stored_values_are_recognised() {
        assert_eq!(
            DateValue::from_stored("1704067200000"),
            DateValue::Ms(1_704_067_200_000)
        );
        assert!(matches!(
            DateValue::from_stored("2026-11-25 19:41:01"),
            DateValue::Text(_)
        ));
    }

    #[test]
    fn client_dates_are_parsed() {
        assert_eq!(
            parse_client_date("2026-01-15").unwrap().timestamp_millis(),
            1_768_435_200_000
        );
        assert_eq!(
            parse_client_date("2026-01-15T10:00:00.000Z")
                .unwrap()
                .timestamp(),
            1_768_471_200
        );
        assert!(parse_client_date("мусор").is_none());
    }
}
