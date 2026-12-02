/**
 * Планировщик резервных копий внутри процесса сервера (запускается из
 * `src/instrumentation.ts`).
 *
 * Раз в минуту:
 * - проверяет расписание и создаёт плановую копию не более одного раза на дату
 *   и время (ключ прогона хранится в manifest.json);
 * - повторяет отправку на FTP копий в состоянии pending/failed (с паузой между
 *   попытками);
 * - чистит локальные копии по сроку хранения.
 *
 * Отключение: переменная окружения `FINFLOW_JOBS=0` — планировщик не стартует
 * вовсе. Это же удобно в разработке (`next dev` тоже вызывает instrumentation):
 * `FINFLOW_JOBS=0 bun run dev`.
 */
import { createBackup, listBackups } from './dump';
import { cleanupOldBackups } from './cleanup';
import { readManifest, updateManifest, type ManifestEntry } from './manifest';
import { loadRuntimeSettings, type DecryptedBackupSettings } from './settings';
import { scheduleDecision } from './schedule';
import { isMaintenanceActive } from './maintenance';
import { shouldRetryUpload, uploadEntry, removeLocalFile, currentFtpState } from './upload';

const TICK_INTERVAL_MS = 60_000;
const FIRST_TICK_DELAY_MS = 5_000;

interface SchedulerGlobal {
  __finflowSchedulerStarted?: boolean;
  __finflowSchedulerRunning?: boolean;
}

const globalRef = globalThis as SchedulerGlobal;

export interface TickResult {
  scheduledCreated: string | null;
  uploadsRetried: number;
  cleanupDeleted: number;
  skipped: 'maintenance' | 'busy' | null;
}

/** Запустить планировщик (безопасно вызывать повторно). FINFLOW_JOBS=0 — не запускать. */
export function startScheduler(): void {
  if (process.env.FINFLOW_JOBS === '0') {
    console.log('backups: планировщик отключён (FINFLOW_JOBS=0)');
    return;
  }
  if (globalRef.__finflowSchedulerStarted) {
    return;
  }
  globalRef.__finflowSchedulerStarted = true;
  console.log('backups: планировщик запущен, проверка расписания раз в минуту');
  setTimeout(() => void runTick(), FIRST_TICK_DELAY_MS);
  setInterval(() => void runTick(), TICK_INTERVAL_MS);
}

async function runTick(): Promise<void> {
  try {
    await schedulerTick(new Date());
  } catch (error) {
    console.error('backups: ошибка такта планировщика', error);
  }
}

/** Один такт планировщика (экспортируется для проверок). */
export async function schedulerTick(now: Date = new Date()): Promise<TickResult> {
  if (isMaintenanceActive()) {
    return emptyTick('maintenance');
  }
  if (globalRef.__finflowSchedulerRunning) {
    return emptyTick('busy');
  }
  globalRef.__finflowSchedulerRunning = true;
  try {
    const settings = await loadRuntimeSettings();
    const scheduledCreated = await runScheduledBackup(now, settings);
    const uploadsRetried = await retryPendingUploads(settings);
    const cleanupDeleted = await runCleanup(settings);
    return { scheduledCreated, uploadsRetried, cleanupDeleted, skipped: null };
  } finally {
    globalRef.__finflowSchedulerRunning = false;
  }
}

function emptyTick(skipped: NonNullable<TickResult['skipped']>): TickResult {
  return { scheduledCreated: null, uploadsRetried: 0, cleanupDeleted: 0, skipped };
}

/** Плановая копия: не более одного раза на дату и время (ключ прогона в manifest). */
async function runScheduledBackup(
  now: Date,
  settings: DecryptedBackupSettings
): Promise<string | null> {
  const manifest = readManifest();
  const decision = scheduleDecision(now, settings, manifest.lastScheduledRun);
  if (!decision.fire) {
    if (manifest.lastScheduledRun === null) {
      // Первый запуск сервера: фиксируем момент, чтобы не создавать копию «задним числом»
      updateManifest((current) => ({ ...current, lastScheduledRun: decision.runKey }));
    }
    return null;
  }
  // Отмечаем прогон до создания: даже долгая отправка не вызовет повторного запуска
  updateManifest((current) => ({ ...current, lastScheduledRun: decision.runKey }));
  try {
    const item = await createBackupWithUpload(settings, 'scheduled');
    console.log(`backups: создана плановая копия ${item.fileName}`);
    return item.id;
  } catch (error) {
    console.error('backups: не удалось создать плановую копию', error);
    return null;
  }
}

/** Создать копию, отправить на FTP (если включён) и убрать локальный файл, если хранение выключено. */
export async function createBackupWithUpload(
  settings: DecryptedBackupSettings,
  kind: 'scheduled' | 'manual' | 'safety'
): Promise<{ id: string; fileName: string }> {
  const item = await createBackup(kind);
  if (settings.ftpEnabled) {
    await uploadEntry(item.id, settings);
  }
  if (!settings.localEnabled) {
    const ftpState = currentFtpState(item.id);
    const safe = !settings.ftpEnabled || ftpState.status === 'uploaded';
    if (safe) {
      removeLocalFile(item.id);
    }
  }
  // Очистка по сроку — после каждой копии (контракт, раздел 2)
  await runCleanup(settings);
  return { id: item.id, fileName: item.fileName };
}

/** Повторная отправка копий в состоянии pending/failed (с паузой между попытками). */
async function retryPendingUploads(settings: DecryptedBackupSettings): Promise<number> {
  if (!settings.ftpEnabled) {
    return 0;
  }
  const now = new Date();
  const due = listBackupsRaw().filter((entry) => shouldRetryUpload(entry, now));
  let retried = 0;
  for (const entry of due) {
    const outcome = await uploadEntry(entry.id, settings);
    if (outcome.status === 'uploaded') {
      console.log(`backups: копия ${entry.fileName} отправлена на FTP`);
    } else {
      console.error(`backups: не удалось отправить ${entry.fileName} на FTP: ${outcome.error ?? ''}`);
    }
    retried += 1;
  }
  return retried;
}

function listBackupsRaw(): ManifestEntry[] {
  return readManifest().backups;
}

/** Очистка локальных копий по сроку: после каждой копии и при старте. */
async function runCleanup(settings: DecryptedBackupSettings): Promise<number> {
  const keepDays = settings.localEnabled ? settings.localKeepDays : 0;
  const result = await cleanupOldBackups(keepDays);
  return result.deleted.length;
}
