//! Сценарии FinStat: действия приложения без привязки к транспорту.

use serde::{Deserialize, Serialize};

pub mod actions;
pub mod auth;
pub mod backups;
pub mod compat;
pub mod ctx;
pub mod currency;
pub mod demo;
pub mod dispatch;
pub mod legacy_import;
pub mod plugins;
pub mod startup;
pub mod store;
pub mod tinkoff;
pub mod update;

/// Роль учётной записи.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Role {
    Admin,
    User,
}

/// Исполнитель действия. Транспорт передаёт его явно.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Principal {
    pub user_id: String,
    pub role: Role,
}

#[derive(Debug, thiserror::Error, Clone, PartialEq, Eq)]
#[error("{message}")]
pub struct AppError {
    pub status: u16,
    pub message: String,
}

impl AppError {
    pub fn new(status: u16, message: impl Into<String>) -> Self {
        Self {
            status,
            message: message.into(),
        }
    }

    pub fn bad_request(message: impl Into<String>) -> Self {
        Self::new(400, message)
    }

    pub fn unauthorized() -> Self {
        Self::new(401, "Требуется вход")
    }

    pub fn forbidden() -> Self {
        Self::new(403, "Нужны права администратора")
    }

    pub fn not_found(message: impl Into<String>) -> Self {
        Self::new(404, message)
    }

    pub fn internal(message: impl Into<String>) -> Self {
        Self::new(500, message)
    }
}

impl Principal {
    pub fn require_admin(&self) -> Result<(), AppError> {
        if self.role == Role::Admin {
            Ok(())
        } else {
            Err(AppError::forbidden())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn admin_check() {
        let admin = Principal {
            user_id: "u1".into(),
            role: Role::Admin,
        };
        let user = Principal {
            user_id: "u2".into(),
            role: Role::User,
        };
        assert!(admin.require_admin().is_ok());
        assert_eq!(user.require_admin(), Err(AppError::forbidden()));
    }

    #[test]
    fn error_texts_are_russian() {
        assert_eq!(AppError::unauthorized().to_string(), "Требуется вход");
        assert_eq!(AppError::unauthorized().status, 401);
    }
}
