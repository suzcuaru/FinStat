'use client'

import React, { useMemo, useState, useEffect } from 'react'
import { useTheme } from 'next-themes'
import { motion } from 'framer-motion'
import {
  Wallet,
  TrendingUp,
  TrendingDown,
  ArrowUpRight,
  ArrowDownRight,
  Plus,
  ArrowRight,
  Target,
  Lightbulb,
  CalendarDays,
  AlertTriangle,
  Flame,
  Pencil,
  Trash2,
  Clock,
  Info,
  CalendarClock,
  Sparkles,
  CreditCard,
  Receipt,
  ShoppingCart,
  Car,
  Home,
  Gamepad2,
  Heart,
  Shirt,
  GraduationCap,
  Coffee,
  MoreHorizontal,
  Briefcase,
  Laptop,
  Gift,
  Star,
  Music,
  Plane,
  Dumbbell,
  Baby,
  Dog,
  MousePointerClick,
} from 'lucide-react'
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RechartsTooltip,
  ResponsiveContainer,
  ReferenceLine,
} from 'recharts'
import DonutChart, { type DonutSegment } from '@/components/ui/donut-chart'

import { format as formatDateUtil } from 'date-fns'
import { ru as ruLocale } from 'date-fns/locale'
import { useFinanceStore } from '@/lib/finance/store'
import {
  formatCurrency,
  getMonthlyIncome,
  getMonthlyExpenses,
  getMonthlyData,
  getCategoryTotals,
  getCategoryIconName,
  getTotalBalance,
  getCategoryName,
  getCategoryColor,
  getTransactionSign,
  getTransactionColor,
  formatTransactionAmount,
  getTopSpendingCategory,
  getDailyAverageSpend,
  getBudgetStatus,
  getDaysSinceLastLargeExpense,
} from '@/lib/finance/utils'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { AnimatePresence } from 'framer-motion'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { useHydrated } from '@/hooks/use-hydrated'
import { AnimatedCounter } from '@/components/finance/ui/animated-counter'
import { GoalFormDialog, AddFundsDialog, DeleteGoalDialog } from '@/components/finance/goals/goal-dialog'
import { RecurringTransactionsDialog } from '@/components/finance/recurring/recurring-tab'
import type { Goal, RecurringTransaction } from '@/lib/finance/types'

/* ------------------------------------------------------------------ */
/*  Category icon mapping                                               */
/* ------------------------------------------------------------------ */
const CATEGORY_ICON_MAP: Record<string, React.ComponentType<{ className?: string }>> = {
  ShoppingCart,
  Car,
  Home,
  Gamepad2,
  Heart,
  Shirt,
  GraduationCap,
  Coffee,
  CreditCard,
  MoreHorizontal,
  Briefcase,
  Laptop,
  TrendingUp,
  Gift,
  Star,
  Music,
  Plane,
  Dumbbell,
  Baby,
  Dog,
}

function getCategoryIcon(iconName: string): React.ComponentType<{ className?: string; style?: React.CSSProperties }> | null {
  return CATEGORY_ICON_MAP[iconName] || null
}

/* ------------------------------------------------------------------ */
/*  Animation variants                                                  */
/* ------------------------------------------------------------------ */
const containerVariants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: { staggerChildren: 0.08 },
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
function percentChange(current: number, previous: number): number {
  if (previous === 0) return current > 0 ? 100 : 0
  return Math.round(((current - previous) / previous) * 100)
}

function formatPct(value: number): string {
  const sign = value > 0 ? '+' : ''
  return `${sign}${value}%`
}



/* ------------------------------------------------------------------ */
/*  Sub-components                                                      */
/* ------------------------------------------------------------------ */

/** Single summary card */
function SummaryCard({
  title,
  amount,
  numericValue,
  icon: Icon,
  accent,
  change,
  index,
}: {
  title: string
  amount: string
  numericValue: number
  icon: React.ComponentType<{ className?: string }>
  accent: string
  change: number
  index: number
}) {
  const isPositive = change >= 0
  return (
    <motion.div variants={cardVariants} custom={index}>
      <Card className="overflow-hidden relative py-2">
        <CardContent className="relative px-3 py-2">
          <div className="flex items-center justify-between mb-1">
            <span className="text-xs font-medium text-muted-foreground">
              {title}
            </span>
            <div
              className="flex size-7 items-center justify-center rounded-md"
              style={{ backgroundColor: `${accent}18` }}
            >
              <span style={{ color: accent }}>
                <Icon className="size-3.5" />
              </span>
            </div>
          </div>
          <div className="text-xl font-bold tracking-tight">
            <AnimatedCounter value={numericValue} />
          </div>
          <div className="mt-1 flex items-center gap-1 text-[11px] font-medium">
            {isPositive ? (
              <span className="text-emerald-500"><ArrowUpRight className="size-3" /></span>
            ) : (
              <span className="text-red-500"><ArrowDownRight className="size-3" /></span>
            )}
            <span style={{ color: isPositive ? '#10b981' : '#ef4444' }}>
              {formatPct(change)}
            </span>
            <span className="text-muted-foreground">vs прошлый месяц</span>
          </div>
        </CardContent>
      </Card>
    </motion.div>
  )
}

/** Balance card with click-to-cycle currency conversion */
type DisplayCurrency = 'RUB' | 'USD' | 'EUR' | 'CNY'

const CURRENCY_CYCLE: DisplayCurrency[] = ['RUB', 'USD', 'EUR', 'CNY']

const CURRENCY_SYMBOLS: Record<DisplayCurrency, string> = {
  RUB: '₽',
  USD: '$',
  EUR: '€',
  CNY: '¥',
}

const CURRENCY_FORMATTERS: Record<DisplayCurrency, (value: number) => string> = {
  RUB: (v) => formatCurrency(v),
  USD: (v) => `$${Math.round(v).toLocaleString('en-US')}`,
  EUR: (v) => `€${Math.round(v).toLocaleString('de-DE')}`,
  CNY: (v) => `¥${Math.round(v).toLocaleString('zh-CN')}`,
}

