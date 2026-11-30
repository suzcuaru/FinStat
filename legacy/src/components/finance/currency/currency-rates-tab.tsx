'use client'

import React, { useState, useEffect, useCallback, useMemo } from 'react'
import { useTheme } from 'next-themes'
import { motion, AnimatePresence } from 'framer-motion'
import {
  CircleDollarSign,
  WifiOff,
  RefreshCw,
  TrendingUp,
  TrendingDown,
  Minus,
  ArrowUpRight,
  ArrowDownRight,
  Clock,
  CalendarDays,
  Landmark,
  Percent,
  Target,
  BarChart3,
  Banknote,
  Shield,
  Globe,
  ChevronRight,
} from 'lucide-react'
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RechartsTooltip,
  ResponsiveContainer,
  ReferenceLine,
} from 'recharts'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip'

/* ------------------------------------------------------------------ */
/*  Types                                                               */
/* ------------------------------------------------------------------ */

interface CurrencyRate {
  code: string
  name: string
  symbol: string
  rate: number
  previousRate: number | null
  direction: 'up' | 'down' | 'stable'
  updatedAt: string
}

interface KeyRateInfo {
  rate: number
  date: string
  previousRate: number | null
  previousDate: string | null
  direction: 'up' | 'down' | 'stable'
}

interface InflationInfo {
  rate: number
  date: string
  target: number
}

interface RuoniaInfo {
  rate: number
  date: string
  previousRate: number | null
  previousDate: string | null
  direction: 'up' | 'down' | 'stable'
}

interface NextMeetingInfo {
  date: string
  formattedDate: string
}

interface CbrIndicators {
  keyRate: KeyRateInfo | null
  inflation: InflationInfo | null
  ruonia: RuoniaInfo | null
  nextMeeting: NextMeetingInfo | null
  refinancingRate: number | null
  internationalReserves: number | null
  reservesDate: string | null
}

interface HistoryPoint {
  date: string
  label: string
  value: number
}

interface ApiResponse {
  baseCurrency: string
  rates: CurrencyRate[]
  source: 'cbr' | 'fallback'
  indicators?: CbrIndicators | null
  currencyHistory?: HistoryPoint[]
  historyCurrency?: string
  keyRateHistory?: HistoryPoint[]
  ruoniaHistory?: HistoryPoint[]
}

/* ------------------------------------------------------------------ */
/*  Constants                                                           */
/* ------------------------------------------------------------------ */

const CURRENCY_COLORS: Record<string, { gradient: string; accent: string; text: string; bg: string }> = {
  USD: {
    gradient: 'from-emerald-500/10 to-emerald-500/5',
    accent: '#22c55e',
    text: 'text-emerald-600 dark:text-emerald-400',
    bg: 'bg-emerald-500/10',
  },
  EUR: {
    gradient: 'from-blue-500/10 to-blue-500/5',
    accent: '#3b82f6',
    text: 'text-blue-600 dark:text-blue-400',
    bg: 'bg-blue-500/10',
  },
  CNY: {
    gradient: 'from-red-500/10 to-red-500/5',
    accent: '#ef4444',
    text: 'text-red-600 dark:text-red-400',
    bg: 'bg-red-500/10',
  },
}

const RU_MONTHS_SHORT = ['Янв', 'Фев', 'Мар', 'Апр', 'Май', 'Июн', 'Июл', 'Авг', 'Сен', 'Окт', 'Ноя', 'Дек']
const RU_MONTHS_FULL = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря']

/* ------------------------------------------------------------------ */
/*  Animation variants                                                  */
/* ------------------------------------------------------------------ */

const containerVariants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: { staggerChildren: 0.06 },
  },
}

const cardVariants = {
  hidden: { opacity: 0, y: 20, scale: 0.97 },
  visible: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: { type: 'spring' as const, stiffness: 260, damping: 24 },
  },
}

/* ------------------------------------------------------------------ */
/*  Helpers                                                             */
/* ------------------------------------------------------------------ */

function formatRate(value: number): string {
  return value.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
}

