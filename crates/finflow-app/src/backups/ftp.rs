//! Отправка копий на FTP через библиотеку `suppaftp`. Перенос `legacy/.../ftp.ts`.
//! Режимы: без шифрования, явный TLS (AUTH TLS), неявный TLS (порт 990). Пассивный режим.
//! На сервере ничего не удаляется и ничего не скачивается: только создание каталога и загрузка.
//! Тайм-аут на подключение и на всю операцию; текст ошибки — на русском для manifest.json.
//!
//! Домашние FTP-серверы обычно работают с самоподписанным сертификатом: как и прежняя
//! реализация (`rejectUnauthorized: false`), сертификат сервера не проверывается.

use std::io;
use std::net::SocketAddr;
use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use suppaftp::tokio::{
    AsyncRustlsConnector, AsyncRustlsFtpStream, ImplAsyncFtpStream, TokioTlsStream,
};
use suppaftp::types::{FileType, Response};
use suppaftp::{FtpError, Status};
use tokio::net::TcpStream;

use super::settings::RuntimeSettings;

/// Тайм-аут подключения, с (как в прежней реализации: 20 с на сокет и команды).
const CONNECT_TIMEOUT: Duration = Duration::from_secs(20);
/// Предел на всю операцию с файлом копии.
const OPERATION_TIMEOUT: Duration = Duration::from_secs(180);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SecureMode {
    None,
    Explicit,
    Implicit,
}

/// Параметры доступа к FTP-серверу.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FtpAccess {
    pub host: String,
    pub port: u16,
    pub user: String,
    pub password: String,
    pub secure: SecureMode,
}

impl RuntimeSettings {
    /// Параметры доступа: пустое имя пользователя — `anonymous`, как в прежней реализации.
    pub fn access(&self) -> FtpAccess {
        let ftp = &self.settings.ftp;
        FtpAccess {
            host: ftp.host.clone(),
            port: i64::try_into(ftp.port).unwrap_or(21),
            user: if ftp.user.is_empty() {
                "anonymous".to_owned()
            } else {
                ftp.user.clone()
            },
            password: self.ftp_password.clone().unwrap_or_default(),
            secure: match ftp.secure.as_str() {
                "explicit" => SecureMode::Explicit,
                "implicit" => SecureMode::Implicit,
                _ => SecureMode::None,
            },
        }
    }
}

/// Ошибка FTP с понятным текстом на русском.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
#[error("{0}")]
pub struct FtpFailure(String);

impl FtpFailure {
    pub(super) fn new(message: impl Into<String>) -> Self {
        Self(message.into())
    }
}

/// Текст ошибки для manifest.json: общий префикс и русская причина.
pub fn describe(error: &FtpFailure) -> String {
    format!("Ошибка FTP: {error}")
}

fn failure(error: FtpError) -> FtpFailure {
    match error {
        FtpError::ConnectionError(e) => match e.kind() {
            io::ErrorKind::TimedOut => FtpFailure::new("Превышено время ожидания FTP-сервера"),
            io::ErrorKind::ConnectionRefused => FtpFailure::new("FTP-сервер отклонил подключение"),
            io::ErrorKind::ConnectionReset
            | io::ErrorKind::ConnectionAborted
            | io::ErrorKind::UnexpectedEof
            | io::ErrorKind::BrokenPipe => FtpFailure::new("Соединение с FTP-сервером прервано"),
            _ => FtpFailure::new(format!("Ошибка соединения: {e}")),
        },
        FtpError::UnexpectedResponse(response) => refused(response),
        FtpError::BadResponse => FtpFailure::new("FTP-сервер ответил в неожиданном формате"),
        FtpError::InvalidAddress(_) => FtpFailure::new("Некорректный адрес FTP-сервера"),
        FtpError::SecureError(message) => FtpFailure::new(format!(
            "Не удалось установить защищённое соединение: {message}"
        )),
        FtpError::DataConnectionAlreadyOpen => {
            FtpFailure::new("Соединение для передачи данных уже открыто")
        }
    }
}

fn refused(response: Response) -> FtpFailure {
    let body = String::from_utf8_lossy(&response.body).trim().to_owned();
    if body.is_empty() {
        FtpFailure::new(format!(
            "Сервер FTP ответил кодом {}",
            response.status.code()
        ))
    } else {
        FtpFailure::new(format!("Сервер FTP ответил: {body}"))
    }
}