function CurrencyBalanceCard({
  totalBalance,
  balanceChange,
  index,
}: {
  totalBalance: number
  balanceChange: number
  index: number
}) {
  const [displayCurrency, setDisplayCurrency] = useState<DisplayCurrency>('RUB')
  const [exchangeRates, setExchangeRates] = useState<Record<string, number>>({})
  const [currencyEnabled, setCurrencyEnabled] = useState(false)
  const [animKey, setAnimKey] = useState(0)

  // Check if converter is enabled
  useEffect(() => {
    const checkEnabled = () => {
      const enabled = localStorage.getItem('finflow-currency-enabled') === 'true'
      setCurrencyEnabled(enabled)
    }
    checkEnabled()
    // Re-check on storage changes (e.g. settings tab toggle)
    window.addEventListener('storage', checkEnabled)
    // Also listen for focus to re-read
    window.addEventListener('focus', checkEnabled)
    return () => {
      window.removeEventListener('storage', checkEnabled)
      window.removeEventListener('focus', checkEnabled)
    }
  }, [])

  // Fetch rates on mount
  useEffect(() => {
    if (!currencyEnabled) return
    const fetchRates = async () => {
      try {
        const res = await fetch('/api/currency')
        if (!res.ok) return
        const data = await res.json()
        const rateMap: Record<string, number> = {}
        for (const r of data.rates) {
          rateMap[r.code] = r.rate
        }
        setExchangeRates(rateMap)
      } catch {
        // silently fail
      }
    }
    fetchRates()
  }, [currencyEnabled])

  const handleClick = () => {
    if (!currencyEnabled || Object.keys(exchangeRates).length === 0) return
    const currentIdx = CURRENCY_CYCLE.indexOf(displayCurrency)
    const nextIdx = (currentIdx + 1) % CURRENCY_CYCLE.length
    setDisplayCurrency(CURRENCY_CYCLE[nextIdx])
    setAnimKey((k) => k + 1)
  }

  const canCycle = currencyEnabled && Object.keys(exchangeRates).length > 0

  const convertedAmount = useMemo(() => {
    if (displayCurrency === 'RUB') return totalBalance
    const rate = exchangeRates[displayCurrency]
    if (!rate) return totalBalance
    return totalBalance / rate
  }, [totalBalance, displayCurrency, exchangeRates])

  const displayAmount = CURRENCY_FORMATTERS[displayCurrency](convertedAmount)
  const isPositive = balanceChange >= 0

  return (
    <motion.div variants={cardVariants} custom={index}>
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger asChild>
            <Card
              className={`overflow-hidden relative py-2 ${canCycle ? 'cursor-pointer' : ''}`}
              onClick={canCycle ? handleClick : undefined}
            >
              <CardContent className="relative px-3 py-2">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs font-medium text-muted-foreground">
                    Общий баланс
                  </span>
                  <div className="flex items-center gap-1.5">
                    {canCycle && displayCurrency !== 'RUB' && (
                      <Badge
                        variant="secondary"
                        className="text-[10px] font-semibold px-1.5 py-0 h-5"
                      >
                        {displayCurrency}
                      </Badge>
                    )}
                    {canCycle && (
                      <div className="flex size-7 items-center justify-center rounded-md bg-emerald-500/10">
                        <span className="text-emerald-500">
                          <MousePointerClick className="size-3.5" />
                        </span>
                      </div>
                    )}
                    {!canCycle && (
                      <div className="flex size-7 items-center justify-center rounded-md bg-emerald-500/10">
                        <span className="text-emerald-500">
                          <Wallet className="size-3.5" />
                        </span>
                      </div>
                    )}
                  </div>
                </div>
                <AnimatePresence mode="wait">
                  <motion.div
                    key={animKey}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.2 }}
                    className="text-xl font-bold tracking-tight"
                  >
                    {displayAmount}
                  </motion.div>
                </AnimatePresence>
                <div className="mt-1 flex items-center gap-1 text-[11px] font-medium">
                  {isPositive ? (
                    <span className="text-emerald-500"><ArrowUpRight className="size-3" /></span>
                  ) : (
                    <span className="text-red-500"><ArrowDownRight className="size-3" /></span>
                  )}
                  <span style={{ color: isPositive ? '#10b981' : '#ef4444' }}>
                    {formatPct(balanceChange)}
                  </span>
                  <span className="text-muted-foreground">vs прошлый месяц</span>
                </div>
              </CardContent>
            </Card>
          </TooltipTrigger>
          {canCycle && (
            <TooltipContent side="bottom" className="text-xs">
              Нажмите для смены валюты
            </TooltipContent>
          )}
        </Tooltip>
      </TooltipProvider>
    </motion.div>
  )
}

/** Custom tooltip for the area chart */
function AreaChartTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean
  payload?: Array<{ value: number; dataKey: string; color: string }>
  label?: string
}) {
  if (!active || !payload?.length) return null
  return (
    <div className="relative rounded-lg border border-border/50 bg-card px-4 py-3 shadow-xl text-xs">
      {/* Arrow pointer */}
      <div className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 size-3 rotate-45 border-b border-r border-border/50 bg-card" />
      <p className="mb-2 font-semibold text-foreground">{label}</p>
      <div className="mb-2 border-b border-border/30" />
      {payload.map((p) => (
        <div key={p.dataKey} className="flex items-center gap-2 mb-1.5 last:mb-0">
          <span
            className="inline-block size-2.5 rounded-full"
            style={{ backgroundColor: p.color }}
          />
          <span className="text-muted-foreground">
            {p.dataKey === 'income' ? 'Доходы' : 'Расходы'}:
          </span>
          <span className="font-medium text-foreground">
            {formatCurrency(p.value)}
          </span>
        </div>
      ))}
    </div>
  )
}

