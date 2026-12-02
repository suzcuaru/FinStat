//! Учебный FTP-сервер для проверок: приветствие, вход, каталоги, пассивный режим, приём файла.
//! Никакой сети, кроме кольцевого интерфейса; сервер отвечает на минимальный набор команд.

use std::net::SocketAddr;
use std::sync::{Arc, Mutex as StdMutex};

use tokio::io::{AsyncBufReadExt as _, AsyncReadExt as _, AsyncWriteExt as _, BufReader};
use tokio::net::{TcpListener, TcpStream};

#[derive(Default)]
pub(crate) struct FtpLog {
    pub commands: StdMutex<Vec<String>>,
    pub files: StdMutex<Vec<(String, Vec<u8>)>>,
    dirs: StdMutex<Vec<String>>,
}

impl FtpLog {
    pub fn commands(&self) -> Vec<String> {
        self.commands.lock().unwrap().clone()
    }

    pub fn file(&self, name: &str) -> Option<Vec<u8>> {
        self.files
            .lock()
            .unwrap()
            .iter()
            .find(|(file, _)| file == name)
            .map(|(_, bytes)| bytes.clone())
    }
}

/// Запускает сервер на случайном порту кольцевого интерфейса.
pub(crate) async fn spawn() -> (SocketAddr, Arc<FtpLog>) {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let log = Arc::new(FtpLog::default());
    let server_log = log.clone();
    tokio::spawn(async move {
        while let Ok((stream, _)) = listener.accept().await {
            let log = server_log.clone();
            tokio::spawn(serve(stream, log));
        }
    });
    (addr, log)
}

async fn serve(stream: TcpStream, log: Arc<FtpLog>) {
    let (reader, mut writer) = stream.into_split();
    let mut lines = BufReader::new(reader);
    if writer.write_all(b"220 test FTP server\r\n").await.is_err() {
        return;
    }
    let mut data_listener: Option<TcpListener> = None;
    loop {
        let mut current = String::new();
        if lines.read_line(&mut current).await.unwrap_or(0) == 0 {
            return;
        }
        let line = current.trim_end().to_owned();
        log.commands.lock().unwrap().push(line.clone());
        let (command, arg) = line.split_once(' ').unwrap_or((line.as_str(), ""));
        let reply = match command.to_ascii_uppercase().as_str() {
            "USER" if arg == "bad" => "530 login incorrect\r\n".to_owned(),
            "USER" => "331 password required\r\n".to_owned(),
            "PASS" => "230 logged in\r\n".to_owned(),
            "TYPE" | "PBSZ" | "PROT" | "OPTS" => "200 ok\r\n".to_owned(),
            "AUTH" => "502 TLS is not supported here\r\n".to_owned(),
            "PWD" => "257 \"/srv\" is the current directory\r\n".to_owned(),
            "CWD" if arg == "denied" => "550 permission denied\r\n".to_owned(),
            "CWD" => {
                let known = log.dirs.lock().unwrap().iter().any(|dir| dir == arg);
                if known {
                    "250 directory changed\r\n".to_owned()
                } else {
                    "550 no such directory\r\n".to_owned()
                }
            }
            "MKD" => {
                log.dirs.lock().unwrap().push(arg.to_owned());
                "257 directory created\r\n".to_owned()
            }
            "PASV" => {
                let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
                let port = listener.local_addr().unwrap().port();
                data_listener = Some(listener);
                format!(
                    "227 Entering Passive Mode (127,0,0,1,{},{})\r\n",
                    port / 256,
                    port % 256
                )
            }
            "STOR" => match data_listener.take() {
                None => "425 no data connection\r\n".to_owned(),
                Some(listener) => {
                    writer.write_all(b"150 ok to send\r\n").await.ok();
                    if let Ok((mut data, _)) = listener.accept().await {
                        let mut bytes = Vec::new();
                        let _ = data.read_to_end(&mut bytes).await;
                        log.files.lock().unwrap().push((arg.to_owned(), bytes));
                    }
                    "226 transfer complete\r\n".to_owned()
                }
            },
            "QUIT" => "221 bye\r\n".to_owned(),
            _ => "502 not implemented\r\n".to_owned(),
        };
        if writer.write_all(reply.as_bytes()).await.is_err() || command == "QUIT" {
            return;
        }
    }
}
