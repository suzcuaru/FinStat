/**
 * Отправка копий на FTP через basic-ftp.
 *
 * Режимы: без шифрования, явный TLS (AUTH TLS), неявный TLS (FTPS на 990).
 * Пассивный режим — базовый в basic-ftp. На сервере ничего не удаляется и
 * ничего не скачивается: только ensureDir + upload. Тайм-ауты на подключение
 * и команды; текст ошибки возвращается на русском для manifest.json.
 */
import { Client, type FileInfo } from 'basic-ftp';
import type { DecryptedBackupSettings } from './settings';

/** Тайм-аут сокета и команд, мс. */
export const FTP_TIMEOUT_MS = 20_000;

export class FtpError extends Error {}

/** Текст ошибки для manifest.json: общий префикс и русская причина. */
export function describeFtpError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return `Ошибка FTP: ${message}`;
}

function secureOption(mode: DecryptedBackupSettings['ftp']['secure']): boolean | 'implicit' {
  if (mode === 'implicit') {
    return 'implicit';
  }
  return mode === 'explicit';
}

interface AccessConfig {
  host: string;
  port: number;
  user: string;
  password: string;
  secure: boolean | 'implicit';
  secureOptions?: { rejectUnauthorized: boolean };
}

function accessConfig(settings: DecryptedBackupSettings): AccessConfig {
  return {
    host: settings.ftp.host,
    port: settings.ftp.port,
    user: settings.ftp.user || 'anonymous',
    password: settings.ftpPassword ?? '',
    secure: secureOption(settings.ftp.secure),
    // Домашние FTP-серверы обычно работают с самоподписанным сертификатом;
    // без этого FTPS с таким сертификатом не работает вовсе (решение этапа).
    secureOptions: { rejectUnauthorized: false },
  };
}

async function withClient<T>(
  settings: DecryptedBackupSettings,
  action: (client: Client) => Promise<T>
): Promise<T> {
  const client = new Client(FTP_TIMEOUT_MS);
  try {
    await client.access(accessConfig(settings));
    return await action(client);
  } finally {
    client.close();
  }
}

/** Проверить соединение: подключиться и узнать рабочий каталог. */
export async function testFtpConnection(settings: DecryptedBackupSettings): Promise<void> {
  if (!settings.ftp.host) {
    throw new FtpError('Не указан хост FTP-сервера');
  }
  await withClient(settings, async (client) => {
    await client.pwd();
  });
}

/**
 * Отправить файл копии в `remotePath`. Каталог создаётся при необходимости.
 * Существующий файл с тем же именем перезаписывается (повторная отправка после сбоя).
 */
export async function uploadBackupFile(
  settings: DecryptedBackupSettings,
  localPath: string,
  remoteFileName: string
): Promise<void> {
  if (!settings.ftp.host) {
    throw new FtpError('Не указан хост FTP-сервера');
  }
  const remotePath = normalizeRemotePath(settings.ftp.remotePath);
  await withClient(settings, async (client) => {
    await client.ensureDir(remotePath);
    // С началом загрузки рабочий каталог уже целевой; явный возврат в корень не нужен
    await client.uploadFrom(localPath, `${remotePath}/${remoteFileName}`);
  });
}

function normalizeRemotePath(path: string): string {
  const trimmed = path.trim();
  if (!trimmed || trimmed === '/') {
    return '/';
  }
  return trimmed.replace(/\/+$/, '');
}

/**
 * Есть ли файл с таким именем в удалённом каталоге (используется проверками,
 * чтобы убедиться, что очистка локальных копий не трогает FTP).
 */
export async function remoteFileExists(
  settings: DecryptedBackupSettings,
  remoteFileName: string
): Promise<boolean> {
  const remotePath = normalizeRemotePath(settings.ftp.remotePath);
  return withClient(settings, async (client) => {
    const list: FileInfo[] = await client.list(remotePath);
    return list.some((info) => info.name === remoteFileName && !info.isDirectory);
  });
}