function formatRateChange(current: number, previous: number | null): string {
  if (previous === null) return '—'
  const diff = current - previous
  const sign = diff > 0 ? '+' : ''
  return `${sign}${diff.toFixed(2)}`
}

function formatUpdatedTime(isoString: string): string {
  try {
    const d = new Date(isoString)
    return d.toLocaleString('ru-RU', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return '—'
  }
}

function formatDateRuShort(dateStr: string): string {
  try {
    const d = new Date(dateStr)
    return `${d.getDate()} ${RU_MONTHS_SHORT[d.getMonth()]} ${d.getFullYear()}`
  } catch {
    return dateStr
  }
}

function formatDateRuFull(dateStr: string): string {
  try {
    const d = new Date(dateStr)
    return `${d.getDate()} ${RU_MONTHS_FULL[d.getMonth()]} ${d.getFullYear()}`
  } catch {
    return dateStr
  }
}

function parseDdMmYyyy(dateStr: string): string {
  // Convert DD.MM.YYYY to ISO
  const match = dateStr.match(/^(\d{2})\.(\d{2})\.(\d{4})$/)
  if (match) {
    return `${match[3]}-${match[2]}-${match[1]}`
  }
  return dateStr
}

/* ------------------------------------------------------------------ */
/*  Sub-components                                                      */
/* ------------------------------------------------------------------ */

/** Rate card for a single currency */
function RateCard({ rateInfo, index }: { rateInfo: CurrencyRate; index: number }) {
  const colors = CURRENCY_COLORS[rateInfo.code] || CURRENCY_COLORS.USD
  const changeStr = formatRateChange(rateInfo.rate, rateInfo.previousRate)
  const isUp = rateInfo.direction === 'up'
  const isDown = rateInfo.direction === 'down'

  return (
    <motion.div variants={cardVariants} custom={index}>
      <Card className="overflow-hidden relative border-0 shadow-sm hover:shadow-md transition-shadow duration-300">
        <div className={`absolute inset-0 bg-gradient-to-br ${colors.gradient} opacity-80`} />
        <CardContent className="relative p-5">
          <div className="flex items-start justify-between mb-3">
            <div className="flex items-center gap-2">
              <div className={`flex size-10 items-center justify-center rounded-xl ${colors.bg}`}>
                <CircleDollarSign className={`size-5 ${colors.text}`} />
              </div>
              <div>
                <p className="text-sm font-bold text-foreground">{rateInfo.code}/RUB</p>
                <p className="text-xs text-muted-foreground">{rateInfo.name}</p>
              </div>
            </div>
            <Badge
              variant="secondary"
              className={`text-[10px] font-semibold gap-1 ${
                isUp ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                  : isDown ? 'bg-red-500/10 text-red-600 dark:text-red-400'
                  : ''
              }`}
            >
              {isUp && <ArrowUpRight className="size-3" />}
              {isDown && <ArrowDownRight className="size-3" />}
              {!isUp && !isDown && <Minus className="size-3" />}
              {changeStr}
            </Badge>
          </div>

          <div className="flex items-baseline gap-1.5">
            <span className="text-2xl font-bold tracking-tight text-foreground">
              {formatRate(rateInfo.rate)}
            </span>
            <span className="text-sm text-muted-foreground">₽</span>
          </div>

          <div className="mt-3 flex items-center gap-1.5 text-[10px] text-muted-foreground">
            <Clock className="size-3" />
            <span>{formatUpdatedTime(rateInfo.updatedAt)}</span>
          </div>
        </CardContent>
      </Card>
    </motion.div>
  )
}

/** CBR Indicator card */
function IndicatorCard({
  icon: Icon,
  iconBg,
  iconColor,
  label,
  value,
  subValue,
  subLabel,
  changeDirection,
  changeValue,
  dateLabel,
  index,
}: {
  icon: React.ComponentType<{ className?: string }>
  iconBg: string
  iconColor: string
  label: string
  value: string
  subValue?: string
  subLabel?: string
  changeDirection?: 'up' | 'down' | 'stable'
  changeValue?: string
  dateLabel?: string
  index: number
}) {
  return (
    <motion.div variants={cardVariants} custom={index}>
      <Card className="overflow-hidden relative border-0 shadow-sm hover:shadow-md transition-shadow duration-300 h-full">
        <CardContent className="relative p-4">
          <div className="flex items-start gap-3">
            <div className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${iconBg}`}>
              <Icon className={`size-5 ${iconColor}`} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs text-muted-foreground font-medium">{label}</p>
                {changeDirection && changeValue && (
                  <Badge
                    variant="secondary"
                    className={`text-[10px] font-semibold gap-0.5 shrink-0 ${
                      changeDirection === 'up' ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                        : changeDirection === 'down' ? 'bg-red-500/10 text-red-600 dark:text-red-400'
                        : ''
                    }`}
                  >
                    {changeDirection === 'up' && <ArrowUpRight className="size-2.5" />}
                    {changeDirection === 'down' && <ArrowDownRight className="size-2.5" />}
                    {changeDirection === 'stable' && <Minus className="size-2.5" />}
                    {changeValue}
                  </Badge>
                )}
              </div>
              <p className="text-xl font-bold tracking-tight text-foreground mt-0.5">{value}</p>
              {subValue && (
                <p className="text-xs text-muted-foreground mt-0.5">
                  {subLabel && <span className="font-medium">{subLabel}: </span>}
                  {subValue}
                </p>
              )}
              {dateLabel && (
                <div className="flex items-center gap-1 mt-1.5 text-[10px] text-muted-foreground">
                  <CalendarDays className="size-3" />
                  <span>{dateLabel}</span>
                </div>
              )}
            </div>
          </div>
        </CardContent>
      </Card>
    </motion.div>
  )
}

/** Chart tooltip */
function RateChartTooltip({
  active,
  payload,
}: {
  active?: boolean
  payload?: Array<{ value: number; dataKey: string; color: string; payload?: { label?: string; tooltipLabel?: string } }>
  label?: string
  unit?: string
}) {
  if (!active || !payload?.length) return null
  const data = payload[0]?.payload
  return (
    <div className="rounded-lg border border-border/50 bg-card px-3 py-2 shadow-xl text-xs">
      <p className="mb-1 font-semibold text-foreground">{data?.label || data?.tooltipLabel}</p>
      <div className="flex items-center gap-2">
        <span
          className="inline-block size-2 rounded-full"
          style={{ backgroundColor: payload[0].color }}
        />
        <span className="text-muted-foreground">Курс:</span>
        <span className="font-medium text-foreground">{formatRate(payload[0].value)} ₽</span>
      </div>
    </div>
  )
}

function RateChartTooltipPercent({
  active,
  payload,
  label,
}: {
  active?: boolean
  payload?: Array<{ value: number; dataKey: string; color: string; payload?: { label?: string } }>
  label?: string
}) {
  if (!active || !payload?.length) return null
  const data = payload[0]?.payload
  return (
    <div className="rounded-lg border border-border/50 bg-card px-3 py-2 shadow-xl text-xs">
      <p className="mb-1 font-semibold text-foreground">{data?.label || label}</p>
      <div className="flex items-center gap-2">
        <span
          className="inline-block size-2 rounded-full"
          style={{ backgroundColor: payload[0].color }}
        />
        <span className="text-muted-foreground">Ставка:</span>
        <span className="font-medium text-foreground">{payload[0].value.toFixed(2)}% годовых</span>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/*  Offline state                                                       */
/* ------------------------------------------------------------------ */

function OfflineState({ onRetry }: { onRetry: () => void }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      className="flex flex-col items-center justify-center py-20 text-center"
    >
      <div className="flex size-16 items-center justify-center rounded-2xl bg-muted mb-4">
        <WifiOff className="size-7 text-muted-foreground" />
      </div>
      <h3 className="text-lg font-semibold text-foreground mb-1">
        Доступ к ресурсу отсутствует
      </h3>
      <p className="text-sm text-muted-foreground max-w-sm mb-4">
        Не удалось получить данные от ЦБ РФ. Проверьте подключение к интернету.
      </p>
      <Button
        variant="outline"
        size="sm"
        onClick={onRetry}
        className="gap-2"
      >
        <RefreshCw className="size-3.5" />
        Повторить попытку
      </Button>
    </motion.div>
  )
}

/* ------------------------------------------------------------------ */
/*  Loading skeleton                                                    */
/* ------------------------------------------------------------------ */

function RatesSkeleton() {
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <Card key={i} className="border-0 shadow-sm">
            <CardContent className="p-5">
              <div className="flex items-start justify-between mb-3">
                <div className="flex items-center gap-2">
                  <Skeleton className="size-10 rounded-xl" />
                  <div className="space-y-1">
                    <Skeleton className="h-4 w-20" />
                    <Skeleton className="h-3 w-28" />
                  </div>
                </div>
              </div>
              <Skeleton className="h-8 w-32 mb-3" />
              <Skeleton className="h-3 w-36" />
            </CardContent>
          </Card>
        ))}
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Card key={i} className="border-0 shadow-sm">
            <CardContent className="p-4">
              <div className="flex items-start gap-3">
                <Skeleton className="size-10 rounded-xl" />
                <div className="space-y-1.5 flex-1">
                  <Skeleton className="h-3 w-24" />
                  <Skeleton className="h-6 w-20" />
                  <Skeleton className="h-3 w-28" />
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
      <Card className="border-0 shadow-sm">
        <CardContent className="p-5">
          <Skeleton className="h-6 w-48 mb-4" />
          <Skeleton className="h-[300px] w-full" />
        </CardContent>
      </Card>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/*  Main component                                                      */
/* ------------------------------------------------------------------ */

export function CurrencyRatesTab() {
  const { resolvedTheme } = useTheme()
  const isDark = resolvedTheme === 'dark'

  const [rates, setRates] = useState<CurrencyRate[]>([])
  const [indicators, setIndicators] = useState<CbrIndicators | null>(null)
  const [source, setSource] = useState<'cbr' | 'fallback'>('fallback')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [selectedCurrency, setSelectedCurrency] = useState<string>('USD')
  const [chartTab, setChartTab] = useState<'currency' | 'keyRate' | 'ruonia'>('currency')
  const [lastRefreshed, setLastRefreshed] = useState<Date | null>(null)

  // History data
  const [currencyHistory, setCurrencyHistory] = useState<HistoryPoint[]>([])
  const [keyRateHistory, setKeyRateHistory] = useState<HistoryPoint[]>([])
  const [ruoniaHistory, setRuoniaHistory] = useState<HistoryPoint[]>([])
  const [historyLoading, setHistoryLoading] = useState(false)

  const fetchRates = useCallback(async () => {
    setLoading(true)
    setError(false)
    try {
      const res = await fetch('/api/currency?indicators=true')
      if (!res.ok) throw new Error('Failed to fetch')
      const data: ApiResponse = await res.json()
      setRates(data.rates)
      setSource(data.source)
      setIndicators(data.indicators || null)
      setLastRefreshed(new Date())
    } catch {
      setError(true)
    } finally {
      setLoading(false)
    }
  }, [])

  const fetchHistory = useCallback(async (currency: string, chartType: 'currency' | 'keyRate' | 'ruonia') => {
    setHistoryLoading(true)
    try {
      const params = new URLSearchParams({
        history: 'true',
        currency: currency,
        days: '30',
        keyRateHistory: chartType === 'keyRate' || chartType === 'currency' ? 'true' : 'false',
        ruoniaHistory: chartType === 'ruonia' ? 'true' : 'false',
      })
      const res = await fetch(`/api/currency?${params}`)
      if (!res.ok) return
      const data: ApiResponse = await res.json()

      if (data.currencyHistory && data.currencyHistory.length > 0) {
        setCurrencyHistory(data.currencyHistory)
      }
      if (data.keyRateHistory && data.keyRateHistory.length > 0) {
        setKeyRateHistory(data.keyRateHistory)
      }
      if (data.ruoniaHistory && data.ruoniaHistory.length > 0) {
        setRuoniaHistory(data.ruoniaHistory)
      }
    } catch {
      // Silently fail for history
    } finally {
      setHistoryLoading(false)
    }
  }, [])

  // Initial fetch
  useEffect(() => {
    fetchRates()
  }, [fetchRates])

  // Fetch history when currency or chart tab changes
  useEffect(() => {
    if (rates.length > 0) {
      fetchHistory(selectedCurrency, chartTab)
    }
  }, [selectedCurrency, chartTab, rates.length, fetchHistory])

  // Auto-refresh every 10 minutes
  useEffect(() => {
    const interval = setInterval(fetchRates, 10 * 60 * 1000)
    return () => clearInterval(interval)
  }, [fetchRates])

  // Chart data
  const chartData = useMemo(() => {
    if (chartTab === 'currency') return currencyHistory
    if (chartTab === 'keyRate') return keyRateHistory
    return ruoniaHistory
  }, [chartTab, currencyHistory, keyRateHistory, ruoniaHistory])

  const chartColor = useMemo(() => {
    if (chartTab === 'currency') return CURRENCY_COLORS[selectedCurrency]?.accent || '#22c55e'
    if (chartTab === 'keyRate') return '#f59e0b'
    return '#8b5cf6'
  }, [chartTab, selectedCurrency])

  const chartTitle = useMemo(() => {
    if (chartTab === 'currency') return `Динамика курса ${selectedCurrency}/RUB`
    if (chartTab === 'keyRate') return 'Динамика ключевой ставки'
    return 'Динамика ставки RUONIA'
  }, [chartTab, selectedCurrency])

  const chartUnit = chartTab !== 'currency' ? '%' : '₽'

  const gridStroke = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)'
  const axisTickFill = isDark ? 'rgba(255,255,255,0.45)' : 'rgba(0,0,0,0.45)'

  if (loading && rates.length === 0) {
    return <RatesSkeleton />
  }

  if (error && rates.length === 0) {
    return <OfflineState onRetry={fetchRates} />
  }

  return (
    <motion.div
      className="space-y-6"
      variants={containerVariants}
      initial="hidden"
      animate="visible"
    >
      {/* ──────── Rate Cards ──────── */}
      <div className="grid gap-4 sm:grid-cols-3">
        {rates.map((rate, i) => (
          <RateCard key={rate.code} rateInfo={rate} index={i} />
        ))}
      </div>

      {/* ──────── CBR Indicators ──────── */}
      {indicators && (
        <motion.div variants={cardVariants}>
          <div className="flex items-center gap-2 mb-3">
            <Landmark className="size-4.5 text-amber-500" />
            <h3 className="text-sm font-semibold text-foreground">Показатели ЦБ РФ</h3>
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button variant="ghost" size="icon" className="size-6">
                    <Globe className="size-3 text-muted-foreground" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="top" className="text-xs max-w-[240px]">
                  Данные предоставляются Центральным банком Российской Федерации через официальное API
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {/* Key Rate */}
            {indicators.keyRate && (
              <IndicatorCard
                icon={Landmark}
                iconBg="bg-amber-500/10"
                iconColor="text-amber-500"
                label="Ключевая ставка"
                value={`${indicators.keyRate.rate.toFixed(2)}%`}
                subLabel="Цель по инфляции"
                subValue={`${indicators.inflation?.target || 4.0}%`}
                changeDirection={indicators.keyRate.direction}
                changeValue={
                  indicators.keyRate.previousRate != null
                    ? formatRateChange(indicators.keyRate.rate, indicators.keyRate.previousRate) + '%'
                    : undefined
                }
                dateLabel={`с ${formatDateRuShort(parseDdMmYyyy(indicators.keyRate.date))}`}
                index={0}
              />
            )}

            {/* Inflation */}
            {indicators.inflation && (
              <IndicatorCard
                icon={TrendingUp}
                iconBg="bg-orange-500/10"
                iconColor="text-orange-500"
                label="Инфляция"
                value={`${indicators.inflation.rate.toFixed(1)}%`}
                subLabel="Цель"
                subValue={`${indicators.inflation.target}%`}
                changeDirection={indicators.inflation.rate > indicators.inflation.target ? 'up' : indicators.inflation.rate < indicators.inflation.target ? 'down' : 'stable'}
                changeValue={
                  indicators.inflation.rate > indicators.inflation.target
                    ? `+${(indicators.inflation.rate - indicators.inflation.target).toFixed(1)}`
                    : indicators.inflation.rate < indicators.inflation.target
                    ? `${(indicators.inflation.rate - indicators.inflation.target).toFixed(1)}`
                    : 'на цели'
                }
                dateLabel={formatDateRuShort(parseDdMmYyyy(indicators.inflation.date))}
                index={1}
              />
            )}

            {/* RUONIA */}
            {indicators.ruonia && (
              <IndicatorCard
                icon={Banknote}
                iconBg="bg-violet-500/10"
                iconColor="text-violet-500"
                label="Ставка RUONIA"
                value={`${indicators.ruonia.rate.toFixed(2)}%`}
                changeDirection={indicators.ruonia.direction}
                changeValue={
                  indicators.ruonia.previousRate != null
                    ? formatRateChange(indicators.ruonia.rate, indicators.ruonia.previousRate) + '%'
                    : undefined
                }
                dateLabel={formatDateRuShort(indicators.ruonia.date)}
                index={2}
              />
            )}

            {/* Next Meeting */}
            {indicators.nextMeeting && (
              <IndicatorCard
                icon={CalendarDays}
                iconBg="bg-cyan-500/10"
                iconColor="text-cyan-500"
                label="Следующее заседание"
                value={formatDateRuFull(indicators.nextMeeting.date)}
                subLabel="По ключевой ставке"
                subValue="Совет директоров ЦБ РФ"
                index={3}
              />
            )}
          </div>
        </motion.div>
      )}

      {/* ──────── Source indicator ──────── */}
      {source === 'fallback' && (
        <motion.div variants={cardVariants}>
          <div className="flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-xs text-amber-600 dark:text-amber-400">
            <CalendarDays className="size-3.5" />
            <span>Данные загружены из кэша. Информация может быть устаревшей.</span>
          </div>
        </motion.div>
      )}

      {/* ──────── Rate Chart ──────── */}
      <motion.div variants={cardVariants}>
        <Card className="border-0 shadow-sm">
          <CardHeader className="pb-2">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <CardTitle className="text-base">
                {chartTitle}
              </CardTitle>
              <div className="flex items-center gap-2">
                {/* Chart type tabs */}
                <Tabs value={chartTab} onValueChange={(v) => setChartTab(v as 'currency' | 'keyRate' | 'ruonia')}>
                  <TabsList className="h-7 p-0.5">
                    <TabsTrigger value="currency" className="text-[10px] px-2 h-6">
                      Валюты
                    </TabsTrigger>
                    <TabsTrigger value="keyRate" className="text-[10px] px-2 h-6">
                      Ставка
                    </TabsTrigger>
                    <TabsTrigger value="ruonia" className="text-[10px] px-2 h-6">
                      RUONIA
                    </TabsTrigger>
                  </TabsList>
                </Tabs>

                {/* Currency selector (only for currency tab) */}
                {chartTab === 'currency' && (
                  <div className="flex items-center gap-1">
                    {rates.map((r) => {
                      const colors = CURRENCY_COLORS[r.code]
                      const isActive = selectedCurrency === r.code
                      return (
                        <button
                          key={r.code}
                          onClick={() => setSelectedCurrency(r.code)}
                          className={`rounded-md px-2.5 py-1 text-xs font-medium transition-all duration-200 ${
                            isActive
                              ? `${colors?.bg || 'bg-primary/10'} ${colors?.text || 'text-primary'} shadow-sm`
                              : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground'
                          }`}
                        >
                          {r.code}
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>
            </div>
          </CardHeader>
          <CardContent className="pt-0">
            <div className="h-[300px] w-full relative">
              {historyLoading && (
                <div className="absolute inset-0 flex items-center justify-center bg-background/50 z-10">
                  <RefreshCw className="size-5 text-muted-foreground animate-spin" />
                </div>
              )}
              {chartData.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart
                    data={chartData}
                    margin={{ top: 8, right: 8, left: -8, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient id={`lineGrad-${chartTab}-${selectedCurrency}`} x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={chartColor} stopOpacity={0.3} />
                        <stop offset="100%" stopColor={chartColor} stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid
                      strokeDasharray="3 6"
                      stroke={gridStroke}
                      vertical={false}
                    />
                    <XAxis
                      dataKey="label"
                      tick={{ fill: axisTickFill, fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      tickMargin={8}
                      interval="preserveStartEnd"
                    />
                    <YAxis
                      tick={{ fill: axisTickFill, fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      width={55}
                      tickFormatter={chartTab === 'currency'
                        ? (v: number) => `${v.toFixed(1)}`
                        : (v: number) => `${v.toFixed(1)}%`
                      }
                      domain={['auto', 'auto']}
                    />
                    <RechartsTooltip
                      content={chartTab === 'currency' ? <RateChartTooltip /> : <RateChartTooltipPercent />}
                      cursor={{
                        stroke: isDark ? 'rgba(255,255,255,0.15)' : 'rgba(0,0,0,0.1)',
                        strokeDasharray: '4 4',
                      }}
                    />
                    {/* Reference line for inflation target when showing key rate */}
                    {chartTab === 'keyRate' && indicators?.inflation && (
                      <ReferenceLine
                        y={indicators.inflation.target}
                        stroke="#10b981"
                        strokeDasharray="6 3"
                        strokeWidth={1}
                        label={{
                          value: `Цель ${indicators.inflation.target}%`,
                          position: 'right',
                          fill: '#10b981',
                          fontSize: 10,
                        }}
                      />
                    )}
                    <Line
                      type="stepAfter"
                      dataKey="value"
                      stroke={chartColor}
                      strokeWidth={2.5}
                      dot={false}
                      activeDot={{
                        r: 4,
                        stroke: chartColor,
                        strokeWidth: 2,
                        fill: isDark ? '#0a0a0a' : '#ffffff',
                      }}
                      animationDuration={1000}
                      animationEasing="ease-out"
                    />
                  </LineChart>
                </ResponsiveContainer>
              ) : (
                !historyLoading && (
                  <div className="flex flex-col items-center justify-center h-full text-muted-foreground">
                    <BarChart3 className="size-8 mb-2 opacity-30" />
                    <p className="text-sm">Загрузка исторических данных...</p>
                    <p className="text-xs mt-1">Данные подгружаются с серверов ЦБ РФ</p>
                  </div>
                )
              )}
            </div>

            {/* Last refreshed */}
            {lastRefreshed && (
              <div className="mt-3 flex items-center justify-between text-[10px] text-muted-foreground">
                <div className="flex items-center gap-1.5">
                  <Clock className="size-3" />
                  <span>Обновлено: {lastRefreshed.toLocaleString('ru-RU')}</span>
                </div>
                <button
                  onClick={fetchRates}
                  className="flex items-center gap-1 text-muted-foreground hover:text-foreground transition-colors"
                >
                  <RefreshCw className="size-3" />
                  <span>Обновить</span>
                </button>
              </div>
            )}
          </CardContent>
        </Card>
      </motion.div>

      {/* ──────── Info section ──────── */}
      <motion.div variants={cardVariants}>
        <Card className="border-0 shadow-sm">
          <CardContent className="p-5">
            <div className="flex items-start gap-3">
              <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted">
                <Landmark className="size-4 text-muted-foreground" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-medium text-foreground">Источники данных</p>
                <p className="text-xs text-muted-foreground">
                  Курсы валют, ключевая ставка, инфляция и ставка RUONIA предоставляются Центральным банком
                  Российской Федерации (ЦБ РФ) через официальное API (cbr.ru/DailyInfoWebServ).
                  Графики отображают реальные исторические данные.
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      </motion.div>
    </motion.div>
  )
}
