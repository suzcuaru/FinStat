/**
 * Отправка копий на FTP с обновлением состояния в manifest.json.
 *
 * Общий код для планировщика, `createBackupNow` и `retryBackupUpload`.
 * Сбой отправки не отменяет локальную копию; повтор разрешён с паузой,
 * чтобы не долбить недоступный сервер каждую минуту.
 */
import { join } from 'node:path';
import { existsSync, unlinkSync } from 'node:fs';
import { backupsDir } from './paths';
import {
  getBackupEntry,
  getBackupFilePath,
  type BackupsItemFtp,
} from './dump';
import { updateManifest, type ManifestEntry } from './manifest';
import { describeFtpError, uploadBackupFile } from './ftp';
import type { DecryptedBackupSettings } from './settings';

/** Минимальная пауза между повторными попытками отправки. */
export const FTP_RETRY_PAUSE_MS = 10 * 60 * 1000;

function nowIso(): string {
  return new Date().toISOString();
}

function setFtpState(backupId: string, ftp: ManifestEntry['ftp']): void {
  updateManifest((manifest) => {
    const entry = manifest.backups.find((candidate) => candidate.id === backupId);
    if (entry) {
      entry.ftp = ftp;
    }
    return manifest;
  });
}

function ftpStateOf(entry: ManifestEntry | undefined): BackupsItemFtp {
  if (!entry) {
    return { status: 'off', error: null, uploadedAt: null };
  }
  return {
    status: entry.ftp.status,
    error: entry.ftp.error,
    uploadedAt: entry.ftp.uploadedAt,
  };
}

/** Прочитать текущее состояние отправки копии для ответа API. */
export function currentFtpState(backupId: string): BackupsItemFtp {
  return ftpStateOf(getBackupEntryQuietly(backupId));
}

function getBackupEntryQuietly(backupId: string): ManifestEntry | undefined {
  try {
    return getBackupEntry(backupId);
  } catch {
    return undefined;
  }
}

/** Пора ли повторять отправку: статус pending/failed и пауза после прошлой попытки. */
export function shouldRetryUpload(entry: ManifestEntry, now: Date = new Date()): boolean {
  if (entry.ftp.status !== 'pending' && entry.ftp.status !== 'failed') {
    return false;
  }
  const last = entry.ftp.lastAttemptAt ? Date.parse(entry.ftp.lastAttemptAt) : 0;
  return Number.isNaN(last) || now.getTime() - last >= FTP_RETRY_PAUSE_MS;
}

/** Отметить копию как ожидающую отправки (статус обновится асинхронно). */
export function setFtpStatePending(backupId: string): void {
  setFtpState(backupId, {
    status: 'pending',
    error: null,
    uploadedAt: null,
    lastAttemptAt: null,
  });
}

export interface UploadOutcome {
  status: 'uploaded' | 'failed';
  error: string | null;
  uploadedAt: string | null;
}

/**
 * Отправить одну копию сейчас: статус uploading → uploaded/failed в manifest.
 * Файл должен быть локально; при отправке на FTP файл остаётся на месте.
 */
export async function uploadEntry(
  backupId: string,
  settings: DecryptedBackupSettings
): Promise<UploadOutcome> {
  setFtpState(backupId, {
    status: 'uploading',
    error: null,
    uploadedAt: null,
    lastAttemptAt: nowIso(),
  });
  try {
    const entry = getBackupEntry(backupId);
    const localPath = getBackupFilePath(backupId);
    await uploadBackupFile(settings, localPath, entry.fileName);
    const outcome: UploadOutcome = { status: 'uploaded', error: null, uploadedAt: nowIso() };
    setFtpState(backupId, {
      status: outcome.status,
      error: outcome.error,
      uploadedAt: outcome.uploadedAt,
      lastAttemptAt: nowIso(),
    });
    return outcome;
  } catch (error) {
    const outcome: UploadOutcome = {
      status: 'failed',
      error: describeFtpError(error),
      uploadedAt: null,
    };
    setFtpState(backupId, {
      status: outcome.status,
      error: outcome.error,
      uploadedAt: null,
      lastAttemptAt: nowIso(),
    });
    return outcome;
  }
}

/**
 * Удалить локальный файл копии (когда локальное хранение выключено и копия
 * уже сохранена на FTP). Запись manifest остаётся — копия числится «не локально».
 */
export function removeLocalFile(backupId: string): void {
  try {
    const entry = getBackupEntry(backupId);
    const path = join(backupsDir(), entry.fileName);
    if (existsSync(path)) {
      unlinkSync(path);
    }
  } catch (error) {
    console.error('backups: не удалось удалить локальный файл копии', error);
  }
}
