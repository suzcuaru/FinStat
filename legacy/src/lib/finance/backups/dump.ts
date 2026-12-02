/**
 * Создание, список и удаление резервных копий.
 *
 * Копия — логический дамп всех таблиц (кроме `_prisma_migrations` и `Session`)
 * в файл JSON формата из контракта. Запись атомарная: временный файл, затем
 * переименование. Метаданные (включая состояние отправки на FTP) — в manifest.json.
 */
import { existsSync, mkdirSync, renameSync, statSync, readdirSync, unlinkSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { db } from '@/lib/db';
import {
  BACKUP_FILE_PATTERN,
  BACKUP_FORMAT,
  BACKUP_FORMAT_VERSION,
  checkBackupFile,
  computeChecksum,
  type BackupFile,
  type BackupKind,
} from './format';
import { backupsDir } from './paths';
import {
  findEntry,
  readManifest,
  updateManifest,
  type Manifest,
  type ManifestEntry,
} from './manifest';
import { TABLES, rowForDump, type TableSpec } from './tables';
import { backupFileName } from './schedule';
import packageJson from '../../../../package.json';

export interface BackupsItemFtp {
  status: 'off' | 'pending' | 'uploading' | 'uploaded' | 'failed';
  error: string | null;
  uploadedAt: string | null;
}

/** Форма копии для клиента (контракт, раздел 4). */
export interface BackupsItem {
  id: string;
  fileName: string;
  createdAt: string;
  sizeBytes: number;
  kind: BackupKind;
  local: boolean;
  ftp: BackupsItemFtp;
}

type PrismaLike = {
  findMany(): Promise<Array<unknown>>;
};

const DELEGATES: Record<TableSpec['delegate'], PrismaLike> = {
  user: db.user,
  account: db.account,
  category: db.category,
  transaction: db.transaction,
  budget: db.budget,
  goal: db.goal,
  recurringTransaction: db.recurringTransaction,
  setting: db.setting,
  currencyRate: db.currencyRate,
  backup: db.backup,
  aiChatMessage: db.aiChatMessage,
  ledgerAccount: db.ledgerAccount,
  entry: db.entry,
  posting: db.posting,
};

/** Имена применённых миграций — сравниваются при восстановлении. */
export async function appliedMigrations(): Promise<string[]> {
  const rows = (await db.$queryRawUnsafe<Array<{ migration_name: string }>>(
    'SELECT "migration_name" AS "migration_name" FROM "_prisma_migrations" ORDER BY "migration_name"'
  )) as Array<{ migration_name: string }>;
  return rows.map((row) => row.migration_name);
}

/** Прочитать все строки таблицы и привести даты к строкам ISO. */
async function dumpRows(spec: TableSpec): Promise<unknown[]> {
  const rows = await DELEGATES[spec.delegate].findMany();
  return rows.map((row) => rowForDump(spec, row as Record<string, unknown>));
}

function entryId(fileName: string): string {
  return fileName.replace(/\.json$/, '');
}

function toClientItem(entry: ManifestEntry, sizeBytes: number, local: boolean): BackupsItem {
  return {
    id: entry.id,
    fileName: entry.fileName,
    createdAt: entry.createdAt,
    sizeBytes,
    kind: entry.kind,
    local,
    ftp: {
      status: entry.ftp.status,
      error: entry.ftp.error,
      uploadedAt: entry.ftp.uploadedAt,
    },
  };
}

function filePathOf(entry: ManifestEntry): string {
  return join(backupsDir(), entry.fileName);
}

function manifestToItems(manifest: Manifest): BackupsItem[] {
  return manifest.backups
    .map((entry) => {
      const path = filePathOf(entry);
      const local = existsSync(path);
      const sizeBytes = local ? statSync(path).size : entry.sizeBytes;
      return toClientItem(entry, sizeBytes, local);
    })
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

/**
 * Создать копию: дамп всех таблиц, контрольная сумма, атомарная запись в
 * `${DATA_DIR}/backups/app/`, запись в manifest. Возвращает элемент списка копий.
 */
export async function createBackup(kind: BackupKind): Promise<BackupsItem> {
  const now = new Date();
  mkdirSync(backupsDir(), { recursive: true });
  const tables: Record<string, unknown[]> = {};
  for (const spec of TABLES) {
    tables[spec.name] = await dumpRows(spec);
  }
  const file: BackupFile = {
    format: BACKUP_FORMAT,
    version: BACKUP_FORMAT_VERSION,
    createdAt: now.toISOString(),
    appVersion: packageJson.version,
    migrations: await appliedMigrations(),
    kind,
    checksum: computeChecksum(tables),
    tables,
  };
  const fileName = backupFileName(now);
  const finalPath = join(backupsDir(), fileName);
  // Атомарная запись: сначала временный файл, затем переименование
  const tmpPath = `${finalPath}.tmp`;
  writeFileSync(tmpPath, JSON.stringify(file), 'utf8');
  renameSync(tmpPath, finalPath);

  const entry: ManifestEntry = {
    id: entryId(fileName),
    fileName,
    createdAt: file.createdAt,
    sizeBytes: statSync(finalPath).size,
    kind,
    ftp: { status: 'off', error: null, uploadedAt: null, lastAttemptAt: null },
  };
  updateManifest((manifest) => {
    if (!manifest.backups.some((existing) => existing.id === entry.id)) {
      manifest.backups.push(entry);
    }
    return manifest;
  });
  return toClientItem(entry, entry.sizeBytes, true);
}

/** Список копий: manifest + фактическое наличие файлов на диске. */
export function listBackups(): BackupsItem[] {
  const manifest = readManifest();
  const items = manifestToItems(manifest);
  const knownIds = new Set(items.map((item) => item.id));
  // Файлы без записи в manifest (например, оставшиеся от прошлого manifest'а) тоже показываем
  if (existsSync(backupsDir())) {
    for (const fileName of readdirSync(backupsDir())) {
      if (!BACKUP_FILE_PATTERN.test(fileName) || knownIds.has(entryId(fileName))) {
        continue;
      }
      const path = join(backupsDir(), fileName);
      const createdAt = statSync(path).mtime.toISOString();
      const entry: ManifestEntry = {
        id: entryId(fileName),
        fileName,
        createdAt,
        sizeBytes: statSync(path).size,
        kind: 'manual',
        ftp: { status: 'off', error: null, uploadedAt: null, lastAttemptAt: null },
      };
      items.push(toClientItem(entry, entry.sizeBytes, true));
    }
  }
  return items.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

export class BackupNotFoundError extends Error {
  constructor(message = 'Резервная копия не найдена') {
    super(message);
    this.name = 'BackupNotFoundError';
  }
}

/** Найти запись manifest по идентификатору копии; файл без записи регистрируется в manifest. */
export function getBackupEntry(backupId: string): ManifestEntry {
  const entry = findEntry(readManifest(), backupId);
  if (entry) {
    return entry;
  }
  const orphan = listBackups().find((candidate) => candidate.id === backupId);
  if (!orphan) {
    throw new BackupNotFoundError();
  }
  const synthetic: ManifestEntry = {
    id: orphan.id,
    fileName: orphan.fileName,
    createdAt: orphan.createdAt,
    sizeBytes: orphan.sizeBytes,
    kind: orphan.kind,
    ftp: { status: 'off', error: null, uploadedAt: null, lastAttemptAt: null },
  };
  updateManifest((current) => {
    current.backups.push(synthetic);
    return current;
  });
  return synthetic;
}

/** Путь к локальному файлу копии; файл должен существовать. */
export function getBackupFilePath(backupId: string): string {
  const entry = getBackupEntry(backupId);
  const path = filePathOf(entry);
  if (!existsSync(path)) {
    throw new BackupNotFoundError('Файл копии отсутствует локально');
  }
  return path;
}

/** Удалить только локальный файл копии; на FTP ничего не удаляется. */
export function deleteBackup(backupId: string): void {
  const entry = getBackupEntry(backupId);
  const path = filePathOf(entry);
  if (existsSync(path)) {
    unlinkSync(path);
  }
}

/** Прочитать и проверить локальный файл копии; текст ошибки — на русском. */
export function readBackupFile(backupId: string): BackupFile {
  const path = getBackupFilePath(backupId);
  const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'));
  const checked = checkBackupFile(parsed);
  if (!checked.ok) {
    throw new BackupFileError(checked.error);
  }
  return checked.file;
}

export class BackupFileError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BackupFileError';
  }
}
