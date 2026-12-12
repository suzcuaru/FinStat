//! Локальный и удалённый AI: интерфейсы движков и менеджер моделей.
//! Реализации добавляются на R0 (разведка) и R8.

use async_trait::async_trait;
use serde::{Deserialize, Serialize};

#[derive(Debug, thiserror::Error)]
pub enum AiError {
    #[error("Модель не установлена: {0}")]
    ModelNotInstalled(String),
    #[error("AI недоступен: {0}")]
    Unavailable(String),
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ChatMessage {
    pub role: String,
    pub content: String,
}

/// Ответ модели: текст и, при вызове инструментов, их перечень.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChatReply {
    pub content: String,
    #[serde(default)]
    pub tool_calls: Vec<serde_json::Value>,
}

/// Языковая модель: локальная или удалённая.
#[async_trait]
pub trait ChatBackend: Send + Sync {
    async fn chat(&self, messages: Vec<ChatMessage>) -> Result<ChatReply, AiError>;
}

/// Строка текста, распознанная на изображении.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct OcrLine {
    pub text: String,
    pub confidence: f32,
    /// Рамка: x, y, ширина, высота в пикселях изображения.
    pub box_: [f32; 4],
}

/// Распознавание текста на изображении.
pub trait OcrEngine: Send + Sync {
    fn recognize(&self, image: &[u8], mime: &str) -> Result<Vec<OcrLine>, AiError>;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn error_texts_are_russian() {
        assert_eq!(
            AiError::ModelNotInstalled("ocr".into()).to_string(),
            "Модель не установлена: ocr"
        );
    }
}
