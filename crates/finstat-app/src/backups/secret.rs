//! Шифрование секретов в базе (пароль FTP): AES-256-GCM. Перенос `legacy/.../secret-box.ts`
//! с тем же форматом хранения — пароль, сохранённый прежним приложением, расшифровывается.
//!
//! Ключ — `FINSTAT_SECRET` (SHA-256 от значения, чтобы принимать строку любой длины). Если
//! переменная не задана — файл `<DATA_DIR>/.finstat-secret` с 32 случайными байтами.
//! Формат хранения: `v1:<iv>:<шифротекст>:<тег>` (hex).

use std::path::Path;

use aes_gcm::aead::{Aead, KeyInit, Payload};
use aes_gcm::{Aes256Gcm, Nonce};
use rand::RngCore as _;
use sha2::Digest as _;

use crate::AppError;

const KEY_LENGTH: usize = 32;
const IV_LENGTH: usize = 12;
const TAG_LENGTH: usize = 16;
const PAYLOAD_PREFIX: &str = "v1";

/// 32-байтный ключ из переменной окружения или файла секрета.
pub(super) fn load_secret(data_dir: &Path) -> Result<Vec<u8>, String> {
    if let Some(from_env) = crate::compat::env_var("FINSTAT_SECRET") {
        return Ok(derive_key(from_env.as_bytes()));
    }
    read_or_create_secret_file(data_dir)
}

fn derive_key(secret: &[u8]) -> Vec<u8> {
    sha2::Sha256::digest(secret).to_vec()
}

fn read_or_create_secret_file(data_dir: &Path) -> Result<Vec<u8>, String> {
    let path = data_dir.join(".finstat-secret");
    let legacy = data_dir.join(".finflow-secret");
    if !path.exists() && legacy.exists() {
        // Совместимость R5-5: старый файл секрета переименовывается в новый при
        // первом обращении. Если переименование не удалось (файл занят) — читаем
        // старый как есть, новый ключ не создаём.
        if std::fs::rename(&legacy, &path).is_ok() {
            return read_or_create_at(&path, data_dir);
        }
        if let Some(key) = read_stored_key(&legacy) {
            return Ok(key);
        }
        return create_key(data_dir, &path);
    }
    read_or_create_at(&path, data_dir)
}

fn read_or_create_at(path: &Path, data_dir: &Path) -> Result<Vec<u8>, String> {
    if let Some(key) = read_stored_key(path) {
        return Ok(key);
    }
    create_key(data_dir, path)
}

fn read_stored_key(path: &Path) -> Option<Vec<u8>> {
    std::fs::read_to_string(path)
        .ok()
        .and_then(|raw| decode_hex(raw.trim()).ok())
        .filter(|key| key.len() == KEY_LENGTH)
}

fn create_key(data_dir: &Path, path: &Path) -> Result<Vec<u8>, String> {
    // Повреждённый или отсутствующий файл перезаписываем новым ключом
    let mut key = [0u8; KEY_LENGTH];
    rand::rng().fill_bytes(&mut key);
    std::fs::create_dir_all(data_dir)
        .map_err(|e| format!("Не удалось создать каталог данных: {e}"))?;
    write_secret_file(path, &format!("{}\n", hex(&key)))
        .map_err(|e| format!("Не удалось сохранить ключ шифрования: {e}"))?;
    Ok(key.to_vec())
}

/// Файл секрета доступен только владельцу (на Windows это во многом формальность).
#[cfg(unix)]
fn write_secret_file(path: &Path, text: &str) -> std::io::Result<()> {
    use std::os::unix::fs::OpenOptionsExt as _;
    let mut file = std::fs::OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(true)
        .mode(0o600)
        .open(path)?;
    std::io::Write::write_all(&mut file, text.as_bytes())
}

#[cfg(windows)]
fn write_secret_file(path: &Path, text: &str) -> std::io::Result<()> {
    std::fs::write(path, text)
}

fn decode_hex(text: &str) -> Result<Vec<u8>, ()> {
    if !text.len().is_multiple_of(2) || !text.is_ascii() {
        return Err(());
    }
    (0..text.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&text[i..i + 2], 16).map_err(|_| ()))
        .collect()
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn cipher(key: &[u8]) -> Result<Aes256Gcm, AppError> {
    let material = if key.len() == KEY_LENGTH {
        key.to_vec()
    } else {
        derive_key(key)
    };
    Aes256Gcm::new_from_slice(&material)
        .map_err(|_| AppError::internal("Некорректный ключ шифрования"))
}

/// Зашифровать строку ключом установки.
pub fn encrypt_secret(key: &[u8], plaintext: &str) -> Result<String, AppError> {
    let cipher = cipher(key)?;
    let mut iv = [0u8; IV_LENGTH];
    rand::rng().fill_bytes(&mut iv);
    let sealed = cipher
        .encrypt(
            Nonce::from_slice(&iv),
            Payload {
                msg: plaintext.as_bytes(),
                aad: b"",
            },
        )
        .map_err(|_| AppError::internal("Не удалось зашифровать секрет"))?;
    let (ciphertext, tag) = sealed.split_at(sealed.len() - TAG_LENGTH);
    Ok(format!(
        "{PAYLOAD_PREFIX}:{}:{}:{}",
        hex(&iv),
        hex(ciphertext),
        hex(tag)
    ))
}