/// Удалённый каталог без лишних слэшей; пустой путь — корень.
pub fn normalize_remote_path(path: &str) -> String {
    let trimmed = path.trim();
    if trimmed.is_empty() || trimmed == "/" {
        return "/".to_owned();
    }
    trimmed.trim_end_matches('/').to_owned()
}

enum Operation<'a> {
    Test,
    Upload {
        local: &'a Path,
        remote_dir: &'a str,
        file_name: &'a str,
    },
}

/// Проверить соединение: подключиться и узнать рабочий каталог.
pub async fn test_connection(access: &FtpAccess) -> Result<(), FtpFailure> {
    with_client(access, Operation::Test).await
}

/// Отправить файл копии в удалённый каталог (создаётся при необходимости).
/// Существующий файл с тем же именем перезаписывается (повторная отправка после сбоя).
pub async fn upload_file(
    access: &FtpAccess,
    local: &Path,
    remote_dir: &str,
    file_name: &str,
) -> Result<(), FtpFailure> {
    with_client(
        access,
        Operation::Upload {
            local,
            remote_dir,
            file_name,
        },
    )
    .await
}

async fn with_client(access: &FtpAccess, operation: Operation<'_>) -> Result<(), FtpFailure> {
    let host = access.host.trim();
    if host.is_empty() {
        return Err(FtpFailure::new("Не указан хост FTP-сервера"));
    }
    let host = host.to_owned();
    let whole = async {
        let addresses: Vec<SocketAddr> = tokio::net::lookup_host((host.as_str(), access.port))
            .await
            .map_err(|_| FtpFailure::new("Неизвестный хост FTP-сервера"))?
            .collect();
        let mut last = FtpFailure::new("Неизвестный хост FTP-сервера");
        for addr in addresses {
            // Поток одного типа для всех режимов: он умеет шифроваться, даже если начинает без шифрования
            let secured: Result<AsyncRustlsFtpStream, FtpFailure> = match access.secure {
                SecureMode::None => AsyncRustlsFtpStream::connect_timeout(addr, CONNECT_TIMEOUT)
                    .await
                    .map_err(failure),
                // Явный TLS: AUTH TLS до входа
                SecureMode::Explicit => {
                    match AsyncRustlsFtpStream::connect_timeout(addr, CONNECT_TIMEOUT).await {
                        Ok(plain) => plain
                            .into_secure(tls_connector(), &host)
                            .await
                            .map_err(failure),
                        Err(error) => Err(failure(error)),
                    }
                }
                // Неявный TLS: шифрование с первого байта соединения
                SecureMode::Implicit => {
                    let stream =
                        match tokio::time::timeout(CONNECT_TIMEOUT, TcpStream::connect(addr)).await
                        {
                            Ok(Ok(stream)) => Ok(stream),
                            Ok(Err(error)) => Err(failure(FtpError::ConnectionError(error))),
                            Err(_) => Err(FtpFailure::new("Превышено время ожидания FTP-сервера")),
                        };
                    match stream {
                        Ok(stream) => {
                            match AsyncRustlsFtpStream::connect_secure_implicit_with_stream(
                                stream,
                                tls_connector(),
                                &host,
                            )
                            .await
                            {
                                Ok(mut ftp) => protect_data_channel(&mut ftp).await.map(|()| ftp),
                                Err(error) => Err(failure(error)),
                            }
                        }
                        Err(error) => Err(error),
                    }
                }
            };
            let outcome = session_or_unreachable(secured, access, &operation).await;
            match outcome {
                Ok(()) => return Ok(()),
                // Отказ сервера после подключения (например, неверный пароль) повторять бессмысленно
                Err(FtpFailureKind::Refused(error)) => return Err(error),
                Err(FtpFailureKind::Unreachable(error)) => last = error,
            }
        }
        Err(last)
    };
    match tokio::time::timeout(OPERATION_TIMEOUT, whole).await {
        Ok(result) => result,
        Err(_) => Err(FtpFailure::new("Превышено время ожидания FTP-сервера")),
    }
}

/// Защита канала данных: `PBSZ 0` и `PROT P`.
///
/// Для явного TLS это делает библиотека вместе с `AUTH TLS`, для неявного — нет: без этих команд
/// зашифрован только канал команд, и файл ушёл бы открытым текстом (строгий сервер отказывает в передаче).
/// Прежняя реализация (`basic-ftp`) отправляла обе команды в обоих режимах.
async fn protect_data_channel<T>(ftp: &mut ImplAsyncFtpStream<T>) -> Result<(), FtpFailure>
where
    T: TokioTlsStream + Send,
{
    for command in ["PBSZ 0", "PROT P"] {
        ftp.custom_command(command, &[Status::CommandOk])
            .await
            .map_err(failure)?;
    }
    Ok(())
}