/* ------------------------------------------------------------------ */
/*  Skeleton Loading                                                    */
/* ------------------------------------------------------------------ */
function DashboardSkeleton() {
  return (
    <div className="space-y-6">
      {/* Summary cards skeleton */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <Card key={i}>
            <CardContent className="p-6">
              <div className="flex items-center justify-between mb-3">
                <Skeleton className="h-3.5 w-24" />
                <Skeleton className="size-9 rounded-lg" />
              </div>
              <Skeleton className="h-8 w-32 mb-2" />
              <Skeleton className="h-3 w-40" />
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Insights skeleton */}
      <Card>
        <CardContent className="p-4">
          <div className="flex items-center gap-2 mb-3">
            <Skeleton className="size-4 rounded" />
            <Skeleton className="h-4 w-24" />
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="flex items-center gap-3 rounded-lg border border-border/50 bg-muted/20 p-3">
                <Skeleton className="size-9 rounded-lg" />
                <div className="space-y-1.5">
                  <Skeleton className="h-3 w-20" />
                  <Skeleton className="h-4 w-28" />
                  <Skeleton className="h-3 w-16" />
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Charts skeleton */}
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <Skeleton className="h-5 w-36" />
          </CardHeader>
          <CardContent>
            <Skeleton className="h-[280px] w-full" />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <Skeleton className="h-5 w-40" />
          </CardHeader>
          <CardContent>
            <Skeleton className="h-[200px] w-full mb-4" />
            <div className="space-y-2">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-3.5 w-full" />
              ))}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Goals skeleton */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div className="flex items-center gap-2">
            <Skeleton className="size-4 rounded" />
            <Skeleton className="h-5 w-40" />
          </div>
          <Skeleton className="size-8 rounded-md" />
        </CardHeader>
        <CardContent className="pt-0">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 2 }).map((_, i) => (
              <div key={i} className="rounded-xl border border-border/50 p-4">
                <Skeleton className="h-4 w-28 mb-3" />
                <div className="flex items-center gap-4">
                  <Skeleton className="size-20 rounded-full" />
                  <div className="flex-1 space-y-2">
                    <Skeleton className="h-4 w-32" />
                    <Skeleton className="h-1.5 w-full" />
                    <Skeleton className="h-3 w-20" />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Recent transactions skeleton */}
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <Skeleton className="h-5 w-44" />
          </CardHeader>
          <CardContent>
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="flex items-center gap-3 py-3 border-b border-border/50 last:border-0">
                <Skeleton className="size-8 rounded-lg" />
                <div className="flex-1 space-y-1.5">
                  <Skeleton className="h-4 w-40" />
                  <Skeleton className="h-3 w-28" />
                </div>
                <Skeleton className="h-4 w-20" />
              </div>
            ))}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <Skeleton className="h-5 w-36" />
          </CardHeader>
          <CardContent>
            <Skeleton className="size-32 rounded-full mx-auto mb-4" />
            <div className="space-y-3">
              {Array.from({ length: 3 }).map((_, i) => (
                <Skeleton key={i} className="h-4 w-full" />
              ))}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/*  Main component                                                      */
