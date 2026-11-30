//! Деньги. В журнале суммы — целые копейки.

use std::fmt;

use serde::{Deserialize, Serialize};

/// Сумма в копейках со знаком.
#[derive(
    Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize, Default,
)]
pub struct Kopecks(i64);

/// Ошибка перевода суммы.
#[derive(Debug, thiserror::Error, PartialEq, Eq)]
pub enum MoneyError {
    #[error("Сумма должна быть числом")]
    NotFinite,
    #[error("Сумма должна быть целым числом копеек")]
    FractionalKopeck,
}

/// Максимальная доля копейки, которая считается погрешностью представления `f64`.
const EPSILON: f64 = 1e-6;

impl Kopecks {
    pub const ZERO: Kopecks = Kopecks(0);

    pub const fn new(minor: i64) -> Self {
        Self(minor)
    }

    /// Рубли (дробное) → копейки с округлением половины от нуля, как `toMinor` в legacy.
    /// Дробная копейка округляется, а не отвергается; отвергается только нечисловое значение.
    pub fn from_major(major: f64) -> Result<Self, MoneyError> {
        if !major.is_finite() {
            return Err(MoneyError::NotFinite);
        }
        Ok(Self((major * 100.0).round() as i64))
    }

    /// Копейки из значения, уже выраженного в копейках: дробная копейка — ошибка.
    pub fn from_minor_exact(minor: f64) -> Result<Self, MoneyError> {
        if !minor.is_finite() {
            return Err(MoneyError::NotFinite);
        }
        let rounded = minor.round();
        if (minor - rounded).abs() > EPSILON {
            return Err(MoneyError::FractionalKopeck);
        }
        Ok(Self(rounded as i64))
    }

    pub const fn get(self) -> i64 {
        self.0
    }

    pub fn to_major(self) -> f64 {
        self.0 as f64 / 100.0
    }

    pub fn checked_add(self, other: Self) -> Option<Self> {
        self.0.checked_add(other.0).map(Self)
    }

    pub fn checked_sub(self, other: Self) -> Option<Self> {
        self.0.checked_sub(other.0).map(Self)
    }

    /// Сумма с насыщением при переполнении — для остатков, где переполнение означает ошибку данных.
    pub fn saturating_add(self, other: Self) -> Self {
        Self(self.0.saturating_add(other.0))
    }
}

impl fmt::Display for Kopecks {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let sign = if self.0 < 0 { "-" } else { "" };
        let abs = self.0.unsigned_abs();
        write!(f, "{sign}{}.{:02}", abs / 100, abs % 100)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rounds_half_away_from_zero() {
        assert_eq!(Kopecks::from_major(1.15).unwrap().get(), 115);
        assert_eq!(Kopecks::from_major(10.0).unwrap().get(), 1000);
        assert_eq!(Kopecks::from_major(0.005).unwrap().get(), 1);
        assert_eq!(Kopecks::from_major(-0.005).unwrap().get(), -1);
        assert_eq!(Kopecks::from_major(-2.50).unwrap().get(), -250);
    }

    #[test]
    fn rejects_non_finite() {
        assert_eq!(Kopecks::from_major(f64::NAN), Err(MoneyError::NotFinite));
        assert_eq!(
            Kopecks::from_major(f64::INFINITY),
            Err(MoneyError::NotFinite)
        );
    }

    #[test]
    fn accepts_whole_and_zero() {
        assert_eq!(Kopecks::from_major(0.0).unwrap(), Kopecks::ZERO);
        assert_eq!(Kopecks::from_major(123456.78).unwrap().get(), 12_345_678);
    }

    #[test]
    fn display_uses_comma_free_fixed_format() {
        assert_eq!(Kopecks::new(512).to_string(), "5.12");
        assert_eq!(Kopecks::new(-5).to_string(), "-0.05");
        assert_eq!(Kopecks::new(100).to_string(), "1.00");
    }
}