/// Защищённое соединение установлено — сеанс; нет — ошибка соединения.
async fn session_or_unreachable<T>(
    stream: Result<ImplAsyncFtpStream<T>, FtpFailure>,
    access: &FtpAccess,
    operation: &Operation<'_>,
) -> Result<(), FtpFailureKind>
where
    T: TokioTlsStream + Send,
{
    match stream {
        Ok(mut ftp) => session(&mut ftp, access, operation).await,
        Err(error) => Err(FtpFailureKind::Unreachable(error)),
    }
}

enum FtpFailureKind {
    /// Соединение установить не удалось — пробуем следующий адрес.
    Unreachable(FtpFailure),
    /// Сервер ответил отказом.
    Refused(FtpFailure),
}

/// Вход и сама операция; в конце — выход с сервера.
async fn session<T>(
    ftp: &mut ImplAsyncFtpStream<T>,
    access: &FtpAccess,
    operation: &Operation<'_>,
) -> Result<(), FtpFailureKind>
where
    T: TokioTlsStream + Send,
{
    let result = async {
        match ftp
            .login(access.user.as_str(), access.password.as_str())
            .await
        {
            Ok(()) => {}
            Err(FtpError::UnexpectedResponse(response))
                if response.status == Status::NotLoggedIn =>
            {
                return Err(FtpFailure::new("Неверное имя пользователя или пароль"));
            }
            Err(error) => return Err(failure(error)),
        }
        match operation {
            Operation::Test => ftp.pwd().await.map(|_| ()).map_err(failure),
            Operation::Upload {
                local,
                remote_dir,
                file_name,
            } => upload(ftp, local, remote_dir, file_name).await,
        }
    }
    .await;
    let _ = ftp.quit().await;
    match result {
        Ok(()) => Ok(()),
        Err(error)
            if error.0.starts_with("Сервер FTP ответил")
                || error.0 == "Неверное имя пользователя или пароль" =>
        {
            Err(FtpFailureKind::Refused(error))
        }
        Err(error) => Err(FtpFailureKind::Unreachable(error)),
    }
}

/// Создать каталог по частям, если его нет, и войти в него.
async fn ensure_dir<T>(ftp: &mut ImplAsyncFtpStream<T>, remote_dir: &str) -> Result<(), FtpFailure>
where
    T: TokioTlsStream + Send,
{
    for component in remote_dir
        .split('/')
        .filter(|part| !part.is_empty() && *part != ".")
    {
        if ftp.cwd(component).await.is_err() {
            // Каталога нет (или сервер не дал войти) — создаём и пробуем снова
            if let Err(error) = ftp.mkdir(component).await {
                ftp.cwd(component).await.map_err(|_| failure(error))?;
            } else {
                ftp.cwd(component).await.map_err(failure)?;
            }
        }
    }
    Ok(())
}

async fn upload<T>(
    ftp: &mut ImplAsyncFtpStream<T>,
    local: &Path,
    remote_dir: &str,
    file_name: &str,
) -> Result<(), FtpFailure>
where
    T: TokioTlsStream + Send,
{
    let mut reader = tokio::fs::File::open(local)
        .await
        .map_err(|e| FtpFailure::new(format!("Не удалось открыть файл копии: {e}")))?;
    let expected = reader.metadata().await.map(|m| m.len()).unwrap_or(0);
    ensure_dir(ftp, remote_dir).await?;
    // Двоичный режим: строки файла не преобразуются
    ftp.transfer_type(FileType::Binary).await.map_err(failure)?;
    let sent = ftp
        .put_file(file_name, &mut reader)
        .await
        .map_err(failure)?;
    if sent != expected {
        return Err(FtpFailure::new(format!(
            "Файл отправлен не полностью: {sent} из {expected} байт"
        )));
    }
    Ok(())
}

