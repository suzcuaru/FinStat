import React, { useCallback, useEffect, useState } from 'react'
import { Check, KeyRound, Puzzle, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react'
import { apiPost } from '@/lib/finance/api'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { useToast } from '@/hooks/use-toast'
import { useAuthStore } from '@/lib/finance/auth-store'

interface PluginItem {
  id: string
  name: string
  description: string
  version: string
  minAppVersion: string
  builtIn: boolean
}

interface PluginsResponse {
  plugins: PluginItem[]
  updated?: string | null
  warning?: string | null
}

interface StatusResponse {
  pluginId: string
  connected: boolean
}

const TINKOFF_ID = 't-investments'

/** Подвкладка «Плагины»: каталог и подключение Т-Инвестиций по токену. */
export function PluginsSettings({ onOpenPortfolio }: { onOpenPortfolio?: () => void }) {
  const { toast } = useToast()
  const isAdmin = useAuthStore((s) => s.isAdmin)
  const [plugins, setPlugins] = useState<PluginItem[]>([])
  const [updated, setUpdated] = useState<string | null>(null)
  const [warning, setWarning] = useState<string | null>(null)
  const [connected, setConnected] = useState(false)
  const [token, setToken] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [catalog, status] = await Promise.all([
        apiPost<PluginsResponse>('listPlugins'),
        apiPost<StatusResponse>('getTinkoffStatus'),
      ])
      setPlugins(catalog.plugins ?? [])
      setUpdated(catalog.updated ?? null)
      setWarning(catalog.warning ?? null)
      setConnected(status.connected === true)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Не удалось загрузить плагины'
      toast({ title: 'Ошибка', description: message })
    } finally {
      setLoading(false)
    }
  }, [toast])

  useEffect(() => {
    void load()
  }, [load])

  const handleSave = async () => {
    if (!isAdmin) return
    if (!token.trim()) {
      toast({ title: 'Введите токен', description: 'Токен Т-Инвестиций не может быть пустым' })
      return
    }
    setSaving(true)
    try {
      await apiPost('setTinkoffToken', { token: token.trim() })
      setToken('')
      setConnected(true)
      toast({ title: 'Токен сохранён', description: 'Подключение к Т-Инвестициям активно' })
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Не удалось сохранить токен'
      toast({ title: 'Ошибка', description: message })
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async () => {
    if (!isAdmin) return
    setSaving(true)
    try {
      await apiPost('deleteTinkoffToken')
      setConnected(false)
      toast({ title: 'Токен удалён', description: 'Подключение отключено' })
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Не удалось удалить токен'
      toast({ title: 'Ошибка', description: message })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Puzzle className="size-4.5 text-primary" />
            <div>
              <CardTitle className="text-base">Доступные плагины</CardTitle>
              <CardDescription>
                Каталог обновляется с GitHub{updated ? ` · ${updated}` : ''}
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {loading && (
            <>
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-16 w-full" />
            </>
          )}
          {!loading && plugins.length === 0 && (
            <p className="text-sm text-muted-foreground">Плагины пока не доступны.</p>
          )}
          {!loading &&
            plugins.map((plugin) => (
              <div
                key={plugin.id}
                className="flex items-start justify-between gap-3 rounded-lg border border-border/50 p-3"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-medium">{plugin.name}</p>
                    <Badge variant="secondary" className="text-[10px]">
                      v{plugin.version}
                    </Badge>
                    {plugin.builtIn && (
                      <Badge variant="outline" className="text-[10px]">
                        Встроенный
                      </Badge>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">{plugin.description}</p>
                </div>
                {plugin.id === TINKOFF_ID && (
                  <Badge
                    variant={connected ? 'default' : 'outline'}
                    className="shrink-0 text-[10px]"
                  >
                    {connected ? 'Подключён' : 'Не подключён'}
                  </Badge>
                )}
              </div>
            ))}
          {warning && <p className="text-xs text-amber-500">{warning}</p>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <KeyRound className="size-4.5 text-primary" />
            <div>
              <CardTitle className="text-base">Т-Инвестиции</CardTitle>
              <CardDescription>
                Токен хранится в зашифрованном виде; данные читаются через API брокера
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between gap-3 rounded-lg border border-border/50 p-3">
            <div className="flex items-center gap-2 text-sm">
              {connected ? (
                <Check className="size-4 text-emerald-500" />
              ) : (
                <ShieldCheck className="size-4 text-muted-foreground" />
              )}
              <span className={connected ? 'text-emerald-500' : 'text-muted-foreground'}>
                {connected ? 'Подключение активно' : 'Токен не задан'}
              </span>
            </div>
            <Button variant="ghost" size="icon" onClick={() => void load()} title="Обновить">
              <RefreshCw className="size-4" />
            </Button>
          </div>

          {isAdmin ? (
            <div className="space-y-2">
              <Label htmlFor="tinkoff-token">Токен API</Label>
              <div className="flex gap-2">
                <Input
                  id="tinkoff-token"
                  type="password"
                  autoComplete="off"
                  placeholder="Введите токен Т-Инвестиций"
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleSave()
                  }}
                />
                <Button onClick={() => void handleSave()} disabled={saving || !token.trim()}>
                  Сохранить
                </Button>
                {connected && (
                  <Button variant="outline" onClick={() => void handleDelete()} disabled={saving}>
                    <Trash2 className="size-4" />
                  </Button>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                Изменять токен может только администратор.
              </p>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">
              Для подключения нужны права администратора.
            </p>
          )}

          {connected && onOpenPortfolio && (
            <Button variant="outline" onClick={onOpenPortfolio}>
              Открыть портфель
            </Button>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