/* ------------------------------------------------------------------ */
export function DashboardTab() {
  const hydrated = useHydrated()
  const { accounts, transactions, categories, budgets, goals, recurringTransactions } = useFinanceStore()
  const { resolvedTheme } = useTheme()
  const isDark = resolvedTheme === 'dark'

  // Callback to switch tabs (via store or prop) — we emit a custom event
  const navigateToTab = (tab: string) => {
    window.dispatchEvent(new CustomEvent('finflow-navigate', { detail: tab }))
  }

  /* ---- Derived data ---- */
  const totalBalance = useMemo(() => getTotalBalance(accounts), [accounts])

  // Find the most recent month that has transactions (fallback if current month is empty)
  const activeMonthDate = useMemo(() => {
    const now = new Date()
    const currentMonthIncome = getMonthlyIncome(transactions, now)
    const currentMonthExpenses = getMonthlyExpenses(transactions, now)
    if (currentMonthIncome > 0 || currentMonthExpenses > 0) return now
    // Find the last month with transactions
    for (let i = 1; i <= 12; i++) {
      const d = new Date()
      d.setMonth(d.getMonth() - i)
      const inc = getMonthlyIncome(transactions, d)
      const exp = getMonthlyExpenses(transactions, d)
      if (inc > 0 || exp > 0) return d
    }
    return now
  }, [transactions])

  // Whether we are showing a non-current month
  const isShowingPreviousMonth = useMemo(() => {
    const now = new Date()
    return activeMonthDate.getFullYear() !== now.getFullYear() || activeMonthDate.getMonth() !== now.getMonth()
  }, [activeMonthDate])

  const currentIncome = useMemo(
    () => getMonthlyIncome(transactions, activeMonthDate),
    [transactions, activeMonthDate]
  )
  const currentExpenses = useMemo(
    () => getMonthlyExpenses(transactions, activeMonthDate),
    [transactions, activeMonthDate]
  )

  // Previous month values for change %
  const prevMonthDate = useMemo(() => {
    const d = new Date(activeMonthDate)
    d.setMonth(d.getMonth() - 1)
    return d
  }, [activeMonthDate])
  const prevIncome = useMemo(
    () => getMonthlyIncome(transactions, prevMonthDate),
    [transactions, prevMonthDate]
  )
  const prevExpenses = useMemo(
    () => getMonthlyExpenses(transactions, prevMonthDate),
    [transactions, prevMonthDate]
  )

  // For total balance change, compare previous total balance (approx via income-expense delta)
  const balanceChange = useMemo(() => {
    const currentDelta = currentIncome - currentExpenses
    const prevDelta = prevIncome - prevExpenses
    return percentChange(currentDelta, prevDelta)
  }, [currentIncome, currentExpenses, prevIncome, prevExpenses])

  const incomeChange = useMemo(
    () => percentChange(currentIncome, prevIncome),
    [currentIncome, prevIncome]
  )
  const expenseChange = useMemo(
    () => percentChange(currentExpenses, prevExpenses),
    [currentExpenses, prevExpenses]
  )

  // Monthly data for area chart (last 6 months)
  const monthlyData = useMemo(
    () => getMonthlyData(transactions, 6, accounts),
    [transactions, accounts]
  )

  // Category totals for pie chart
  const categoryTotals = useMemo(
    () => getCategoryTotals(transactions, categories, 'expense', activeMonthDate),
    [transactions, categories, activeMonthDate]
  )

  // Recent transactions (last 5)
  const recentTransactions = useMemo(
    () => transactions.slice(0, 5),
    [transactions]
  )

  // Savings rate
  const savingsRate = useMemo(() => {
    if (currentIncome === 0) return 0
    return Math.round(((currentIncome - currentExpenses) / currentIncome) * 100)
  }, [currentIncome, currentExpenses])

  const savingsColor = useMemo(() => {
    if (savingsRate > 30) return '#10b981'
    if (savingsRate > 10) return '#f59e0b'
    return '#ef4444'
  }, [savingsRate])

  /* ---- Chart grid/text theming ---- */
  const gridStroke = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)'
  const axisTickFill = isDark ? 'rgba(255,255,255,0.45)' : 'rgba(0,0,0,0.45)'

  /* ---- Pie chart interaction state ---- */
  const [activeCategoryIndex, setActiveCategoryIndex] = useState<number | null>(null)

  /* ---- Goal Dialogs State ---- */
  const [goalFormOpen, setGoalFormOpen] = useState(false)
  const [editingGoal, setEditingGoal] = useState<Goal | null>(null)
  const [addFundsGoal, setAddFundsGoal] = useState<Goal | null>(null)
  const [deleteGoalTarget, setDeleteGoalTarget] = useState<Goal | null>(null)

  /* ---- Recurring Dialog State ---- */
  const [recurringDialogOpen, setRecurringDialogOpen] = useState(false)

  const handleEditGoal = (goal: Goal) => {
    setEditingGoal(goal)
    setGoalFormOpen(true)
  }

  const handleAddGoal = () => {
    setEditingGoal(null)
    setGoalFormOpen(true)
  }

  /* ---- Skeleton before hydration ---- */
  if (!hydrated) {
    return <DashboardSkeleton />
  }

  /* ---- Render ---- */
  return (
    <motion.div
      className="space-y-6"
      variants={containerVariants}
      initial="hidden"
      animate="visible"
    >


      {/* ─────────── Info bar for previous month (always reserved space) ─────────── */}
      <motion.div
        variants={cardVariants}
        className={isShowingPreviousMonth ? '' : 'pointer-events-none'}
        style={{ opacity: isShowingPreviousMonth ? 1 : 0, height: isShowingPreviousMonth ? 'auto' : 0, overflow: 'hidden', transition: 'opacity 0.3s ease' }}
      >
        <div className="flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-xs text-amber-600 dark:text-amber-400">
          <Info className="size-3.5" />
          <span>Нет данных за текущий месяц. Показаны данные за {formatDateUtil(activeMonthDate, 'LLLL yyyy', { locale: ruLocale })}</span>
        </div>
      </motion.div>

      {/* ─────────── Welcome Card for New Users ─────────── */}
      {accounts.length === 0 && transactions.length === 0 ? (
        <motion.div variants={cardVariants}>
          <Card className="overflow-hidden">
            <div className="relative">
              {/* Gradient background */}
              <div className="absolute inset-0 bg-gradient-to-br from-primary/10 via-primary/5 to-transparent" />
              <CardContent className="relative p-6 sm:p-8">
                <div className="flex flex-col items-center text-center mb-8">
                  <motion.div
                    initial={{ scale: 0, rotate: -10 }}
                    animate={{ scale: 1, rotate: 0 }}
                    transition={{ type: 'spring', stiffness: 260, damping: 20, delay: 0.2 }}
                    className="flex size-16 items-center justify-center rounded-2xl bg-primary/15 mb-4"
                  >
                    <Sparkles className="size-8 text-primary" />
                  </motion.div>
                  <motion.h2
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.3 }}
                    className="text-2xl font-bold text-foreground"
                  >
                    Добро пожаловать!
                  </motion.h2>
                  <motion.p
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.4 }}
                    className="mt-2 text-sm text-muted-foreground max-w-md"
                  >
                    Начните управлять своими финансами за три простых шага
                  </motion.p>
                </div>

                <div className="grid gap-4 sm:grid-cols-3">
                  {/* Step 1: Add Account */}
                  <motion.button
                    type="button"
                    onClick={() => navigateToTab('accounts')}
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.5 }}
                    whileHover={{ scale: 1.02, y: -2 }}
                    whileTap={{ scale: 0.98 }}
                    className="group flex flex-col items-center gap-3 rounded-xl border border-border/50 bg-card p-5 text-center transition-all hover:border-primary/30 hover:shadow-md"
                  >
                    <div className="flex size-12 items-center justify-center rounded-xl bg-emerald-500/10 transition-colors group-hover:bg-emerald-500/15">
                      <CreditCard className="size-6 text-emerald-500" />
                    </div>
                    <div>
                      <span className="inline-flex items-center justify-center size-5 rounded-full bg-primary/10 text-[10px] font-bold text-primary mb-1.5">1</span>
                      <p className="text-sm font-semibold text-foreground">Добавьте счёт</p>
                      <p className="text-xs text-muted-foreground mt-1">Банковская карта, наличные или сбережения</p>
                    </div>
                  </motion.button>

                  {/* Step 2: Record Transaction */}
                  <motion.button
                    type="button"
                    onClick={() => navigateToTab('transactions')}
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.6 }}
                    whileHover={{ scale: 1.02, y: -2 }}
                    whileTap={{ scale: 0.98 }}
                    className="group flex flex-col items-center gap-3 rounded-xl border border-border/50 bg-card p-5 text-center transition-all hover:border-primary/30 hover:shadow-md"
                  >
                    <div className="flex size-12 items-center justify-center rounded-xl bg-orange-500/10 transition-colors group-hover:bg-orange-500/15">
                      <Receipt className="size-6 text-orange-500" />
                    </div>
                    <div>
                      <span className="inline-flex items-center justify-center size-5 rounded-full bg-primary/10 text-[10px] font-bold text-primary mb-1.5">2</span>
                      <p className="text-sm font-semibold text-foreground">Запишите транзакцию</p>
                      <p className="text-xs text-muted-foreground mt-1">Доход, расход или перевод</p>
                    </div>
                  </motion.button>

                  {/* Step 3: Set Budget */}
                  <motion.button
                    type="button"
                    onClick={() => navigateToTab('budgets')}
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.7 }}
                    whileHover={{ scale: 1.02, y: -2 }}
                    whileTap={{ scale: 0.98 }}
                    className="group flex flex-col items-center gap-3 rounded-xl border border-border/50 bg-card p-5 text-center transition-all hover:border-primary/30 hover:shadow-md"
                  >
                    <div className="flex size-12 items-center justify-center rounded-xl bg-primary/10 transition-colors group-hover:bg-primary/15">
                      <Target className="size-6 text-primary" />
                    </div>
                    <div>
                      <span className="inline-flex items-center justify-center size-5 rounded-full bg-primary/10 text-[10px] font-bold text-primary mb-1.5">3</span>
                      <p className="text-sm font-semibold text-foreground">Установите бюджет</p>
                      <p className="text-xs text-muted-foreground mt-1">Контролируйте траты по категориям</p>
                    </div>
                  </motion.button>
                </div>
              </CardContent>
            </div>
          </Card>
        </motion.div>
      ) : (
        <>
      {/* ─────────── Row 1: Summary Cards ─────────── */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <CurrencyBalanceCard
          totalBalance={totalBalance}
          balanceChange={balanceChange}
          index={0}
        />
        <SummaryCard
          title={isShowingPreviousMonth ? `Доходы (${formatDateUtil(activeMonthDate, 'LLL', { locale: ruLocale })})` : 'Доходы за месяц'}
          amount={formatCurrency(currentIncome)}
          numericValue={currentIncome}
          icon={TrendingUp}
          accent="#22c55e"
          change={incomeChange}
          index={1}
        />
        <SummaryCard
          title={isShowingPreviousMonth ? `Расходы (${formatDateUtil(activeMonthDate, 'LLL', { locale: ruLocale })})` : 'Расходы за месяц'}
          amount={formatCurrency(currentExpenses)}
          numericValue={currentExpenses}
          icon={TrendingDown}
          accent="#ef4444"
          change={expenseChange}
          index={2}
        />
      </div>

      {/* ─────────── Spending Insights ─────────── */}
      <motion.div variants={cardVariants}>
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center gap-2">
              <Lightbulb className="size-4.5 text-amber-500" />
              <CardTitle className="text-base">Инсайты</CardTitle>
            </div>
          </CardHeader>
          <CardContent className="pt-0">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              {/* Top spending category */}
              {(() => {
                const topCat = getTopSpendingCategory(transactions, categories, activeMonthDate)
                return (
                  <div className="relative flex items-center gap-3 rounded-lg border border-border/50 bg-muted/20 p-3">
                    <div
                      className="flex size-9 shrink-0 items-center justify-center rounded-lg insight-icon-pulse"
                      style={{ backgroundColor: `${topCat?.color || '#64748b'}18` }}
                    >
                      <Lightbulb className="size-4" style={{ color: topCat?.color || '#64748b' }} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs text-muted-foreground">Топ категория</p>
                      <p className="truncate text-sm font-semibold">
                        {topCat?.categoryName || '—'}
                      </p>
                      <p className="text-xs font-medium" style={{ color: topCat?.color || '#64748b' }}>
                        {topCat ? formatCurrency(topCat.amount, true) : '0 ₽'}
                      </p>
                    </div>
                    <TooltipProvider>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Info className="absolute top-2 right-2 size-3 text-muted-foreground/40 hover:text-muted-foreground transition-colors" />
                        </TooltipTrigger>
                        <TooltipContent side="top" className="text-xs">
                          Категория с наибольшими тратами за текущий месяц
                        </TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                  </div>
                )
              })()}

              {/* Daily average spend */}
              {(() => {
                const dailyAvg = getDailyAverageSpend(transactions, activeMonthDate)
                return (
                  <div className="relative flex items-center gap-3 rounded-lg border border-border/50 bg-muted/20 p-3">
                    <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-orange-500/10 insight-icon-pulse">
                      <CalendarDays className="size-4 text-orange-500" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs text-muted-foreground">Средний расход/день</p>
                      <p className="text-sm font-semibold">{formatCurrency(dailyAvg, true)}</p>
                      <p className="text-xs text-muted-foreground">за этот месяц</p>
                    </div>
                    <TooltipProvider>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Info className="absolute top-2 right-2 size-3 text-muted-foreground/40 hover:text-muted-foreground transition-colors" />
                        </TooltipTrigger>
                        <TooltipContent side="top" className="text-xs">
                          Средняя сумма расходов в день за текущий месяц
                        </TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                  </div>
                )
              })()}

              {/* Budget status */}
              {(() => {
                const currentMonth = formatDateUtil(activeMonthDate, 'yyyy-MM')
                const budgetStatus = getBudgetStatus(budgets, transactions, categories, currentMonth)
                return (
                  <button
                    type="button"
                    onClick={() => navigateToTab('budgets')}
                    className="relative flex items-center gap-3 rounded-lg border border-border/50 bg-muted/20 p-3 text-left transition-all duration-300 hover:bg-muted/30 hover:scale-[1.02] hover:shadow-sm hover:border-border"
                  >
                    <div className={`flex size-9 shrink-0 items-center justify-center rounded-lg insight-icon-pulse ${budgetStatus.overBudget > 0 ? 'bg-red-500/10' : 'bg-emerald-500/10'}`}>
                      <AlertTriangle className="size-4" style={{ color: budgetStatus.overBudget > 0 ? '#ef4444' : '#10b981' }} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs text-muted-foreground">Бюджет</p>
                      <p className="text-sm font-semibold">
                        {budgetStatus.underBudget} в норме
                        {budgetStatus.overBudget > 0 && (
                          <span className="text-red-500"> · {budgetStatus.overBudget} превышен</span>
                        )}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        из {budgetStatus.total} категорий
                      </p>
                    </div>
                    <TooltipProvider>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Info className="absolute top-2 right-2 size-3 text-muted-foreground/40 hover:text-muted-foreground transition-colors" />
                        </TooltipTrigger>
                        <TooltipContent side="top" className="text-xs">
                          Статус бюджетов по категориям за текущий месяц
                        </TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                  </button>
                )
              })()}

              {/* Streak: days since last large expense */}
              {(() => {
                const daysSince = getDaysSinceLastLargeExpense(transactions)
                const streakColor = daysSince === null ? '#10b981' : daysSince >= 7 ? '#10b981' : daysSince >= 3 ? '#f59e0b' : '#ef4444'
                return (
                  <div className="relative flex items-center gap-3 rounded-lg border border-border/50 bg-muted/20 p-3">
                    <div
                      className="flex size-9 shrink-0 items-center justify-center rounded-lg insight-icon-pulse"
                      style={{ backgroundColor: `${streakColor}18` }}
                    >
                      <Flame className="size-4" style={{ color: streakColor }} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs text-muted-foreground">Без крупных трат</p>
                      <p className="text-sm font-semibold" style={{ color: streakColor }}>
                        {daysSince === null ? 'Нет данных' : `${daysSince} ${daysSince === 1 ? 'день' : daysSince >= 2 && daysSince <= 4 ? 'дня' : 'дней'}`}
                      </p>
                      <p className="text-xs text-muted-foreground">&gt;5 000 ₽</p>
                    </div>
                    <TooltipProvider>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Info className="absolute top-2 right-2 size-3 text-muted-foreground/40 hover:text-muted-foreground transition-colors" />
                        </TooltipTrigger>
                        <TooltipContent side="top" className="text-xs">
                          Дней с последней крупной траты (более 5 000 ₽)
                        </TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                  </div>
                )
              })()}

              {/* Next autopay from recurring transactions */}
              {(() => {
                const activeRecurring = recurringTransactions.filter((rt: RecurringTransaction) => rt.isActive)
                let nextRt: RecurringTransaction | null = null
                let nextDate: Date | null = null

                for (const rt of activeRecurring) {
                  const lastGen = rt.lastGenerated ? new Date(rt.lastGenerated) : new Date(rt.startDate)
                  let next: Date | null = null

                  if (rt.frequency === 'daily') {
                    next = new Date(lastGen.getTime() + 24 * 60 * 60 * 1000)
                  } else if (rt.frequency === 'weekly') {
                    next = new Date(lastGen.getTime() + 7 * 24 * 60 * 60 * 1000)
                  } else if (rt.frequency === 'monthly') {
                    const dom = rt.dayOfMonth || 1
                    const now = new Date()
                    let candidate = new Date(now.getFullYear(), now.getMonth(), dom)
                    if (candidate <= new Date()) {
                      candidate = new Date(now.getFullYear(), now.getMonth() + 1, dom)
                    }
                    next = candidate
                  } else if (rt.frequency === 'yearly') {
                    const dom = rt.dayOfMonth || 1
                    const now = new Date()
                    const startMonth = new Date(rt.startDate).getMonth()
                    let candidate = new Date(now.getFullYear(), startMonth, dom)
                    if (candidate <= new Date()) {
                      candidate = new Date(now.getFullYear() + 1, startMonth, dom)
                    }
                    next = candidate
                  }

                  if (next && rt.endDate && new Date(rt.endDate) < next) continue

                  if (next && (!nextDate || next < nextDate)) {
                    nextDate = next
                    nextRt = rt
                  }
                }

                const daysUntil = nextDate ? Math.max(0, Math.ceil((nextDate.getTime() - Date.now()) / (1000 * 60 * 60 * 24))) : null

                return (
                  <button
                    type="button"
                    onClick={() => setRecurringDialogOpen(true)}
                    className="flex items-center gap-3 rounded-lg border border-border/50 bg-muted/20 p-3 text-left transition-all duration-300 hover:bg-muted/30 hover:border-primary/30 hover:shadow-sm"
                  >
                    <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10">
                      <CalendarClock className="size-4 text-primary" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs text-muted-foreground">Ближайший автоплатёж</p>
                      <p className="truncate text-sm font-semibold">
                        {nextRt ? nextRt.description : 'Нет'}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {daysUntil !== null && nextRt
                          ? daysUntil === 0
                            ? 'Сегодня'
                            : daysUntil === 1
                              ? 'Завтра'
                              : `Через ${daysUntil} ${daysUntil >= 2 && daysUntil <= 4 ? 'дня' : 'дней'}`
                          : 'Нет активных'}
                      </p>
                    </div>
                  </button>
                )
              })()}
            </div>
          </CardContent>
        </Card>
      </motion.div>

      {/* ─────────── Row 2: Area Chart + Pie Chart ─────────── */}
      <div className="grid gap-6 lg:grid-cols-3">
        {/* Area Chart – 2/3 */}
        <motion.div variants={cardVariants} className="lg:col-span-2">
          <Card className="h-full">
            <CardHeader>
              <CardTitle className="text-base">Динамика баланса</CardTitle>
            </CardHeader>
            <CardContent className="pt-0">
              <div className="h-[280px] w-full relative">
                {/* Pattern overlay */}
                <div className="absolute inset-0 chart-pattern-overlay rounded-lg pointer-events-none" style={{ zIndex: 1 }} />
                <div className="relative h-full" style={{ zIndex: 2 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={monthlyData}
                    margin={{ top: 4, right: 4, left: -12, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient id="gradIncome" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#10b981" stopOpacity={isDark ? 0.35 : 0.3} className="area-pulse-stop" />
                        <stop offset="100%" stopColor="#10b981" stopOpacity={0.02} />
                      </linearGradient>
                      <linearGradient id="gradExpense" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#ef4444" stopOpacity={isDark ? 0.35 : 0.3} className="area-pulse-stop" />
                        <stop offset="100%" stopColor="#ef4444" stopOpacity={0.02} />
                      </linearGradient>
                      <linearGradient id="todayLineGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={isDark ? 'rgba(255,255,255,0.15)' : 'rgba(0,0,0,0.1)'} />
                        <stop offset="100%" stopColor="transparent" />
                      </linearGradient>
                    </defs>
                    <CartesianGrid
                      strokeDasharray="3 6"
                      stroke={gridStroke}
                      vertical={false}
                    />
                    <XAxis
                      dataKey="month"
                      tick={{ fill: axisTickFill, fontSize: 12 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fill: axisTickFill, fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={(v: number) =>
                        v >= 1000 ? `${Math.round(v / 1000)}к` : String(v)
                      }
                    />
                    <RechartsTooltip
                      content={<AreaChartTooltip />}
                      cursor={{
                        stroke: isDark ? 'rgba(255,255,255,0.15)' : 'rgba(0,0,0,0.1)',
                        strokeDasharray: '4 4',
                      }}
                    />
                    {/* Today vertical line indicator */}
                    {(() => {
                      const currentMonthLabel = formatDateUtil(new Date(), 'LLL', { locale: ruLocale })
                      const matchIndex = monthlyData.findIndex((d) => d.month === currentMonthLabel)
                      if (matchIndex >= 0) {
                        return (
                          <ReferenceLine
                            x={currentMonthLabel}
                            stroke={isDark ? 'rgba(255,255,255,0.25)' : 'rgba(0,0,0,0.2)'}
                            strokeDasharray="4 4"
                            strokeWidth={1.5}
                            label={{
                              value: 'Сегодня',
                              position: 'top',
                              fill: isDark ? 'rgba(255,255,255,0.5)' : 'rgba(0,0,0,0.4)',
                              fontSize: 10,
                            }}
                          />
                        )
                      }
                      return null
                    })()}
                    <Area
                      type="monotone"
                      dataKey="income"
                      stroke="#10b981"
                      strokeWidth={2.5}
                      fill="url(#gradIncome)"
                      name="income"
                      activeDot={{ r: 5, fill: '#10b981', stroke: isDark ? '#0a0a0a' : '#fff', strokeWidth: 2, className: 'animate-pulse' }}
                    />
                    <Area
                      type="monotone"
                      dataKey="expense"
                      stroke="#ef4444"
                      strokeWidth={2.5}
                      fill="url(#gradExpense)"
                      name="expense"
                      activeDot={{ r: 5, fill: '#ef4444', stroke: isDark ? '#0a0a0a' : '#fff', strokeWidth: 2, className: 'animate-pulse' }}
                    />
                  </AreaChart>
                </ResponsiveContainer>
                </div>
              </div>
            </CardContent>
          </Card>
        </motion.div>

        {/* Donut Chart – 1/3 */}
        <motion.div variants={cardVariants}>
          <Card className="h-full">
            <CardHeader>
              <CardTitle className="text-base">Категории расходов</CardTitle>
            </CardHeader>
            <CardContent className="pt-0">
              <div className="flex justify-center mb-3">
                <DonutChart
                  segments={categoryTotals.map((cat) => ({
                    id: cat.categoryId,
                    label: cat.categoryName,
                    value: cat.amount,
                    color: cat.color,
                    percentage: cat.percentage,
                  }))}
                  centerLabel="Расходы"
                  centerValue={formatCurrency(currentExpenses, true)}
                  size={200}
                  ringThickness={30}
                  gapAngle={2}
                  hoverPushOut={8}
                  activeIndex={activeCategoryIndex}
                  onSegmentHover={setActiveCategoryIndex}
                  formatValueFn={(v) => formatCurrency(v, true)}
                />
              </div>

              {/* Interactive Legend */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                {categoryTotals.slice(0, 6).map((cat, idx) => (
                  <div
                    key={cat.categoryId}
                    className="flex items-center gap-1.5 rounded px-1 py-0.5 transition-colors cursor-default"
                    style={{
                      backgroundColor: activeCategoryIndex === idx ? `${cat.color}12` : 'transparent',
                    }}
                    onMouseEnter={() => setActiveCategoryIndex(idx)}
                    onMouseLeave={() => setActiveCategoryIndex(null)}
                  >
                    <span
                      className="inline-block size-2.5 shrink-0 rounded-full transition-transform"
                      style={{
                        backgroundColor: cat.color,
                        transform: activeCategoryIndex === idx ? 'scale(1.3)' : 'scale(1)',
                      }}
                    />
                    <span
                      className="truncate transition-colors"
                      style={{
                        color: activeCategoryIndex === idx ? cat.color : undefined,
                      }}
                    >
                      {cat.categoryName}
                    </span>
                    <span className="ml-auto font-medium text-foreground">
                      {cat.percentage}%
                    </span>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </motion.div>
      </div>

      {/* ─────────── Financial Goals ─────────── */}
      <motion.div variants={cardVariants}>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div className="flex items-center gap-2">
              <Target className="size-4.5 text-primary" />
              <CardTitle className="text-base">Финансовые цели</CardTitle>
            </div>
            <Button
              variant="ghost"
              size="icon"
              className="size-8"
              onClick={handleAddGoal}
            >
              <Plus className="size-4" />
              <span className="sr-only">Добавить цель</span>
            </Button>
          </CardHeader>
          <CardContent className="pt-0">
            {goals.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-8 text-center">
                <Target className="size-10 text-muted-foreground/40 mb-2" />
                <p className="text-sm text-muted-foreground">Нет финансовых целей</p>
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-3 gap-1.5"
                  onClick={handleAddGoal}
                >
                  <Plus className="size-3.5" />
                  Добавить цель
                </Button>
              </div>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {goals.map((goal) => {
                  const pct = goal.targetAmount > 0
                    ? Math.min(100, Math.round((goal.currentAmount / goal.targetAmount) * 100))
                    : 0
                  const circumference = 2 * Math.PI * 38
                  const strokeDashoffset = circumference - (pct / 100) * circumference
                  const daysRemaining = goal.deadline
                    ? Math.max(0, Math.ceil(
                        (new Date(goal.deadline).getTime() - Date.now()) / (1000 * 60 * 60 * 24)
                      ))
                    : null

                  return (
                    <motion.div
                      key={goal.id}
                      initial={{ opacity: 0, scale: 0.95 }}
                      animate={{ opacity: 1, scale: 1 }}
                      transition={{ type: 'spring', stiffness: 260, damping: 24 }}
                      className="group relative rounded-xl border border-border/50 p-4 transition-all duration-200 hover:border-border hover:shadow-sm"
                      style={{
                        borderLeftWidth: 3,
                        borderLeftColor: goal.color,
                      }}
                    >
                      {/* Header */}
                      <div className="flex items-start justify-between mb-3">
                        <h4 className="text-sm font-semibold truncate pr-2">{goal.name}</h4>
                        <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="size-6 text-muted-foreground hover:text-foreground"
                            onClick={() => setAddFundsGoal(goal)}
                          >
                            <Plus className="size-3" />
                            <span className="sr-only">Добавить средства</span>
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="size-6 text-muted-foreground hover:text-foreground"
                            onClick={() => handleEditGoal(goal)}
                          >
                            <Pencil className="size-3" />
                            <span className="sr-only">Редактировать</span>
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="size-6 text-muted-foreground hover:text-destructive"
                            onClick={() => setDeleteGoalTarget(goal)}
                          >
                            <Trash2 className="size-3" />
                            <span className="sr-only">Удалить</span>
                          </Button>
                        </div>
                      </div>

                      {/* Progress Ring */}
                      <div className="flex items-center gap-4">
                        <div className="relative flex size-20 shrink-0 items-center justify-center">
                          <svg className="size-full -rotate-90" viewBox="0 0 84 84">
                            <circle
                              cx="42"
                              cy="42"
                              r="38"
                              fill="none"
                              stroke={isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)'}
                              strokeWidth="6"
                            />
                            <motion.circle
                              cx="42"
                              cy="42"
                              r="38"
                              fill="none"
                              stroke={goal.color}
                              strokeWidth="6"
                              strokeLinecap="round"
                              strokeDasharray={circumference}
                              initial={{ strokeDashoffset: circumference }}
                              animate={{ strokeDashoffset }}
                              transition={{ duration: 1.5, ease: [0.25, 0.1, 0.25, 1] }}
                            />
                          </svg>
                          <div className="absolute flex flex-col items-center">
                            <span className="text-lg font-bold" style={{ color: goal.color }}>
                              {pct}%
                            </span>
                          </div>
                        </div>

                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="flex items-baseline gap-1">
                            <span className="text-sm font-semibold">
                              {formatCurrency(goal.currentAmount, true)}
                            </span>
                            <span className="text-xs text-muted-foreground">
                              из {formatCurrency(goal.targetAmount, true)}
                            </span>
                          </div>
                          <Progress
                            value={pct}
                            className="h-1.5"
                            style={{
                              '--progress-color': goal.color,
                            } as React.CSSProperties}
                          />
                          {daysRemaining !== null && (
                            <div className="flex items-center gap-1 text-xs text-muted-foreground">
                              <Clock className="size-3" />
                              {daysRemaining > 0
                                ? `${daysRemaining} ${daysRemaining === 1 ? 'день' : daysRemaining >= 2 && daysRemaining <= 4 ? 'дня' : 'дней'}`
                                : 'Срок истёк'}
                            </div>
                          )}
                          {/* Add funds button (always visible on mobile) */}
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-7 gap-1 text-xs sm:hidden mt-1"
                            onClick={() => setAddFundsGoal(goal)}
                          >
                            <Plus className="size-3" />
                            Добавить
                          </Button>
                        </div>
                      </div>
                    </motion.div>
                  )
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </motion.div>

      {/* Goal Dialogs */}
      <GoalFormDialog
        open={goalFormOpen}
        onOpenChange={setGoalFormOpen}
        goal={editingGoal}
      />
      <AddFundsDialog
        open={!!addFundsGoal}
        onOpenChange={(open) => { if (!open) setAddFundsGoal(null) }}
        goal={addFundsGoal}
      />
      <DeleteGoalDialog
        open={!!deleteGoalTarget}
        onOpenChange={(open) => { if (!open) setDeleteGoalTarget(null) }}
        goal={deleteGoalTarget}
      />

      {/* Recurring Transactions Dialog */}
      <RecurringTransactionsDialog
        open={recurringDialogOpen}
        onOpenChange={setRecurringDialogOpen}
      />

      {/* ─────────── Row 3: Recent Transactions + Savings Rate ─────────── */}
      <div className="grid gap-6 lg:grid-cols-3 items-stretch">
        {/* Recent Transactions – 2/3 */}
        <motion.div variants={cardVariants} className="lg:col-span-2">
          <Card className="h-full">
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="text-base">Последние транзакции</CardTitle>
              <Button
                variant="ghost"
                size="sm"
                className="gap-1 text-xs text-muted-foreground hover:text-primary"
                onClick={() => navigateToTab('transactions')}
              >
                Все
                <ArrowRight className="size-3" />
              </Button>
            </CardHeader>
            <CardContent className="pt-0">
              <ul className="divide-y divide-border/50">
                {recentTransactions.map((txn) => {
                  const catName = getCategoryName(categories, txn.categoryId)
                  const catColor = getCategoryColor(categories, txn.categoryId)
                  const catIconName = getCategoryIconName(categories, txn.categoryId)
                  const CatIcon = getCategoryIcon(catIconName)
                  const { display: amountDisplay, colorClass } = formatTransactionAmount(txn.type, txn.amount)
                  const dateStr = new Date(txn.date).toLocaleDateString('ru-RU', {
                    day: 'numeric',
                    month: 'short',
                  })

                  return (
                    <li
                      key={txn.id}
                      className="flex items-center gap-3 py-3 first:pt-0 last:pb-0"
                    >
                      {/* Category icon */}
                      <span
                        className="flex size-8 shrink-0 items-center justify-center rounded-lg text-xs"
                        style={{ backgroundColor: `${catColor}18` }}
                      >
                        {CatIcon ? (
                          <CatIcon className="size-4" style={{ color: catColor }} />
                        ) : (
                          <span
                            className="size-2.5 rounded-full"
                            style={{ backgroundColor: catColor }}
                          />
                        )}
                      </span>

                      {/* Description + category */}
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">
                          {txn.description}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {dateStr}
                          <span className="mx-1.5 text-border">·</span>
                          <Badge
                            variant="secondary"
                            className="px-1.5 py-0 text-[10px] font-normal"
                          >
                            {catName}
                          </Badge>
                        </p>
                      </div>

                      {/* Amount */}
                      <span
                        className={`shrink-0 text-sm font-semibold tabular-nums ${colorClass}`}
                      >
                        {amountDisplay}
                      </span>
                    </li>
                  )
                })}
              </ul>
            </CardContent>
          </Card>
        </motion.div>

        {/* Savings Rate – 1/3 */}
        <motion.div variants={cardVariants}>
          <Card className="h-full">
            <CardHeader>
              <CardTitle className="text-base">Норма сбережений</CardTitle>
            </CardHeader>
            <CardContent className="pt-0">
              <div className="flex flex-col items-center gap-4 py-4">
                {/* Circular-ish indicator */}
                <div className="relative flex size-32 items-center justify-center">
                  <svg className="size-full -rotate-90" viewBox="0 0 120 120">
                    <circle
                      cx="60"
                      cy="60"
                      r="52"
                      fill="none"
                      stroke={isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)'}
                      strokeWidth="10"
                    />
                    <circle
                      cx="60"
                      cy="60"
                      r="52"
                      fill="none"
                      stroke={savingsColor}
                      strokeWidth="10"
                      strokeLinecap="round"
                      strokeDasharray={`${(savingsRate / 100) * 2 * Math.PI * 52} ${2 * Math.PI * 52}`}
                      className="transition-all duration-700"
                      style={{
                        transformOrigin: '60px 60px',
                        transform: 'rotate(-90deg)',
                      }}
                    />
                  </svg>
                  <div className="absolute flex flex-col items-center">
                    <motion.span
                      className="text-3xl font-bold"
                      style={{ color: savingsColor }}
                      initial={{ scale: 0.5, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      transition={{ duration: 0.6, ease: 'easeOut' }}
                    >
                      {savingsRate}%
                    </motion.span>
                    <span className="text-xs text-muted-foreground">от доходов</span>
                  </div>
                </div>

                {/* Details */}
                <div className="w-full space-y-3">
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-muted-foreground">Доходы</span>
                    <span className="font-medium text-emerald-600">
                      {formatCurrency(currentIncome, true)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-muted-foreground">Расходы</span>
                    <span className="font-medium text-red-500">
                      {formatCurrency(currentExpenses, true)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-sm border-t border-border/50 pt-2">
                    <span className="text-muted-foreground">Сбережения</span>
                    <span
                      className="font-semibold"
                      style={{ color: savingsColor }}
                    >
                      {formatCurrency(currentIncome - currentExpenses, true)}
                    </span>
                  </div>
                </div>

                {/* Progress bar as secondary indicator */}
                <div className="w-full">
                  <Progress
                    value={Math.max(0, savingsRate)}
                    className="h-2"
                    style={
                      {
                        '--progress-color': savingsColor,
                      } as React.CSSProperties
                    }
                  />
                  <div className="mt-1.5 flex justify-between text-[10px] text-muted-foreground">
                    <span>0%</span>
                    <span style={{ color: '#ef4444' }}>10%</span>
                    <span style={{ color: '#f59e0b' }}>30%</span>
                    <span style={{ color: '#10b981' }}>100%</span>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
        </motion.div>
      </div>
      </>
      )}
    </motion.div>
  )
}
