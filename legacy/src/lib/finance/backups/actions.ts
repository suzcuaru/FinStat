/**
 * Обработчики действий резервного копирования для `POST /api/data`
 * (контракт Э3–Э4, раздел 4). Все действия — только администратору: право
 * проверяет диспетчер маршрута через `requireAdmin`. Тексты ошибок — на русском.
 */
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { HttpError, SESSION_COOKIE_NAME, verifyPassword, type SessionUser } from '@/lib/finance/auth';
import {
  BackupNotFoundError,
  getBackupEntry,
  getBackupFilePath,
  listBackups,
  deleteBackup,
} from './dump';
import { createBackupWithUpload } from './scheduler';
import { testFtpConnection, FtpError } from './ftp';
import { dataDir } from './paths';
import { RestoreValidationError, RestoreError, performRestore } from './restore';
import { nextRunAt } from './schedule';
import {
  applySettingsPatch,
  loadRuntimeSettings,
  loadStoredSettings,
  saveStoredSettings,
  toClientSettings,
} from './settings';
import { setFtpStatePending, uploadEntry } from './upload';

/** getBackupSettings → { settings } (пароль FTP заменён признаком «задан»). */
export async function handleGetBackupSettings(): Promise<NextResponse> {
  const stored = await loadStoredSettings();
  return NextResponse.json({ settings: toClientSettings(stored) });
}

/** setBackupSettings { settings } → { settings }. */
export async function handleSetBackupSettings(
  _admin: SessionUser,
  data: { settings: unknown }
): Promise<NextResponse> {
  const stored = await loadStoredSettings();
  const applied = applySettingsPatch(stored, data.settings);
  if ('error' in applied) {
    return NextResponse.json({ error: applied.error }, { status: 400 });
  }
  await saveStoredSettings(applied.next);
  const saved = await loadStoredSettings();
  return NextResponse.json({ settings: toClientSettings(saved) });
}

/** testFtpConnection → { ok: true } или 400 { error }. */
export async function handleTestFtpConnection(): Promise<NextResponse> {
  const settings = await loadRuntimeSettings();
  try {
    await testFtpConnection(settings);
    return NextResponse.json({ ok: true });
  } catch (error) {
    const message =
      error instanceof FtpError
        ? error.message
        : `Ошибка FTP: ${error instanceof Error ? error.message : String(error)}`;
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

/** listBackups → { backups, nextRunAt, dataDir }. */
export async function handleListBackups(): Promise<NextResponse> {
  const settings = await loadRuntimeSettings();
  return NextResponse.json({
    backups: listBackups(),
    nextRunAt: nextRunAt(new Date(), settings),
    dataDir: dataDir(),
  });
}

/** createBackupNow → { backup: BackupsItem }. */
export async function handleCreateBackupNow(): Promise<NextResponse> {
  const settings = await loadRuntimeSettings();
  const created = await createBackupWithUpload(settings, 'manual');
  const item = listBackups().find((candidate) => candidate.id === created.id);
  if (!item) {
    throw new Error('Созданная копия не найдена в списке');
  }
  return NextResponse.json({ backup: item });
}

/**
 * retryBackupUpload { backupId } → { backup: BackupsItem }; отправка идёт
 * асинхронно, статус обновляется в manifest.
 */
export async function handleRetryBackupUpload(
  _admin: SessionUser,
  data: { backupId: unknown }
): Promise<NextResponse> {
  if (typeof data.backupId !== 'string') {
    return NextResponse.json({ error: 'Укажите идентификатор копии' }, { status: 400 });
  }
  const settings = await loadRuntimeSettings();
  if (!settings.ftpEnabled) {
    return NextResponse.json({ error: 'Отправка на FTP выключена в настройках' }, { status: 400 });
  }
  let entry;
  try {
    entry = getBackupEntry(data.backupId);
  } catch (error) {
    if (error instanceof BackupNotFoundError) {
      throw new HttpError(404, error.message);
    }
    throw error;
  }
  try {
    getBackupFilePath(data.backupId);
  } catch (error) {
    if (error instanceof BackupNotFoundError) {
      return NextResponse.json({ error: 'Файл копии отсутствует локально' }, { status: 400 });
    }
    throw error;
  }
  setFtpStatePending(data.backupId);
  void uploadEntry(data.backupId, settings).then((outcome) => {
    if (outcome.status === 'failed') {
      console.error(`backups: повторная отправка не удалась: ${outcome.error ?? ''}`);
    }
  });
  const item = listBackups().find((candidate) => candidate.id === entry.id);
  if (!item) {
    throw new Error('Копия не найдена в списке');
  }
  return NextResponse.json({ backup: item });
}

/** deleteBackup { backupId } → { success: true } — только локальный файл. */
export async function handleDeleteBackup(
  _admin: SessionUser,
  data: { backupId: unknown }
): Promise<NextResponse> {
  if (typeof data.backupId !== 'string') {
    return NextResponse.json({ error: 'Укажите идентификатор копии' }, { status: 400 });
  }
  try {
    deleteBackup(data.backupId);
  } catch (error) {
    if (error instanceof BackupNotFoundError) {
      throw new HttpError(404, error.message);
    }
    throw error;
  }
  return NextResponse.json({ success: true });
}

/**
 * restoreBackup { backupId, password } — по разделу 3 контракта:
 * 401 при неверном пароле, 400 при ошибке проверки файла, 500 при сбое транзакции.
 */
export async function handleRestoreBackup(
  request: NextRequest,
  user: SessionUser,
  data: { backupId: unknown; password: unknown }
): Promise<NextResponse> {
  if (typeof data.backupId !== 'string') {
    return NextResponse.json({ error: 'Укажите идентификатор копии' }, { status: 400 });
  }
  if (typeof data.password !== 'string' || data.password === '') {
    return NextResponse.json({ error: 'Укажите пароль администратора' }, { status: 400 });
  }
  const dbUser = await db.user.findUnique({ where: { id: user.id } });
  const passwordOk = dbUser ? await verifyPassword(data.password, dbUser.passwordHash) : false;
  if (!dbUser || !passwordOk) {
    return NextResponse.json({ error: 'Неверный пароль администратора' }, { status: 401 });
  }
  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (!token) {
    throw new HttpError(401, 'Требуется вход');
  }
  try {
    const restored = await performRestore(data.backupId, user, token);
    return NextResponse.json({ success: true, restored });
  } catch (error) {
    if (error instanceof BackupNotFoundError) {
      // The copy was deleted (or never existed) after the list was shown
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    if (error instanceof RestoreValidationError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    if (error instanceof RestoreError) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    throw error;
  }
}
