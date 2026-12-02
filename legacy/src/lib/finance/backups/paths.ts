/**
 * Каталоги данных: `DATA_DIR` — корень данных (база, копии, секрет).
 * Вне Docker, когда `DATA_DIR` не задан, используется `./data`.
 */
import { join } from 'node:path';

export function dataDir(): string {
  const fromEnv = process.env.DATA_DIR;
  if (fromEnv && fromEnv.trim() !== '') {
    return fromEnv;
  }
  return join(process.cwd(), 'data');
}

/** Каталог копий: `${DATA_DIR}/backups/app/` (контракт, раздел 2). */
export function backupsDir(): string {
  return join(dataDir(), 'backups', 'app');
}

/** Путь к manifest.json — состояние отправки копий на FTP и прошлых плановых запусков. */
export function manifestPath(): string {
  return join(backupsDir(), 'manifest.json');
}

/** Путь к файлу секрета, когда FINFLOW_SECRET не задан. */
export function secretFilePath(): string {
  return join(dataDir(), '.finflow-secret');
}
