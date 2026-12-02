/**
 * Формат файла резервной копии и его проверка — чистые функции без базы.
 *
 * Файл — логический дамп всех таблиц (кроме `_prisma_migrations` и `Session`) в JSON:
 * { format, version, createdAt, appVersion, migrations, kind, checksum, tables }.
 * `checksum` — SHA-256 канонического JSON поля `tables`; проверяется при каждом чтении.
 */
import { createHash } from 'node:crypto';

export const BACKUP_FORMAT = 'finflow-backup';
export const BACKUP_FORMAT_VERSION = 1;

export type BackupKind = 'scheduled' | 'manual' | 'safety';

export const BACKUP_KINDS: readonly BackupKind[] = ['scheduled', 'manual', 'safety'];

/** Имя файла копии: finflow-<ГГГГММДД-ЧЧММСС>.json */
export const BACKUP_FILE_PATTERN = /^finflow-\d{8}-\d{6}\.json$/;

export interface BackupFile {
  format: typeof BACKUP_FORMAT;
  version: number;
  createdAt: string;
  appVersion: string;
  migrations: string[];
  kind: BackupKind;
  checksum: string;
  tables: Record<string, unknown[]>;
}

/** Результат проверки файла: либо данные, либо русский текст ошибки. */
export type BackupFileCheck =
  | { ok: true; file: BackupFile }
  | { ok: false; error: string };

/** Канонический JSON: ключи объектов отсортированы — одинаковые данные дают одинаковую строку. */
export function canonicalJson(value: unknown): string {
  if (value === undefined) {
    return 'null';
  }
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(',')}]`;
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`).join(',')}}`;
}

/** SHA-256 канонического JSON таблиц копии. */
export function computeChecksum(tables: Record<string, unknown[]>): string {
  return createHash('sha256').update(canonicalJson(tables), 'utf8').digest('hex');
}

/**
 * Разобрать и проверить файл копии: формат, версия, вид, контрольная сумма,
 * список миграций. Возвращает понятный текст ошибки на русском.
 */
export function checkBackupFile(parsed: unknown): BackupFileCheck {
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { ok: false, error: 'Файл копии повреждён: это не объект JSON' };
  }
  const file = parsed as Record<string, unknown>;
  if (file.format !== BACKUP_FORMAT) {
    return { ok: false, error: 'Это не файл резервной копии FinFlow' };
  }
  if (file.version !== BACKUP_FORMAT_VERSION) {
    return { ok: false, error: 'Неподдерживаемая версия формата копии' };
  }
  if (typeof file.createdAt !== 'string' || Number.isNaN(Date.parse(file.createdAt))) {
    return { ok: false, error: 'В файле копии нет корректной даты создания' };
  }
  if (typeof file.appVersion !== 'string') {
    return { ok: false, error: 'В файле копии нет версии приложения' };
  }
  if (!isBackupKind(file.kind)) {
    return { ok: false, error: 'В файле копии неизвестный вид копии' };
  }
  if (!Array.isArray(file.migrations) || file.migrations.some((m) => typeof m !== 'string')) {
    return { ok: false, error: 'В файле копии некорректный список миграций' };
  }
  if (typeof file.tables !== 'object' || file.tables === null || Array.isArray(file.tables)) {
    return { ok: false, error: 'В файле копии нет данных таблиц' };
  }
  const tables = file.tables as Record<string, unknown[]>;
  for (const rows of Object.values(tables)) {
    if (!Array.isArray(rows)) {
      return { ok: false, error: 'В файле копии таблицы должны быть массивами строк' };
    }
  }
  if (typeof file.checksum !== 'string') {
    return { ok: false, error: 'В файле копии нет контрольной суммы' };
  }
  const expected = computeChecksum(tables);
  if (file.checksum !== expected) {
    return { ok: false, error: 'Контрольная сумма не совпадает: файл повреждён или подменён' };
  }
  return {
    ok: true,
    file: {
      format: BACKUP_FORMAT,
      version: BACKUP_FORMAT_VERSION,
      createdAt: file.createdAt,
      appVersion: file.appVersion,
      migrations: file.migrations as string[],
      kind: file.kind,
      checksum: file.checksum,
      tables,
    },
  };
}

export function isBackupKind(value: unknown): value is BackupKind {
  return typeof value === 'string' && (BACKUP_KINDS as readonly string[]).includes(value);
}

/** Списки миграций копии и текущей базы различаются. */
export function migrationsMismatchError(): string {
  return 'Копия сделана другой версией приложения: список миграций не совпадает с текущим';
}
