/**
 * manifest.json — состояние каталога копий: каждая копия и её отправка на FTP,
 * время последнего планового прогона. Запись атомарная (временный файл + переименование).
 */
import { readFileSync, renameSync, writeFileSync, existsSync } from 'node:fs';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { manifestPath } from './paths';
import { isBackupKind, type BackupKind } from './format';

export type FtpStatus = 'off' | 'pending' | 'uploading' | 'uploaded' | 'failed';

export const FTP_STATUSES: readonly FtpStatus[] = ['off', 'pending', 'uploading', 'uploaded', 'failed'];

/** Внутреннее состояние FTP-отправки в manifest (клиенту отдаётся без служебных полей). */
export interface ManifestFtpState {
  status: FtpStatus;
  error: string | null;
  uploadedAt: string | null;
  /** Внутреннее: время последней попытки — для паузы между повторами. */
  lastAttemptAt?: string | null;
}

export interface ManifestEntry {
  id: string;
  fileName: string;
  createdAt: string;
  sizeBytes: number;
  kind: BackupKind;
  ftp: ManifestFtpState;
}

export interface Manifest {
  version: number;
  /** Ключ последнего планового прогона «YYYY-MM-DD HH:mm» в поясе расписания. */
  lastScheduledRun: string | null;
  backups: ManifestEntry[];
}

export const MANIFEST_VERSION = 1;

export function emptyManifest(): Manifest {
  return { version: MANIFEST_VERSION, lastScheduledRun: null, backups: [] };
}

function normalizeEntry(raw: Record<string, unknown>): ManifestEntry | null {
  const ftpRaw = (typeof raw.ftp === 'object' && raw.ftp !== null ? raw.ftp : {}) as Record<string, unknown>;
  const status = typeof ftpRaw.status === 'string' && (FTP_STATUSES as readonly string[]).includes(ftpRaw.status)
    ? (ftpRaw.status as FtpStatus)
    : 'off';
  const kind = isBackupKind(raw.kind) ? raw.kind : 'manual';
  const fileName = typeof raw.fileName === 'string' ? raw.fileName : null;
  const createdAt = typeof raw.createdAt === 'string' ? raw.createdAt : null;
  if (!fileName || !createdAt) {
    return null;
  }
  return {
    id: typeof raw.id === 'string' ? raw.id : fileName.replace(/\.json$/, ''),
    fileName,
    createdAt,
    sizeBytes: typeof raw.sizeBytes === 'number' && raw.sizeBytes >= 0 ? raw.sizeBytes : 0,
    kind,
    ftp: {
      status,
      error: typeof ftpRaw.error === 'string' ? ftpRaw.error : null,
      uploadedAt: typeof ftpRaw.uploadedAt === 'string' ? ftpRaw.uploadedAt : null,
      lastAttemptAt: typeof ftpRaw.lastAttemptAt === 'string' ? ftpRaw.lastAttemptAt : null,
    },
  };
}

/** Прочитать manifest.json; отсутствующий или повреждённый файл — пустой manifest. */
export function readManifest(): Manifest {
  const path = manifestPath();
  if (!existsSync(path)) {
    return emptyManifest();
  }
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'));
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return emptyManifest();
    }
    const raw = parsed as Record<string, unknown>;
    const backupsRaw = Array.isArray(raw.backups) ? raw.backups : [];
    const backups = backupsRaw
      .map((entry) =>
        typeof entry === 'object' && entry !== null && !Array.isArray(entry)
          ? normalizeEntry(entry as Record<string, unknown>)
          : null
      )
      .filter((entry): entry is ManifestEntry => entry !== null);
    return {
      version: MANIFEST_VERSION,
      lastScheduledRun: typeof raw.lastScheduledRun === 'string' ? raw.lastScheduledRun : null,
      backups,
    };
  } catch {
    return emptyManifest();
  }
}

/** Записать manifest.json атомарно. */
export function writeManifest(manifest: Manifest): void {
  const path = manifestPath();
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  renameSync(tmp, path);
}

/** Обновить manifest и вернуть новую версию (запись на диск — только при изменениях). */
export function updateManifest(mutate: (manifest: Manifest) => Manifest): Manifest {
  const next = mutate(readManifest());
  writeManifest(next);
  return next;
}

export function findEntry(manifest: Manifest, backupId: string): ManifestEntry | undefined {
  return manifest.backups.find((entry) => entry.id === backupId);
}
