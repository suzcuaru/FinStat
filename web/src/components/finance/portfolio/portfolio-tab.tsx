import React, { useCallback, useEffect, useState } from 'react'
import { Briefcase, AlertTriangle, RefreshCw, Wallet, Layers } from 'lucide-react'
import { apiPost } from '@/lib/finance/api'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useToast } from '@/hooks/use-toast'

interface PortfolioPosition {
  figi: string
  ticker?: string | null
  name?: string | null
  quantity?: string | null
}

interface PortfolioAccount {
  id: string
  kind: string
  title?: string | null
  positions: PortfolioPosition[]
}

interface PortfolioResponse {
  connected: boolean
  accounts: PortfolioAccount[]
  error?: string | null
}

/** Раздел «Портфель» (R5-7): счета и позиции Т-Инвестиций. */
export function PortfolioTab({ onOpenPlugins }: { onOpenPlugins?: () => void }) {
  const { toast } = useToast()
  const [data, setData] = useState<PortfolioResponse | null>(null)
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const result = await apiPost<PortfolioResponse>('getPortfolio')
      setData(result)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Не удалось загрузить портфель'
      toast({ title: 'Ошибка', description: message })
    } finally {
      setLoading(false)
    }
  }, [toast])

  useEffect(() => {
    void load()
  }, [load])

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-24 w-full" />
        <div className="grid gap-4 md:grid-cols-2">
          <Skeleton className="h-48 w-full" />
          <Skeleton className="h-48 w-full" />
        </div>
      </div>
    )
  }

  if (!data?.connected) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
          <div className="flex size-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            <Briefcase className="size-7" />
          </div>
          <h2 className="text-lg font-semibold">Подключите Т-Инвестиции</h2>
          <p className="max-w-md text-sm text-muted-foreground">
            Введите токен API в Настройках → Плагины. После подключения здесь появятся ваши счета
            и позиции.
          </p>
          {onOpenPlugins && (
            <Button onClick={onOpenPlugins} className="mt-2">
              Перейти к настройке
            </Button>
          )}
        </CardContent>
      </Card>
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Badge variant="default" className="text-[10px]">
            Подключён
          </Badge>
          <span className="text-sm text-muted-foreground">
            {data.accounts.length} счётов Т-Инвестиций
          </span>
        </div>
        <Button variant="outline" size="sm" onClick={() => void load()}>
          <RefreshCw className="size-4" />
          Обновить
        </Button>
      </div>

      {data.error && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-500">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <span>{data.error}</span>
        </div>
      )}

      {data.accounts.length === 0 && (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            Счета не получены. Проверьте токен и доступность API Т-Инвестиций.
          </CardContent>
        </Card>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {data.accounts.map((account) => (
          <Card key={account.id}>
            <CardHeader className="pb-2">
              <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <Wallet className="size-4.5 shrink-0 text-primary" />
                  <CardTitle className="truncate text-base">
                    {account.title || 'Счёт без названия'}
                  </CardTitle>
                </div>
                <Badge variant="outline" className="shrink-0 text-[10px]">
                  {account.kind || '—'}
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="space-y-2">
              {account.positions.length === 0 ? (
                <p className="text-sm text-muted-foreground">Позиций нет.</p>
              ) : (
                <div className="divide-y divide-border/50">
                  {account.positions.map((position) => (
                    <div
                      key={position.figi}
                      className="flex items-center justify-between gap-3 py-2 text-sm"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium">
                          {position.ticker || position.name || position.figi}
                        </p>
                        {position.ticker && position.name && (
                          <p className="truncate text-xs text-muted-foreground">{position.name}</p>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        {position.quantity && (
                          <span className="tabular-nums text-muted-foreground">
                            {position.quantity}
                          </span>
                        )}
                        <Layers className="size-3.5 text-muted-foreground" />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  )
}
