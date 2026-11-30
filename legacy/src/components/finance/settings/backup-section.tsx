'use client'

import { useState, useEffect, useCallback } from 'react'
import { motion } from 'framer-motion'
import { CalendarClock, FolderOpen, HardDrive, Loader2, RefreshCw, ShieldCheck } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { ApiError } from '@/lib/finance/api'
import { useToast } from '@/hooks/use-toast'
import {
  createBackupNow,
  fetchBackupSettings,
  fetchBackups,
  type BackupItem,
  type BackupListData,
  type BackupSettings,
} from '@/lib/finance/backup-utils'
import { BackupSettingsForm } from '@/components/finance/settings/backup-settings-form'
import { BackupList } from '@/components/finance/settings/backup-list'
import { RestoreBackupDialog } from '@/components/finance/settings/restore-backup-dialog'

/* ------------------------------------------------------------------ */
/*  Backup section — панель копий в «Настройки → Данные» (только        */
/*  администратору): создание, настройки, список, восстановление        */
/* ------------------------------------------------------------------ */

const cardVariants = {
  hidden: { opacity: 0, y: 20, scale: 0.97 },
  visible: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: { type: 'spring' as const, stiffness: 260, damping: 24 },
  },
}

function getErrorMessage(e: unknown, fallback: string): string {
  return e instanceof ApiError ? e.message : fallback
}

function formatNextRun(nextRunAt: string): string {
  const date = new Date(nextRunAt)
  return date.toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function BackupSection() {
  const { toast } = useToast()

  const [listData, setListData] = useState<BackupListData | null>(null)
  const [listLoading, setListLoading] = useState(true)
  const [listError, setListError] = useState('')
  const [settings, setSettings] = useState<BackupSettings | null>(null)
  const [creating, setCreating] = useState(false)
  const [restoreTarget, setRestoreTarget] = useState<BackupItem | null>(null)

  const loadList = useCallback(async () => {
    setListLoading(true)
    setListError('')
    try {
      const data = await fetchBackups()
      setListData(data)
    } catch (e) {
      setListError(getErrorMessage(e, 'Не удалось загрузить список копий'))
    } finally {
      setListLoading(false)
    }
  }, [])

  const loadSettings = useCallback(async () => {
    try {
      const data = await fetchBackupSettings()
      setSettings(data)
    } catch {
      // Настройки не критичны для списка; ошибки покажет форма при сохранении
    }
  }, [])

  useEffect(() => {
    void loadList()
    void loadSettings()
  }, [loadList, loadSettings])

  const handleCreateNow = useCallback(async () => {
    setCreating(true)
    try {
      await createBackupNow()
      toast({ title: 'Резервная копия создана' })
      await loadList()
    } catch (e) {
      toast({
        title: 'Ошибка',
        description: getErrorMessage(e, 'Не удалось создать резервную копию'),
        variant: 'destructive',
      })
    } finally {
      setCreating(false)
    }
  }, [toast, loadList])

  const handleSettingsSaved = useCallback((saved: BackupSettings) => {
    setSettings(saved)
    // nextRunAt мог измениться вместе с расписанием
    void loadList()
  }, [loadList])

  return (
    <div className="space-y-6">
      {/* ─── Панель резервных копий ─── */}
      <motion.div variants={cardVariants}>
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <HardDrive className="size-4.5 text-primary" />
              <div>
                <CardTitle className="text-base">Резервные копии</CardTitle>
                <CardDescription>
                  Копии на весь сервер. Управление доступно только администратору.
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <Button
              onClick={() => void handleCreateNow()}
              disabled={creating}
              className="gap-1.5 bg-primary hover:bg-primary/90 text-primary-foreground"
            >
              {creating ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <ShieldCheck className="size-3.5" />
              )}
              Создать копию сейчас
            </Button>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex items-start gap-2.5 rounded-lg border border-border/50 p-3">
                <CalendarClock className="size-4 shrink-0 text-muted-foreground" />
                <div className="min-w-0">
                  <p className="text-xs text-muted-foreground">Следующая копия по расписанию</p>
                  <p className="text-sm font-medium">
                    {listData?.nextRunAt ? formatNextRun(listData.nextRunAt) : 'Расписание выключено'}
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-2.5 rounded-lg border border-border/50 p-3">
                <FolderOpen className="size-4 shrink-0 text-muted-foreground" />
                <div className="min-w-0">
                  <p className="text-xs text-muted-foreground">Каталог копий</p>
                  <p className="text-sm font-medium font-mono break-all" title={listData?.dataDir}>
                    {listData?.dataDir ?? '—'}
                  </p>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      </motion.div>

      {/* ─── Настройки копий ─── */}
      {settings && (
        <motion.div variants={cardVariants}>
          <BackupSettingsForm settings={settings} onSaved={handleSettingsSaved} />
        </motion.div>
      )}

      {/* ─── Список копий ─── */}
      <motion.div variants={cardVariants}>
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <div>
                <CardTitle className="text-base">История копий</CardTitle>
                <CardDescription>
                  Скачивание, отправка на FTP, удаление и восстановление
                </CardDescription>
              </div>
              <Button
                variant="ghost"
                size="icon"
                className="ml-auto size-8 text-muted-foreground hover:text-primary"
                onClick={() => void loadList()}
                disabled={listLoading}
                title="Обновить список"
              >
                <RefreshCw className={`size-3.5 ${listLoading ? 'animate-spin' : ''}`} />
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            {listLoading && !listData ? (
              <div className="flex flex-col items-center gap-2 py-6">
                <Loader2 className="size-6 animate-spin text-muted-foreground/40" />
                <p className="text-sm text-muted-foreground">Загрузка списка…</p>
              </div>
            ) : listError && !listData ? (
              <div className="flex flex-col items-center gap-2 py-4">
                <p className="text-sm text-destructive text-center">{listError}</p>
                <Button variant="outline" size="sm" className="gap-1.5" onClick={() => void loadList()}>
                  <RefreshCw className="size-3.5" />
                  Повторить
                </Button>
              </div>
            ) : (
              <BackupList
                backups={listData?.backups ?? []}
                onRefresh={() => void loadList()}
                onRestore={setRestoreTarget}
              />
            )}
          </CardContent>
        </Card>
      </motion.div>

      {/* ─── Диалог восстановления (общий, с паролем администратора) ─── */}
      <RestoreBackupDialog
        open={restoreTarget !== null}
        backupId={restoreTarget?.id ?? null}
        onOpenChange={(open) => { if (!open) setRestoreTarget(null) }}
        onRestored={() => void loadList()}
      />
    </div>
  )
}
