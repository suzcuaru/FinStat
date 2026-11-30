'use client'

import { useState, useEffect, useCallback } from 'react'
import { AlertTriangle, CheckCircle2, Loader2, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { ApiError } from '@/lib/finance/api'
import { useAuthStore } from '@/lib/finance/auth-store'
import { useFinanceStore } from '@/lib/finance/store'
import { loadAllSettings } from '@/lib/finance/settings-utils'
import {
  fetchBackups,
  restoreBackup,
  formatBackupSize,
  BACKUP_KIND_LABELS,
  type BackupItem,
  type RestoreBackupResult,
} from '@/lib/finance/backup-utils'

/* ------------------------------------------------------------------ */
/*  Restore backup dialog                                               */
/*  Общий диалог восстановления: из списка копий в настройках и с       */
/*  экрана блокировки запуска (page.tsx). Действие сервера — только    */
/*  администратору, поэтому без сессии сначала выполняется вход.       */
/* ------------------------------------------------------------------ */

type Step = 'login' | 'pick' | 'success'

interface RestoreBackupDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Копия, выбранная заранее (например, из списка); иначе по умолчанию — последняя */
  backupId?: string | null
  /** Вызывается после успешного восстановления и перезагрузки данных */
  onRestored?: () => void
}

export function RestoreBackupDialog({ open, onOpenChange, backupId, onRestored }: RestoreBackupDialogProps) {
  const [step, setStep] = useState<Step>('pick')

  // Вход (когда сессии нет)
  const [loginName, setLoginName] = useState('')
  const [loginPassword, setLoginPassword] = useState('')
  const [loginError, setLoginError] = useState('')
  const [loggingIn, setLoggingIn] = useState(false)

  // Выбор копии и подтверждение
  const [backups, setBackups] = useState<BackupItem[]>([])
  const [listLoading, setListLoading] = useState(false)
  const [listError, setListError] = useState('')
  const [selectedId, setSelectedId] = useState('')
  const [password, setPassword] = useState('')
  const [restoreError, setRestoreError] = useState('')
  const [restoring, setRestoring] = useState(false)

  const [result, setResult] = useState<RestoreBackupResult | null>(null)

  const loadBackups = useCallback(async () => {
    setListLoading(true)
    setListError('')
    try {
      const data = await fetchBackups()
      const sorted = [...data.backups].sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      )
      setBackups(sorted)
      setSelectedId((prev) => {
        if (prev && sorted.some((b) => b.id === prev)) return prev
        if (backupId && sorted.some((b) => b.id === backupId)) return backupId
        return sorted[0]?.id ?? ''
      })
    } catch (e) {
      setListError(e instanceof ApiError ? e.message : 'Не удалось загрузить список копий')
    } finally {
      setListLoading(false)
    }
  }, [backupId])

  // При открытии — сброс состояния; без сессии начинаем со входа
  useEffect(() => {
    if (!open) return
    setStep(useAuthStore.getState().isAuthenticated ? 'pick' : 'login')
    setLoginName('')
    setLoginPassword('')
    setLoginError('')
    setBackups([])
    setListError('')
    setSelectedId('')
    setPassword('')
    setRestoreError('')
    setRestoring(false)
    setResult(null)
  }, [open])

  // Шаг выбора: загружаем список копий
  useEffect(() => {
    if (open && step === 'pick') {
      void loadBackups()
    }
  }, [open, step, loadBackups])

  const handleLogin = async () => {
    if (!loginName.trim() || !loginPassword) return
    setLoggingIn(true)
    setLoginError('')
    try {
      const loginResult = await useAuthStore.getState().login(loginName.trim(), loginPassword)
      if (!loginResult.ok) {
        setLoginError(loginResult.error || 'Неверное имя или пароль')
        return
      }
      if (!useAuthStore.getState().isAdmin) {
        // Действия с копиями доступны только администратору — выходим обратно
        await useAuthStore.getState().logout()
        setLoginError('Восстановление доступно только администратору')
        return
      }
      setStep('pick')
    } catch {
      setLoginError('Не удалось подключиться к серверу')
    } finally {
      setLoggingIn(false)
    }
  }

  const handleRestore = async () => {
    if (!selectedId || !password) return
    setRestoring(true)
    setRestoreError('')
    try {
      const data = await restoreBackup(selectedId, password)
      setResult(data)
      setStep('success')
      // Перезагрузка данных и настроек после восстановления (повторный вход не нужен)
      await useFinanceStore.getState().initializeFromDB()
      await loadAllSettings()
      onRestored?.()
    } catch (e) {
      // Показываем текст из ответа сервера: 401 — неверный пароль,
      // 400 — копия другой версии, 500 — причина сбоя на русском
      setRestoreError(e instanceof ApiError ? e.message : 'Не удалось восстановить из резервной копии')
    } finally {
      setRestoring(false)
    }
  }

  const selected = backups.find((b) => b.id === selectedId) ?? null

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        {step === 'login' && (
          <div>
            <DialogHeader>
              <DialogTitle>Вход администратора</DialogTitle>
              <DialogDescription>
                Действия с резервными копиями доступны только администратору. Войдите, чтобы продолжить.
              </DialogDescription>
            </DialogHeader>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                void handleLogin()
              }}
            >
              <div className="space-y-4 py-4">
                <div className="space-y-2">
                  <Label htmlFor="restore-login-name">Имя</Label>
                  <Input
                    id="restore-login-name"
                    type="text"
                    value={loginName}
                    onChange={(e) => { setLoginName(e.target.value); setLoginError('') }}
                    autoComplete="username"
                    autoFocus
                    required
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="restore-login-password">Пароль</Label>
                  <Input
                    id="restore-login-password"
                    type="password"
                    value={loginPassword}
                    onChange={(e) => { setLoginPassword(e.target.value); setLoginError('') }}
                    autoComplete="current-password"
                    required
                  />
                </div>
                {loginError && (
                  <p className="text-sm font-medium text-destructive text-center">{loginError}</p>
                )}
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                  Отмена
                </Button>
                <Button type="submit" disabled={loggingIn || !loginName.trim() || !loginPassword}>
                  {loggingIn && <Loader2 className="size-3.5 mr-1 animate-spin" />}
                  Войти
                </Button>
              </DialogFooter>
            </form>
          </div>
        )}

        {step === 'pick' && (
          <div>
            <DialogHeader>
              <DialogTitle>Восстановить из резервной копии</DialogTitle>
              <DialogDescription>
                Восстановление затрагивает всех пользователей. Текущее состояние будет сохранено
                автоматически — перед восстановлением сервер создаст отдельную копию.
              </DialogDescription>
            </DialogHeader>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                void handleRestore()
              }}
            >
              <div className="space-y-4 py-4">
                {listLoading ? (
                  <div className="flex flex-col items-center gap-2 py-6">
                    <Loader2 className="size-5 animate-spin text-muted-foreground" />
                    <p className="text-sm text-muted-foreground">Загрузка списка копий…</p>
                  </div>
                ) : listError ? (
                  <div className="flex flex-col items-center gap-2 py-4">
                    <p className="text-sm text-destructive text-center">{listError}</p>
                    <Button type="button" variant="outline" size="sm" className="gap-1.5" onClick={() => void loadBackups()}>
                      <RefreshCw className="size-3.5" />
                      Повторить
                    </Button>
                  </div>
                ) : backups.length === 0 ? (
                  <div className="flex flex-col items-center gap-2 py-4 text-center">
                    <AlertTriangle className="size-7 text-muted-foreground/40" />
                    <p className="text-sm text-muted-foreground">Резервных копий нет</p>
                    <p className="text-xs text-muted-foreground/60">
                      Восстановить данные не из чего — создайте копию в настройках
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="space-y-2">
                      <Label htmlFor="restore-backup-select">Копия</Label>
                      <Select value={selectedId} onValueChange={setSelectedId}>
                        <SelectTrigger id="restore-backup-select" className="w-full">
                          <SelectValue placeholder="Выберите копию" />
                        </SelectTrigger>
                        <SelectContent>
                          {backups.map((backup) => {
                            const date = new Date(backup.createdAt)
                            const formatted = date.toLocaleString('ru-RU', {
                              day: '2-digit',
                              month: '2-digit',
                              year: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })
                            return (
                              <SelectItem key={backup.id} value={backup.id}>
                                {formatted} · {formatBackupSize(backup.sizeBytes)} · {BACKUP_KIND_LABELS[backup.kind]}
                              </SelectItem>
                            )
                          })}
                        </SelectContent>
                      </Select>
                      {selected && (
                        <p className="text-xs text-muted-foreground break-all" title={selected.fileName}>
                          Файл: {selected.fileName}
                        </p>
                      )}
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="restore-admin-password">Пароль администратора</Label>
                      <Input
                        id="restore-admin-password"
                        type="password"
                        value={password}
                        onChange={(e) => { setPassword(e.target.value); setRestoreError('') }}
                        autoComplete="current-password"
                        required
                      />
                    </div>
                    {restoreError && (
                      <p className="text-sm font-medium text-destructive text-center">{restoreError}</p>
                    )}
                  </>
                )}
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={restoring}>
                  Отмена
                </Button>
                <Button
                  type="submit"
                  disabled={restoring || listLoading || !!listError || backups.length === 0 || !password}
                  className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                >
                  {restoring ? (
                    <>
                      <Loader2 className="size-3.5 mr-1 animate-spin" />
                      Восстановление…
                    </>
                  ) : (
                    'Восстановить'
                  )}
                </Button>
              </DialogFooter>
            </form>
          </div>
        )}

        {step === 'success' && result && (
          <div>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <CheckCircle2 className="size-4.5 text-primary" />
                Данные восстановлены
              </DialogTitle>
              <DialogDescription>
                Резервная копия успешно применена. Все пользователи работают с восстановленными данными.
              </DialogDescription>
            </DialogHeader>
            <div className="grid grid-cols-3 gap-3 py-4">
              <div className="flex flex-col items-center gap-1 rounded-lg border border-border/50 p-3">
                <span className="text-xl font-bold text-primary">{result.restored.users}</span>
                <span className="text-xs text-muted-foreground">Пользователи</span>
              </div>
              <div className="flex flex-col items-center gap-1 rounded-lg border border-border/50 p-3">
                <span className="text-xl font-bold text-primary">{result.restored.accounts}</span>
                <span className="text-xs text-muted-foreground">Счета</span>
              </div>
              <div className="flex flex-col items-center gap-1 rounded-lg border border-border/50 p-3">
                <span className="text-xl font-bold text-primary">{result.restored.transactions}</span>
                <span className="text-xs text-muted-foreground">Транзакции</span>
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              Состояние на момент восстановления сохранено в отдельной копии.
            </p>
            <DialogFooter className="mt-4">
              <Button onClick={() => onOpenChange(false)}>Готово</Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
