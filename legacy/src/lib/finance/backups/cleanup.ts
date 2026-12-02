/**
 * Очистка локальных копий по сроку — выбор удаляемых файлов (чистая функция)
 * и само удаление файлов.
 *
 * `localKeepDays = 0` означает «не удалять никогда». На FTP ничего не удаляется.
 */
import { unlinkSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { backupsDir } from './paths';
import { readManifest, type ManifestEntry } from './manifest';
import { BACKUP_FILE_PATTERN } from './format';

export interface ExpiryInput {
  id: string;
  fileName: string;
  createdAt: Date;
}

/** Выбрать копии старше `keepDays` дней; при keepDays = 0 ничего не удаляется. */
export function selectExpired(items: ExpiryInput[], now: Date, keepDays: number): string[] {
  if (keepDays <= 0) {
    return [];
  }
  const cutoff = now.getTime() - keepDays * 24 * 60 * 60 * 1000;
  return items
    .filter((item) => item.createdAt.getTime() < cutoff && BACKUP_FILE_PATTERN.test(item.fileName))
    .map((item) => item.id);
}

export interface CleanupResult {
  deleted: string[];
}

/**
 * Удалить локальные файлы копий старше срока. Записи manifest остаются
 * (с признаком «нет локально», если файл был на FTP) — история отправок сохраняется.
 */
export async function cleanupOldBackups(keepDays: number, now: Date = new Date()): Promise<CleanupResult> {
  if (keepDays <= 0) {
    return { deleted: [] };
  }
  const manifest = readManifest();
  const candidates: ExpiryInput[] = manifest.backups.map((entry) => ({
    id: entry.id,
    fileName: entry.fileName,
    createdAt: new Date(entry.createdAt),
  }));
  const expiredIds = new Set(selectExpired(candidates, now, keepDays));
  if (expiredIds.size === 0) {
    return { deleted: [] };
  }
  const deleted: string[] = [];
  for (const id of expiredIds) {
    const entry: ManifestEntry | undefined = manifest.backups.find((e) => e.id === id);
    if (!entry) {
      continue;
    }
    const filePath = join(backupsDir(), entry.fileName);
    try {
      if (existsSync(filePath)) {
        unlinkSync(filePath);
        deleted.push(id);
      }
    } catch (error) {
      console.error(`backups: не удалось удалить файл ${entry.fileName}`, error);
    }
  }
  // Записи manifest остаются нарочно: они хранят состояние отправки на FTP,
  // а признак «есть ли файл локально» список копий определяет по каталогу.
  return { deleted };
}
