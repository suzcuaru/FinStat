/**
 * Клиентские помощники для резервных копий (контракт: agent-ctx/E3-E4-CONTRACT.md, разделы 2–5).
 * Все действия сервер выполняет только для администратора (иначе 403).
 * Пароль FTP сервер никогда не возвращает — только признак «задан» (passwordSet).
 */
import { apiPost, ApiError } from './api'

/** Вид копии */
export type BackupKind = 'scheduled' | 'manual' | 'safety'

/** Состояние копии на FTP */
export type BackupFtpStatus = 'off' | 'pending' | 'uploading' | 'uploaded' | 'failed'

/** Режим шифрования FTP-соединения */
export type FtpSecureMode = 'none' | 'explicit' | 'implicit'

export interface BackupFtpInfo {
  status: BackupFtpStatus
  error: string | null
  uploadedAt: string | null
}

export interface BackupItem {
  id: string
  fileName: string
  createdAt: string
  sizeBytes: number
  kind: BackupKind
  local: boolean
  ftp: BackupFtpInfo
}

/** Ответ listBackups */
export interface BackupListData {
  backups: BackupItem[]
  nextRunAt: string | null
  dataDir: string
}

export interface FtpSettings {
  host: string
  port: number
  user: string
  passwordSet: boolean
  secure: FtpSecureMode
  remotePath: string
}

export interface BackupSettings {
  scheduleEnabled: boolean
  scheduleTime: string
  timeZone: string
  localEnabled: boolean
  localKeepDays: number
  ftpEnabled: boolean
  ftp: FtpSettings
}

/**
 * Частичный объект для setBackupSettings. Особое поле — ftp.password:
 * строка — задать новый пароль, пустая строка — удалить, отсутствие — не менять.
 */
export interface BackupSettingsPatch {
  scheduleEnabled?: boolean
  scheduleTime?: string
  timeZone?: string
  localEnabled?: boolean
  localKeepDays?: number
  ftpEnabled?: boolean
  ftp?: {
    host?: string
    port?: number
    user?: string
    secure?: FtpSecureMode
    remotePath?: string
    password?: string
  }
}

/** Ответ restoreBackup */
export interface RestoreBackupResult {
  restored: {
    createdAt: string
    users: number
    accounts: number
    transactions: number
  }
}

/** Подписи видов копий (общие для списка и диалога восстановления) */
export const BACKUP_KIND_LABELS: Record<BackupKind, string> = {
  scheduled: 'По расписанию',
  manual: 'Вручную',
  safety: 'Перед восстановлением',
}

/** Подписи состояний копии на FTP */
export const BACKUP_FTP_STATUS_LABELS: Record<BackupFtpStatus, string> = {
  off: 'FTP выключен',
  pending: 'Ожидает отправки',
  uploading: 'Отправляется',
  uploaded: 'Отправлено на FTP',
  failed: 'Ошибка FTP',
}

/** getBackupSettings */
export async function fetchBackupSettings(): Promise<BackupSettings> {
  const data = await apiPost<{ settings: BackupSettings }>('getBackupSettings')
  return data.settings
}

/** setBackupSettings — частичное обновление настроек */
export async function saveBackupSettings(patch: BackupSettingsPatch): Promise<BackupSettings> {
  const data = await apiPost<{ settings: BackupSettings }>('setBackupSettings', { settings: patch })
  return data.settings
}

/**
 * testFtpConnection — проверяет сохранённые параметры FTP
 * (поэтому перед проверкой настройки нужно сохранить).
 */
export async function testFtpConnection(): Promise<void> {
  await apiPost<{ ok: true }>('testFtpConnection')
}

/** listBackups — список копий, следующее плановое время и каталог копий */
export async function fetchBackups(): Promise<BackupListData> {
  return apiPost<BackupListData>('listBackups')
}

/** createBackupNow — создать копию немедленно */
export async function createBackupNow(): Promise<BackupItem> {
  const data = await apiPost<{ backup: BackupItem }>('createBackupNow')
  return data.backup
}

/**
 * retryBackupUpload — повторить отправку копии на FTP.
 * Статус обновляется асинхронно, поэтому после вызова список нужно перечитать с задержкой.
 */
export async function retryBackupUpload(backupId: string): Promise<BackupItem> {
  const data = await apiPost<{ backup: BackupItem }>('retryBackupUpload', { backupId })
  return data.backup
}

/**
 * deleteBackup — удаляет только локальный файл копии.
 * На FTP ничего не удаляется.
 */
export async function deleteBackup(backupId: string): Promise<void> {
  await apiPost('deleteBackup', { backupId })
}

/**
 * restoreBackup — восстановление с подтверждением паролем администратора.
 * 401 от этого действия означает неверный пароль, а не истечение сессии,
 * поэтому вход не сбрасывается (см. apiPost в api.ts).
 */
export async function restoreBackup(backupId: string, password: string): Promise<RestoreBackupResult> {
  const data = await apiPost<RestoreBackupResult>(
    'restoreBackup',
    { backupId, password },
    { keepSessionOn401: true }
  )
  return data
}

/** Ссылка на скачивание копии (cookie сессии передаётся браузером автоматически) */
export function backupDownloadUrl(backupId: string): string {
  return `/api/backups/${encodeURIComponent(backupId)}/download`
}

/**
 * Скачать копию файлом через fetch с blob — чтобы показать текст ошибки
 * из ответа сервера, а не открывать пустую страницу.
 */
export async function downloadBackupFile(backup: Pick<BackupItem, 'id' | 'fileName'>): Promise<void> {
  const res = await fetch(backupDownloadUrl(backup.id))
  if (!res.ok) {
    let message = `Не удалось скачать копию (${res.status})`
    try {
      const data = (await res.json()) as { error?: unknown }
      if (typeof data?.error === 'string' && data.error) message = data.error
    } catch {
      // Тело не JSON — оставляем общий текст
    }
    throw new ApiError(res.status, message)
  }
  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = backup.fileName
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  URL.revokeObjectURL(url)
}

/** Размер копии в удобных единицах (Б / КБ / МБ / ГБ) */
export function formatBackupSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—'
  if (bytes < 1024) return `${bytes} Б`
  const units = ['КБ', 'МБ', 'ГБ']
  let value = bytes
  let unitIndex = -1
  do {
    value /= 1024
    unitIndex += 1
  } while (value >= 1024 && unitIndex < units.length - 1)
  return `${value.toFixed(value >= 100 ? 0 : 1)} ${units[unitIndex]}`
}
