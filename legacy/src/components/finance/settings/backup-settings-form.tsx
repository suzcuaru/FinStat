'use client'

import { useState, useEffect } from 'react'
import { AlertTriangle, Loader2, ShieldAlert } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { ApiError } from '@/lib/finance/api'
import { useToast } from '@/hooks/use-toast'
import {
  saveBackupSettings,
  testFtpConnection,
  type BackupSettings,
  type BackupSettingsPatch,
  type FtpSecureMode,
} from '@/lib/finance/backup-utils'

/* ------------------------------------------------------------------ */
/*  Backup settings form — расписание, локальное хранение, FTP          */
/* ------------------------------------------------------------------ */

const FTP_SECURE_OPTIONS: Array<{ value: FtpSecureMode; label: string }> = [
  { value: 'none', label: 'Без шифрования (FTP)' },
  { value: 'explicit', label: 'Явный TLS (FTPS)' },
  { value: 'implicit', label: 'Неявный TLS (FTPS)' },
]

interface BackupSettingsFormProps {
  settings: BackupSettings
  /** Вызывается после сохранения с нормализованными настройками от сервера */
  onSaved: (settings: BackupSettings) => void
}

export function BackupSettingsForm({ settings, onSaved }: BackupSettingsFormProps) {
  const { toast } = useToast()

  const [scheduleEnabled, setScheduleEnabled] = useState(settings.scheduleEnabled)
  const [scheduleTime, setScheduleTime] = useState(settings.scheduleTime)
  const [timeZone, setTimeZone] = useState(settings.timeZone)
  const [localEnabled, setLocalEnabled] = useState(settings.localEnabled)
  const [localKeepDaysInput, setLocalKeepDaysInput] = useState(String(settings.localKeepDays))
  const [ftpEnabled, setFtpEnabled] = useState(settings.ftpEnabled)
  const [ftpHost, setFtpHost] = useState(settings.ftp.host)
  const [ftpPortInput, setFtpPortInput] = useState(String(settings.ftp.port))
  const [ftpUser, setFtpUser] = useState(settings.ftp.user)
  const [ftpPassword, setFtpPassword] = useState('')
  const [clearPassword, setClearPassword] = useState(false)
  const [ftpSecure, setFtpSecure] = useState<FtpSecureMode>(settings.ftp.secure)
  const [ftpRemotePath, setFtpRemotePath] = useState(settings.ftp.remotePath)

  const [formError, setFormError] = useState('')
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)

  // Синхронизация при внешнем обновлении настроек (первая загрузка, ответ сервера)
  useEffect(() => {
    setScheduleEnabled(settings.scheduleEnabled)
    setScheduleTime(settings.scheduleTime)
    setTimeZone(settings.timeZone)
    setLocalEnabled(settings.localEnabled)
    setLocalKeepDaysInput(String(settings.localKeepDays))
    setFtpEnabled(settings.ftpEnabled)
    setFtpHost(settings.ftp.host)
    setFtpPortInput(String(settings.ftp.port))
    setFtpUser(settings.ftp.user)
    setFtpSecure(settings.ftp.secure)
    setFtpRemotePath(settings.ftp.remotePath)
    setFtpPassword('')
    setClearPassword(false)
  }, [settings])

  const handlePasswordChange = (value: string) => {
    setFtpPassword(value)
    // Начали вводить новый пароль — явная очистка больше не нужна
    if (value) setClearPassword(false)
  }

  const handleSave = async () => {
    setFormError('')

    if (scheduleEnabled && !/^\d{2}:\d{2}$/.test(scheduleTime)) {
      setFormError('Укажите время в формате ЧЧ:ММ')
      return
    }
    if (scheduleEnabled && !timeZone.trim()) {
      setFormError('Укажите часовой пояс, например Europe/Moscow')
      return
    }
    const localKeepDays = Number(localKeepDaysInput)
    if (!Number.isInteger(localKeepDays) || localKeepDays < 0) {
      setFormError('Срок хранения — целое число дней, 0 или больше')
      return
    }
    const ftpPort = Number(ftpPortInput)
    if (!Number.isInteger(ftpPort) || ftpPort < 1 || ftpPort > 65535) {
      setFormError('Порт FTP — целое число от 1 до 65535')
      return
    }

    const patch: BackupSettingsPatch = {
      scheduleEnabled,
      scheduleTime,
      timeZone: timeZone.trim(),
      localEnabled,
      localKeepDays,
      ftpEnabled,
      ftp: {
        host: ftpHost.trim(),
        port: ftpPort,
        user: ftpUser.trim(),
        secure: ftpSecure,
        remotePath: ftpRemotePath.trim(),
        // Пустая строка — удалить сохранённый пароль; отсутствие поля — не менять
        ...(clearPassword ? { password: '' } : ftpPassword ? { password: ftpPassword } : {}),
      },
    }

    setSaving(true)
    try {
      const saved = await saveBackupSettings(patch)
      onSaved(saved)
      setFtpPassword('')
      setClearPassword(false)
      toast({ title: 'Настройки сохранены' })
    } catch (e) {
      setFormError(e instanceof ApiError ? e.message : 'Не удалось сохранить настройки')
    } finally {
      setSaving(false)
    }
  }

  const handleTestConnection = async () => {
    setTesting(true)
    try {
      await testFtpConnection()
      toast({ title: 'Соединение установлено', description: 'FTP-сервер отвечает' })
    } catch (e) {
      toast({
        title: 'Ошибка соединения',
        description: e instanceof ApiError ? e.message : 'Не удалось подключиться к FTP-серверу',
        variant: 'destructive',
      })
    } finally {
      setTesting(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Настройки копий</CardTitle>
        <CardDescription>Расписание, локальное хранение и отправка на FTP</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {/* ─── Расписание ─── */}
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-3 rounded-lg border border-border/50 p-3">
            <div className="space-y-0.5">
              <p className="text-sm font-medium">Расписание</p>
              <p className="text-xs text-muted-foreground">Ежедневная копия в указанное время</p>
            </div>
            <Switch checked={scheduleEnabled} onCheckedChange={setScheduleEnabled} />
          </div>
          {scheduleEnabled && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="backup-schedule-time">Время копии</Label>
                <Input
                  id="backup-schedule-time"
                  type="time"
                  value={scheduleTime}
                  onChange={(e) => setScheduleTime(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="backup-timezone">Часовой пояс (IANA)</Label>
                <Input
                  id="backup-timezone"
                  value={timeZone}
                  onChange={(e) => setTimeZone(e.target.value)}
                  placeholder="Europe/Moscow"
                />
                <p className="text-xs text-muted-foreground">Например: Europe/Moscow или Asia/Yekaterinburg</p>
              </div>
            </div>
          )}
        </div>

        {/* ─── Локальное хранение ─── */}
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-3 rounded-lg border border-border/50 p-3">
            <div className="space-y-0.5">
              <p className="text-sm font-medium">Локальное хранение</p>
              <p className="text-xs text-muted-foreground">Копии хранятся в каталоге данных на сервере</p>
            </div>
            <Switch checked={localEnabled} onCheckedChange={setLocalEnabled} />
          </div>
          {localEnabled && (
            <div className="space-y-1.5 max-w-xs">
              <Label htmlFor="backup-keep-days">Хранить копий, дней</Label>
              <Input
                id="backup-keep-days"
                type="number"
                min={0}
                step={1}
                value={localKeepDaysInput}
                onChange={(e) => setLocalKeepDaysInput(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">0 — не удалять старые копии</p>
            </div>
          )}
        </div>

        {/* ─── FTP ─── */}
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-3 rounded-lg border border-border/50 p-3">
            <div className="space-y-0.5">
              <p className="text-sm font-medium">Отправка на FTP</p>
              <p className="text-xs text-muted-foreground">После создания копия отправляется на FTP-сервер</p>
            </div>
            <Switch checked={ftpEnabled} onCheckedChange={setFtpEnabled} />
          </div>

          {ftpEnabled && (
            <div className="space-y-4 rounded-lg border border-border/50 p-3">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="backup-ftp-host">Хост</Label>
                  <Input
                    id="backup-ftp-host"
                    value={ftpHost}
                    onChange={(e) => setFtpHost(e.target.value)}
                    placeholder="ftp.example.com"
                    autoComplete="off"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="backup-ftp-port">Порт</Label>
                  <Input
                    id="backup-ftp-port"
                    type="number"
                    min={1}
                    max={65535}
                    step={1}
                    value={ftpPortInput}
                    onChange={(e) => setFtpPortInput(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="backup-ftp-user">Пользователь</Label>
                  <Input
                    id="backup-ftp-user"
                    value={ftpUser}
                    onChange={(e) => setFtpUser(e.target.value)}
                    autoComplete="off"
                  />
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <div className="flex items-center gap-2">
                    <Label htmlFor="backup-ftp-password">Новый пароль</Label>
                    <Badge variant={settings.ftp.passwordSet ? 'secondary' : 'outline'} className="text-[10px]">
                      {settings.ftp.passwordSet ? 'Пароль задан' : 'Пароль не задан'}
                    </Badge>
                  </div>
                  <Input
                    id="backup-ftp-password"
                    type="password"
                    value={ftpPassword}
                    onChange={(e) => handlePasswordChange(e.target.value)}
                    placeholder={settings.ftp.passwordSet ? 'Оставьте пустым, чтобы не менять' : 'Введите пароль'}
                    autoComplete="new-password"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="backup-ftp-secure">Шифрование</Label>
                  <Select value={ftpSecure} onValueChange={(v) => setFtpSecure(v as FtpSecureMode)}>
                    <SelectTrigger id="backup-ftp-secure" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {FTP_SECURE_OPTIONS.map((option) => (
                        <SelectItem key={option.value} value={option.value}>
                          {option.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5 sm:col-span-2 lg:col-span-3">
                  <Label htmlFor="backup-ftp-remote-path">Путь на сервере</Label>
                  <Input
                    id="backup-ftp-remote-path"
                    value={ftpRemotePath}
                    onChange={(e) => setFtpRemotePath(e.target.value)}
                    placeholder="/finflow-backups"
                  />
                </div>
              </div>

              {settings.ftp.passwordSet && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 px-2 text-xs text-muted-foreground hover:text-destructive"
                  onClick={() => {
                    setClearPassword((prev) => !prev)
                    setFtpPassword('')
                  }}
                >
                  {clearPassword ? 'Вернуть пароль' : 'Удалить сохранённый пароль'}
                </Button>
              )}
              {clearPassword && (
                <p className="text-xs text-destructive">
                  Сохранённый пароль будет удалён при сохранении настроек
                </p>
              )}

              {ftpSecure === 'none' && (
                <div className="flex gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3">
                  <ShieldAlert className="size-4 shrink-0 text-destructive" />
                  <p className="text-xs text-foreground">
                    Обычный FTP передаёт данные и пароль в открытом виде. Если сервер поддерживает
                    FTPS, выберите явный или неявный TLS.
                  </p>
                </div>
              )}
              <div className="flex gap-2 rounded-lg border border-border/50 bg-muted p-3">
                <AlertTriangle className="size-4 shrink-0 text-muted-foreground" />
                <p className="text-xs text-muted-foreground">
                  Копии на FTP не удаляются: очистка по сроку действует только на локальном
                  хранилище. Следите за местом на FTP-сервере.
                </p>
              </div>
            </div>
          )}
        </div>

        {formError && (
          <p className="text-sm font-medium text-destructive">{formError}</p>
        )}

        {/* ─── Действия ─── */}
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={() => void handleSave()} disabled={saving}>
            {saving && <Loader2 className="size-3.5 mr-1 animate-spin" />}
            Сохранить настройки
          </Button>
          <Button
            variant="outline"
            onClick={() => void handleTestConnection()}
            disabled={testing || !settings.ftpEnabled}
            title={settings.ftpEnabled ? 'Проверяет сохранённые параметры FTP' : 'Сначала включите отправку на FTP'}
          >
            {testing && <Loader2 className="size-3.5 mr-1 animate-spin" />}
            Проверить соединение
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          «Проверить соединение» использует сохранённые параметры — перед проверкой сохраните настройки.
        </p>
      </CardContent>
    </Card>
  )
}