/// Расшифровать строку ключом установки; на чужом ключе или повреждённых данных — ошибка.
pub fn decrypt_secret(key: &[u8], payload: &str) -> Result<String, AppError> {
    let parts: Vec<&str> = payload.split(':').collect();
    if parts.len() != 4 || parts[0] != PAYLOAD_PREFIX {
        return Err(AppError::internal(
            "Неизвестный формат зашифрованного секрета",
        ));
    }
    let (Ok(iv), Ok(encrypted), Ok(tag)) = (
        decode_hex(parts[1]),
        decode_hex(parts[2]),
        decode_hex(parts[3]),
    ) else {
        return Err(AppError::internal("Повреждённые данные секрета"));
    };
    if iv.len() != IV_LENGTH || tag.len() != TAG_LENGTH {
        return Err(AppError::internal("Повреждённые данные секрета"));
    }
    let mut sealed = encrypted;
    sealed.extend_from_slice(&tag);
    let plain = cipher(key)?
        .decrypt(
            Nonce::from_slice(&iv),
            Payload {
                msg: &sealed,
                aad: b"",
            },
        )
        .map_err(|_| AppError::internal("Секрет не расшифровывается этим ключом"))?;
    String::from_utf8(plain).map_err(|_| AppError::internal("Повреждённые данные секрета"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn secret_round_trip_and_errors() {
        let key = derive_key(b"test-secret");
        let encrypted = encrypt_secret(&key, "пароль").unwrap();
        assert!(encrypted.starts_with("v1:"));
        assert_eq!(encrypted.split(':').count(), 4);
        assert_eq!(decrypt_secret(&key, &encrypted).unwrap(), "пароль");
        assert_eq!(
            decrypt_secret(&derive_key(b"other"), &encrypted)
                .unwrap_err()
                .message,
            "Секрет не расшифровывается этим ключом"
        );
        assert_eq!(
            decrypt_secret(&key, "v2:a:b:c").unwrap_err().message,
            "Неизвестный формат зашифрованного секрета"
        );
        assert_eq!(
            decrypt_secret(&key, "v1:zz:00:00").unwrap_err().message,
            "Повреждённые данные секрета"
        );
        assert_eq!(
            decrypt_secret(&key, "v1:00:00:00").unwrap_err().message,
            "Повреждённые данные секрета"
        );
        // Ключ файла секретов используется как есть, ключ из переменной — через SHA-256
        let raw = [7u8; KEY_LENGTH];
        assert_eq!(
            decrypt_secret(&raw, &encrypt_secret(&raw, "x").unwrap()).unwrap(),
            "x"
        );
    }

    /// Значение, полученное прежней реализацией (`secret-box.ts`, Node.js) для
    /// ключа SHA-256("test-secret"), iv `000102…0b` и открытого текста «пароль».
    #[test]
    fn reads_what_the_legacy_implementation_wrote() {
        let payload =
            "v1:000102030405060708090a0b:97261a25465bf62a15058e5c:ab649b146c49b2675bb9b6152fbf5fda";
        let key = derive_key(b"test-secret");
        assert_eq!(decrypt_secret(&key, payload).unwrap(), "пароль");
        // Наша запись с теми же iv и ключом побайтно совпадает с прежней
        let iv = [0u8, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
        let sealed = cipher(&key)
            .unwrap()
            .encrypt(
                Nonce::from_slice(&iv),
                Payload {
                    msg: "пароль".as_bytes(),
                    aad: b"",
                },
            )
            .unwrap();
        let (ciphertext, tag) = sealed.split_at(sealed.len() - TAG_LENGTH);
        assert_eq!(
            format!("v1:{}:{}:{}", hex(&iv), hex(ciphertext), hex(tag)),
            payload
        );
    }

    #[test]
    fn secret_file_is_created_once_and_reused() {
        let dir = std::env::temp_dir().join(format!("finstat-secret-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let first = read_or_create_secret_file(&dir).unwrap();
        let second = read_or_create_secret_file(&dir).unwrap();
        assert_eq!(first.len(), KEY_LENGTH);
        assert_eq!(first, second);
        let text = std::fs::read_to_string(dir.join(".finstat-secret")).unwrap();
        assert_eq!(decode_hex(text.trim()).unwrap(), first);
        // Повреждённый файл заменяется новым ключом
        std::fs::write(dir.join(".finstat-secret"), "not hex").unwrap();
        let third = read_or_create_secret_file(&dir).unwrap();
        assert_eq!(third.len(), KEY_LENGTH);
        assert_ne!(third, first);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