/// TLS без проверки сертификата сервера (самоподписанные сертификаты домашних серверов).
fn tls_connector() -> AsyncRustlsConnector {
    #[derive(Debug)]
    struct AnyServerCert;

    impl rustls::client::danger::ServerCertVerifier for AnyServerCert {
        fn verify_server_cert(
            &self,
            _end_entity: &rustls::pki_types::CertificateDer<'_>,
            _intermediates: &[rustls::pki_types::CertificateDer<'_>],
            _server_name: &rustls::pki_types::ServerName<'_>,
            _ocsp_response: &[u8],
            _now: rustls::pki_types::UnixTime,
        ) -> Result<rustls::client::danger::ServerCertVerified, rustls::Error> {
            Ok(rustls::client::danger::ServerCertVerified::assertion())
        }

        fn verify_tls12_signature(
            &self,
            _message: &[u8],
            _cert: &rustls::pki_types::CertificateDer<'_>,
            _dss: &rustls::DigitallySignedStruct,
        ) -> Result<rustls::client::danger::HandshakeSignatureValid, rustls::Error> {
            Ok(rustls::client::danger::HandshakeSignatureValid::assertion())
        }

        fn verify_tls13_signature(
            &self,
            _message: &[u8],
            _cert: &rustls::pki_types::CertificateDer<'_>,
            _dss: &rustls::DigitallySignedStruct,
        ) -> Result<rustls::client::danger::HandshakeSignatureValid, rustls::Error> {
            Ok(rustls::client::danger::HandshakeSignatureValid::assertion())
        }

        fn supported_verify_schemes(&self) -> Vec<rustls::SignatureScheme> {
            rustls::crypto::ring::default_provider()
                .signature_verification_algorithms
                .supported_schemes()
        }
    }

    let provider = Arc::new(rustls::crypto::ring::default_provider());
    let config = rustls::ClientConfig::builder_with_provider(provider)
        .with_safe_default_protocol_versions()
        .unwrap_or_else(|error| panic!("стандартные версии TLS: {error}"))
        .dangerous()
        .with_custom_certificate_verifier(Arc::new(AnyServerCert))
        .with_no_client_auth();
    AsyncRustlsConnector::from(tokio_rustls::TlsConnector::from(Arc::new(config)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::backups::settings::FtpSettings;
    use crate::backups::{test_support, BackupSettings};
    use tokio::net::TcpListener;

    fn access(port: u16, user: &str) -> FtpAccess {
        FtpAccess {
            host: "127.0.0.1".into(),
            port,
            user: user.into(),
            password: "secret".into(),
            secure: SecureMode::None,
        }
    }

    async fn write_local(name: &str, text: &str) -> std::path::PathBuf {
        let unique = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let path = std::env::temp_dir().join(format!(
            "finflow-ftp-{}-{unique}-{name}",
            std::process::id()
        ));
        std::fs::write(&path, text).unwrap();
        path
    }

    #[tokio::test]
    async fn upload_creates_the_directory_once_and_sends_the_file_unchanged() {
        let (addr, log) = test_support::spawn().await;
        let local = write_local("a.json", "{\"a\":1}\n{\"b\":[1,2]}\n").await;
        let name = local.file_name().unwrap().to_str().unwrap();
        upload_file(
            &access(addr.port(), "user"),
            &local,
            "/finflow-backups",
            name,
        )
        .await
        .unwrap();
        let commands = log.commands();
        assert_eq!(commands[0], "USER user");
        assert!(commands.contains(&"PASS secret".to_owned()), "{commands:?}");
        assert!(
            commands.contains(&"CWD finflow-backups".to_owned()),
            "{commands:?}"
        );
        assert!(
            commands.contains(&"MKD finflow-backups".to_owned()),
            "{commands:?}"
        );
        assert!(commands.contains(&"TYPE I".to_owned()), "{commands:?}");
        assert_eq!(commands.last().unwrap(), "QUIT");
        assert_eq!(
            String::from_utf8(log.file(name).unwrap()).unwrap(),
            "{\"a\":1}\n{\"b\":[1,2]}\n"
        );

        // Каталог уже есть: второй раз создаётся только соединение
        upload_file(
            &access(addr.port(), "user"),
            &local,
            "/finflow-backups",
            name,
        )
        .await
        .unwrap();
        let commands = log.commands();
        assert_eq!(
            commands
                .iter()
                .filter(|c| *c == "MKD finflow-backups")
                .count(),
            1
        );
        assert_eq!(
            commands.iter().filter(|c| c.starts_with("STOR ")).count(),
            2
        );
        // Каталог задаётся без ведущего и замыкающего слэша
        upload_file(
            &access(addr.port(), "user"),
            &local,
            "finflow-backups/",
            name,
        )
        .await
        .unwrap();
        let _ = std::fs::remove_file(&local);
    }

    #[tokio::test]
    async fn test_connection_asks_for_the_working_directory() {
        let (addr, log) = test_support::spawn().await;
        test_connection(&access(addr.port(), "user")).await.unwrap();
        let commands = log.commands();
        assert_eq!(commands, vec!["USER user", "PASS secret", "PWD", "QUIT"]);
    }

    #[tokio::test]
    async fn data_channel_protection_is_requested_explicitly() {
        // Для неявного TLS библиотека не отправляет PBSZ и PROT — это делает `protect_data_channel`.
        let (addr, log) = test_support::spawn().await;
        let mut ftp = AsyncRustlsFtpStream::connect_timeout(addr, CONNECT_TIMEOUT)
            .await
            .unwrap();
        protect_data_channel(&mut ftp).await.unwrap();
        let _ = ftp.quit().await;
        assert_eq!(log.commands(), vec!["PBSZ 0", "PROT P", "QUIT"]);
    }

    #[tokio::test]
    async fn failures_are_reported_in_russian() {
        let (addr, log) = test_support::spawn().await;
        let error = test_connection(&access(addr.port(), "bad"))
            .await
            .unwrap_err();
        assert_eq!(error.to_string(), "Неверное имя пользователя или пароль");
        assert_eq!(
            describe(&error),
            "Ошибка FTP: Неверное имя пользователя или пароль"
        );
        assert!(!log.commands().contains(&"PASS secret".to_owned()));

        let mut empty_host = access(addr.port(), "user");
        empty_host.host = "  ".into();
        assert_eq!(
            test_connection(&empty_host).await.unwrap_err().to_string(),
            "Не указан хост FTP-сервера"
        );

        let mut unknown = access(addr.port(), "user");
        unknown.host = "no-such-host.invalid".into();
        assert_eq!(
            test_connection(&unknown).await.unwrap_err().to_string(),
            "Неизвестный хост FTP-сервера"
        );

        // Порт, на котором никто не слушает
        let closed = TcpListener::bind("127.0.0.1:0")
            .await
            .unwrap()
            .local_addr()
            .unwrap();
        let error = test_connection(&access(closed.port(), "user"))
            .await
            .unwrap_err();
        assert_eq!(error.to_string(), "FTP-сервер отклонил подключение");

        // Явный TLS на сервере без TLS: сервер отвечает отказом на AUTH TLS
        let mut explicit = access(addr.port(), "user");
        explicit.secure = SecureMode::Explicit;
        let error = test_connection(&explicit).await.unwrap_err();
        assert!(
            error.to_string().contains("502 TLS is not supported here"),
            "{error}"
        );
        assert!(log.commands().contains(&"AUTH TLS".to_owned()));
        // Неявный TLS на сервере без TLS: рукопожатие не состоится
        let mut implicit = access(addr.port(), "user");
        implicit.secure = SecureMode::Implicit;
        let error = test_connection(&implicit).await.unwrap_err();
        assert!(
            error
                .to_string()
                .starts_with("Не удалось установить защищённое соединение"),
            "{error}"
        );
    }

    #[tokio::test]
    async fn missing_local_file_and_refused_directory_are_reported() {
        let (addr, _) = test_support::spawn().await;
        let missing = std::path::Path::new("finflow-no-such-file.json");
        let error = upload_file(&access(addr.port(), "user"), missing, "/d", "x.json")
            .await
            .unwrap_err();
        assert!(
            error
                .to_string()
                .starts_with("Не удалось открыть файл копии"),
            "{error}"
        );
        let local = write_local("b.json", "{}").await;
        let error = upload_file(&access(addr.port(), "user"), &local, "/denied", "b.json")
            .await
            .unwrap_err();
        assert!(
            error.to_string().starts_with("Сервер FTP ответил: 550"),
            "{error}"
        );
        let _ = std::fs::remove_file(&local);
    }

    #[test]
    fn remote_path_is_normalized() {
        assert_eq!(normalize_remote_path("  "), "/");
        assert_eq!(normalize_remote_path("/"), "/");
        assert_eq!(
            normalize_remote_path(" /finflow-backups/ "),
            "/finflow-backups"
        );
        assert_eq!(normalize_remote_path("/a//b//"), "/a//b");
    }

    #[test]
    fn access_uses_anonymous_by_default_and_maps_the_mode() {
        let defaults = BackupSettings::default();
        let settings = RuntimeSettings {
            settings: BackupSettings {
                ftp: FtpSettings {
                    secure: "implicit".into(),
                    ..defaults.ftp.clone()
                },
                ..defaults
            },
            ftp_password: Some("p".into()),
        };
        let access = settings.access();
        assert_eq!(access.user, "anonymous");
        assert_eq!(access.password, "p");
        assert_eq!(access.port, 21);
        assert_eq!(access.secure, SecureMode::Implicit);
    }
}
