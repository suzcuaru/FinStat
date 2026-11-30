'use client'

import { useState } from 'react'
import {
  Archive,
  Clock,
  CloudUpload,
  Download,
  Loader2,
  RotateCcw,
  Trash2,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { ApiError } from '@/lib/finance/api'
import { useToast } from '@/hooks/use-toast'
import {
  deleteBackup,
  downloadBackupFile,
  formatBackupSize,
  retryBackupUpload,
  BACKUP_FTP_STATUS_LABELS,
  BACKUP_KIND_LABELS,
  type BackupFtpStatus,
  type BackupItem,
} from '@/lib/finance/backup-utils'

/* ------------------------------------------------------------------ */
/*  Backup list — список копий с действиями                             */
/* ------------------------------------------------------------------ */

interface BackupListProps {
  backups: BackupItem[]
  /** Перечитать список после изменения (удаление, повторная отправка) */
  onRefresh: () => void
  /** Открыть диалог восстановления для копии */
  onRestore: (backup: BackupItem) => void
}

function ftpStatusBadgeVariant(status: BackupFtpStatus): 'default' | 'secondary' | 'outline' | 'destructive' {
  switch (status) {
    case 'uploaded':
    case 'uploading':
      return 'default'
    case 'failed':
      return 'destructive'
    case 'pending':
      return 'outline'
    default:
      return 'secondary'
  }
}

export function BackupList({ backups, onRefresh, onRestore }: BackupListProps) {
  const { toast } = useToast()
  const [deleteTarget, setDeleteTarget] = useState<BackupItem | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [downloadingId, setDownloadingId] = useState<string | null>(null)
  const [retryingId, setRetryingId] = useState<string | null>(null)

  const handleDownload = async (backup: BackupItem) => {
    setDownloadingId(backup.id)
    try {
      await downloadBackupFile(backup)
    } catch (e) {
      toast({
        title: 'Ошибка скачивания',
        description: e instanceof ApiError ? e.message : 'Не удалось скачать копию',
        variant: 'destructive',
      })
    } finally {
      setDownloadingId(null)
    }
  }

  const handleRetryUpload = async (backup: BackupItem) => {
    setRetryingId(backup.id)
    try {
      await retryBackupUpload(backup.id)
      toast({
        title: 'Отправка запущена',
        description: 'Копия будет отправлена на FTP, состояние обновится автоматически',
      })
      onRefresh()
      // Статус обновляется на сервере асинхронно — перечитаем ещё раз с задержкой
      window.setTimeout(onRefresh, 3000)
    } catch (e) {
      toast({
        title: 'Ошибка',
        description: e instanceof ApiError ? e.message : 'Не удалось повторить отправку',
        variant: 'destructive',
      })
    } finally {
      setRetryingId(null)
    }
  }

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return
    setDeleting(true)
    try {
      await deleteBackup(deleteTarget.id)
      toast({ title: 'Копия удалена', description: 'Локальный файл копии удалён' })
      setDeleteTarget(null)
      onRefresh()
    } catch (e) {
      toast({
        title: 'Ошибка',
        description: e instanceof ApiError ? e.message : 'Не удалось удалить копию',
        variant: 'destructive',
      })
    } finally {
      setDeleting(false)
    }
  }

  if (backups.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 py-6 text-center">
        <Archive className="size-8 text-muted-foreground/40" />
        <p className="text-sm text-muted-foreground">Резервных копий пока нет</p>
        <p className="text-xs text-muted-foreground/60">
          Копии создаются по расписанию или кнопкой «Создать копию сейчас»
        </p>
      </div>
    )
  }

  return (
    <>
      <div className="space-y-2 max-h-80 overflow-y-auto custom-scrollbar-list">
        {backups.map((backup) => {
          const date = new Date(backup.createdAt)
          const formattedDate = date.toLocaleDateString('ru-RU', {
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
          })
          const formattedTime = date.toLocaleTimeString('ru-RU', {
            hour: '2-digit',
            minute: '2-digit',
          })
          return (
            <div
              key={backup.id}
              className="flex flex-wrap items-center gap-2.5 rounded-lg border border-border/50 p-3 transition-all hover:border-border hover:shadow-sm"
              title={backup.fileName}
            >
              <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted">
                <Archive className="size-4 text-muted-foreground" />
              </div>

              {/* Дата, файл, размер и вид */}
              <div className="flex flex-col min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="flex items-center gap-1 text-sm font-medium">
                    <Clock className="size-3 text-muted-foreground" />
                    {formattedDate}
                  </span>
                  <span className="text-xs text-muted-foreground tabular-nums">{formattedTime}</span>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {formatBackupSize(backup.sizeBytes)}
                  </span>
                  <Badge variant="outline" className="text-[10px]">
                    {BACKUP_KIND_LABELS[backup.kind]}
                  </Badge>
                  <Badge variant={backup.local ? 'secondary' : 'outline'} className="text-[10px]">
                    {backup.local ? 'Локально' : 'Нет локально'}
                  </Badge>
                  <Badge variant={ftpStatusBadgeVariant(backup.ftp.status)} className="text-[10px]">
                    {BACKUP_FTP_STATUS_LABELS[backup.ftp.status]}
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground truncate">{backup.fileName}</p>
                {backup.ftp.status === 'failed' && backup.ftp.error && (
                  <p className="text-xs text-destructive break-all">{backup.ftp.error}</p>
                )}
              </div>

              {/* Действия */}
              <div className="flex flex-wrap items-center gap-1">
                {backup.local && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="gap-1 h-7 px-2 text-xs text-muted-foreground hover:text-primary"
                    onClick={() => void handleDownload(backup)}
                    disabled={downloadingId === backup.id}
                    title="Скачать копию"
                  >
                    {downloadingId === backup.id ? (
                      <Loader2 className="size-3 animate-spin" />
                    ) : (
                      <Download className="size-3" />
                    )}
                    Скачать
                  </Button>
                )}
                {backup.ftp.status !== 'uploaded' && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="gap-1 h-7 px-2 text-xs text-muted-foreground hover:text-primary"
                    onClick={() => void handleRetryUpload(backup)}
                    disabled={retryingId === backup.id}
                    title="Повторить отправку на FTP"
                  >
                    {retryingId === backup.id ? (
                      <Loader2 className="size-3 animate-spin" />
                    ) : (
                      <CloudUpload className="size-3" />
                    )}
                    Отправить
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="sm"
                  className="gap-1 h-7 px-2 text-xs text-muted-foreground hover:text-primary"
                  onClick={() => onRestore(backup)}
                >
                  <RotateCcw className="size-3" />
                  Восстановить
                </Button>
                {backup.local && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="size-7 p-0 text-muted-foreground hover:text-destructive"
                    onClick={() => setDeleteTarget(backup)}
                    title="Удалить локальную копию"
                  >
                    <Trash2 className="size-3.5" />
                    <span className="sr-only">Удалить локально</span>
                  </Button>
                )}
              </div>
            </div>
          )
        })}
      </div>

      {/* Подтверждение удаления локальной копии */}
      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => { if (!open) setDeleteTarget(null) }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Удалить копию локально?</AlertDialogTitle>
            <AlertDialogDescription>
              Локальный файл «{deleteTarget?.fileName}» будет удалён с сервера. На FTP копии не
              удаляются — если копия уже отправлена, она останется там.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отмена</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteConfirm}
              disabled={deleting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleting && <Loader2 className="size-3.5 mr-1 animate-spin" />}
              Удалить
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
