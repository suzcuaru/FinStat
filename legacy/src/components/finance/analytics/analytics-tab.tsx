'use client'

import React, { useMemo, useState, useEffect } from 'react'
import { useTheme } from 'next-themes'
import { motion, AnimatePresence } from 'framer-motion'
import { startOfMonth, endOfMonth, subMonths, parseISO, eachDayOfInterval, format } from 'date-fns'
import {
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Area,
  Line,
  ComposedChart,
} from 'recharts'
import DonutChart, { type DonutSegment } from '@/components/ui/donut-chart'
import {
  TrendingUp,
  TrendingDown,
  PiggyBank,
  AlertCircle,
  CalendarDays,
  ArrowUpRight,
  ArrowDownRight,
  Minus,
  BarChart3,
  PieChart as PieChartIcon,
  Activity,
  Trophy,
  HeartPulse,
} from 'lucide-react'

import { useFinanceStore } from '@/lib/finance/store'
import { useHydrated } from '@/hooks/use-hydrated'
import {
  formatCurrency,
  getMonthlyData,
  getCategoryTotals,
  getMonthlyIncome,
  getMonthlyExpenses,
  getTotalBalance,
  formatDate,
  formatTransactionAmount,
} from '@/lib/finance/utils'
import { Transaction } from '@/lib/finance/types'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'


/* ------------------------------------------------------------------ */
/*  Russian month names                                                 */
/* ------------------------------------------------------------------ */
const RU_MONTHS_SHORT = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек']
const RU_MONTHS_FULL = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь']

/* ------------------------------------------------------------------ */
/*  Types                                                               */
/* ------------------------------------------------------------------ */
type Period = 'this-month' | 'last-month' | '3months' | '6months' | 'year' | 'all'

interface DailySpend {
  date: string
  amount: number
  movingAvg: number
  label: string
}

/* ------------------------------------------------------------------ */
/*  Animation variants                                                  */
/* ------------------------------------------------------------------ */
const containerVariants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: { staggerChildren: 0.07 },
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
/*  Period helpers                                                      */
/* ------------------------------------------------------------------ */
function getMonthsCount(period: Period): number {
  switch (period) {
    case 'this-month': return 1
    case 'last-month': return 1
    case '3months': return 3
    case '6months': return 6
    case 'year': return 12
    case 'all': return 100
  }
}

function filterTransactionsByPeriod(
  transactions: Transaction[],
  period: Period
): Transaction[] {
  const now = new Date()

  switch (period) {
    case 'this-month': {
      const start = startOfMonth(now)
      const end = endOfMonth(now)
      return transactions.filter((t) => {
        const d = parseISO(t.date)
        return d >= start && d <= end
      })
    }
    case 'last-month': {
      const prevMonth = subMonths(now, 1)
      const start = startOfMonth(prevMonth)
      const end = endOfMonth(prevMonth)
      return transactions.filter((t) => {
        const d = parseISO(t.date)
        return d >= start && d <= end
      })
    }
    case '3months': {
      const start = startOfMonth(subMonths(now, 2))
      const end = endOfMonth(now)
      return transactions.filter((t) => {
        const d = parseISO(t.date)
        return d >= start && d <= end
      })
    }
    case '6months': {
      const start = startOfMonth(subMonths(now, 5))
      const end = endOfMonth(now)
      return transactions.filter((t) => {
        const d = parseISO(t.date)
        return d >= start && d <= end
      })
    }
    case 'year': {
      const start = startOfMonth(subMonths(now, 11))
      const end = endOfMonth(now)
      return transactions.filter((t) => {
        const d = parseISO(t.date)
        return d >= start && d <= end
      })
    }
    case 'all':
      return transactions
  }
}

function getDateForCategoryTotals(period: Period): Date | undefined {
  if (period === 'this-month') return new Date()
  if (period === 'last-month') {
    return subMonths(new Date(), 1)
  }
  return undefined
}

/* ------------------------------------------------------------------ */
/*  Custom tooltip components                                           */
/* ------------------------------------------------------------------ */
function BarChartTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean
  payload?: Array<{ value: number; dataKey: string; color: string; payload?: { tooltipLabel?: string } }>
  label?: string
}) {
  if (!active || !payload?.length) return null
  const displayLabel = payload[0]?.payload?.tooltipLabel || label
  return (
    <div className="relative rounded-lg border border-border/50 bg-card px-4 py-3 shadow-xl text-xs">
      {/* Arrow pointer */}
      <div className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 size-3 rotate-45 border-b border-r border-border/50 bg-card" />
      <p className="mb-2 font-semibold text-foreground">{displayLabel}</p>
      <div className="mb-2 border-b border-border/30" />
      {payload.map((p) => (
        <div key={p.dataKey} className="flex items-center gap-2 mb-1.5 last:mb-0">
          <span
            className="inline-block size-2.5 rounded-full"
            style={{ backgroundColor: p.color }}
          />
          <span className="text-muted-foreground">
            {p.dataKey === 'income'
              ? 'Доходы'
              : p.dataKey === 'expense'
              ? 'Расходы'
              : 'Баланс'}
            :
          </span>
          <span className="font-medium text-foreground">
            {formatCurrency(p.value)}
          </span>
        </div>
      ))}
    </div>
  )
}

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
            {p.dataKey === 'amount' ? 'Расходы' : 'Ср. значение'}:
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
/*  Main component                                                      */
/* ------------------------------------------------------------------ */
export function AnalyticsTab() {
  const hydrated = useHydrated()
  const { transactions, categories, accounts } = useFinanceStore()
  const { resolvedTheme } = useTheme()
  const isDark = resolvedTheme === 'dark'
  const [period, setPeriod] = useState<Period>('6months')
  /* ---- Dispatch period selector to status bar ---- */
  useEffect(() => {
    if (!hydrated) return

    const content = (
      <div className="flex items-center gap-1.5">
        {(['this-month', 'last-month', '3months', '6months', 'year', 'all'] as Period[]).map((p) => {
          const labels: Record<Period, string> = {
            'this-month': 'Этот мес.',
            'last-month': 'Прошлый мес.',
            '3months': '3 мес.',
            '6months': '6 мес.',
            'year': 'Год',
            'all': 'Всё',
          }
          return (
            <button
              key={p}
              onClick={() => setPeriod(p)}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-all duration-150 ${
                period === p
                  ? 'bg-primary/15 text-primary shadow-sm'
                  : 'text-muted-foreground hover:text-foreground hover:bg-accent/50'
              }`}
            >
              {labels[p]}
            </button>
          )
        })}
      </div>
    )

    window.dispatchEvent(new CustomEvent('finflow-status-content', { detail: { content } }))
  }, [hydrated, period])

  /* ---- Clear status content on unmount ---- */
  useEffect(() => {
    return () => {
      window.dispatchEvent(new CustomEvent('finflow-status-content', { detail: { content: null } }))
    }
  }, [])

  // Auto-detect best period: if current month has no data, default to 6months
  React.useEffect(() => {
    if (transactions.length > 0) {
      const now = new Date()
      const currentMonthTxns = transactions.filter((t) => {
        const d = parseISO(t.date)
        return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear()
      })
      if (currentMonthTxns.length === 0 && period === 'this-month') {
        setPeriod('6months')
      }
    }
  }, [transactions, period])

  /* ---- Income pie chart interaction state ---- */
  const [activeIncomeCategoryIndex, setActiveIncomeCategoryIndex] = useState<number | null>(null)

  /* ---- Expense bar hover state ---- */
  const [activeExpenseCategoryIndex, setActiveExpenseCategoryIndex] = useState<number | null>(null)

  /* ---- Chart theming ---- */
  const gridStroke = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)'
  const axisTickFill = isDark ? 'rgba(255,255,255,0.45)' : 'rgba(0,0,0,0.45)'

  /* ---- Filtered transactions for period ---- */
  const filteredTransactions = useMemo(
    () => filterTransactionsByPeriod(transactions, period),
    [transactions, period]
  )

  /* ---- Monthly data for bar chart ---- */
  const monthsCount = getMonthsCount(period)
  const monthlyData = useMemo(
    () => getMonthlyData(transactions, monthsCount, accounts),
    [transactions, monthsCount, accounts]
  )

  // For "last-month", show only the previous month
  const adjustedMonthlyData = useMemo(() => {
    if (period === 'last-month') {
      return getMonthlyData(transactions, 2, accounts).slice(0, 1)
    }
    return monthlyData
  }, [transactions, period, monthlyData, accounts])

  /* ---- Daily data for bar chart (used when period is monthly) ---- */
  const isDailyView = period === 'this-month' || period === 'last-month'
  const isYearlyView = period === 'all'

  const dailyChartData = useMemo(() => {
    if (!isDailyView) return []

    const now = new Date()
    let targetMonth: Date
    if (period === 'this-month') {
      targetMonth = now
    } else {
      targetMonth = subMonths(now, 1)
    }

    const monthStart = startOfMonth(targetMonth)
    const monthEnd = endOfMonth(targetMonth)
    const days = eachDayOfInterval({ start: monthStart, end: monthEnd })

    // Group filtered transactions by day
    const incomeByDay = new Map<string, number>()
    const expenseByDay = new Map<string, number>()

    filteredTransactions.forEach((t) => {
      const dayKey = t.date.slice(0, 10)
      if (t.type === 'income') {
        incomeByDay.set(dayKey, (incomeByDay.get(dayKey) || 0) + t.amount)
      } else {
        expenseByDay.set(dayKey, (expenseByDay.get(dayKey) || 0) + t.amount)
      }
    })

    // Calculate start balance: current total balance minus the net change during the period
    const currentTotalBalance = getTotalBalance(accounts)
    const periodIncome = filteredTransactions
      .filter((t) => t.type === 'income')
      .reduce((s, t) => s + t.amount, 0)
    const periodExpenses = filteredTransactions
      .filter((t) => t.type === 'expense')
      .reduce((s, t) => s + t.amount, 0)
    const startBalance = currentTotalBalance - periodIncome + periodExpenses

    let runningBalance = startBalance
    return days.map((day) => {
      const key = format(day, 'yyyy-MM-dd')
      const income = incomeByDay.get(key) || 0
      const expense = expenseByDay.get(key) || 0
      runningBalance += income - expense

      return {
        month: format(day, 'd'),      // day number: "1", "2", ... "31"
        tooltipLabel: `${day.getDate()} ${RU_MONTHS_SHORT[day.getMonth()]}`,
        income,
        expense,
        balance: runningBalance,
      }
    })
  }, [filteredTransactions, period, isDailyView, accounts])

  /* ---- Yearly data for bar chart (used when period is 'all') ---- */
  const yearlyChartData = useMemo(() => {
    if (!isYearlyView) return []

    if (filteredTransactions.length === 0) return []

    // Find year range
    const years = new Set<string>()
    filteredTransactions.forEach((t) => {
      years.add(t.date.slice(0, 4))
    })

    const sortedYears = Array.from(years).sort()
    if (sortedYears.length === 0) return []

    const currentYear = new Date().getFullYear().toString()
    // Make sure we include all years from the first transaction to now
    const firstYear = parseInt(sortedYears[0])
    const lastYear = parseInt(currentYear)

    const incomeByYear = new Map<string, number>()
    const expenseByYear = new Map<string, number>()

    filteredTransactions.forEach((t) => {
      const yearKey = t.date.slice(0, 4)
      if (t.type === 'income') {
        incomeByYear.set(yearKey, (incomeByYear.get(yearKey) || 0) + t.amount)
      } else {
        expenseByYear.set(yearKey, (expenseByYear.get(yearKey) || 0) + t.amount)
      }
    })

    // Calculate start balance: current total balance minus the net change during the period
    const currentTotalBalance = getTotalBalance(accounts)
    const periodIncome = filteredTransactions
      .filter((t) => t.type === 'income')
      .reduce((s, t) => s + t.amount, 0)
    const periodExpenses = filteredTransactions
      .filter((t) => t.type === 'expense')
      .reduce((s, t) => s + t.amount, 0)
    const startBalance = currentTotalBalance - periodIncome + periodExpenses

    let runningBalance = startBalance
    const result: Array<{ month: string; tooltipLabel: string; income: number; expense: number; balance: number }> = []
    for (let y = firstYear; y <= lastYear; y++) {
      const key = String(y)
      const income = incomeByYear.get(key) || 0
      const expense = expenseByYear.get(key) || 0
      runningBalance += income - expense
      result.push({
        month: key,
        tooltipLabel: key,
        income,
        expense,
        balance: runningBalance,
      })
    }

    return result
  }, [filteredTransactions, isYearlyView, accounts])

  // Enrich adjustedMonthlyData with tooltipLabel
  const enrichedMonthlyData = useMemo(() => {
    return adjustedMonthlyData.map((item) => ({
      ...item,
      tooltipLabel: item.month,
    }))
  }, [adjustedMonthlyData])

  // Chart data: daily for monthly periods, yearly for 'all', monthly for multi-month periods
  const chartData = isDailyView ? dailyChartData : isYearlyView ? yearlyChartData : enrichedMonthlyData

  /* ---- Category totals ---- */
  const categoryDate = useMemo(() => getDateForCategoryTotals(period), [period])

  const expenseCategoryTotals = useMemo(() => {
    if (categoryDate) {
      return getCategoryTotals(filteredTransactions, categories, 'expense', categoryDate)
    }
    // For multi-month, compute from filtered transactions
    const filtered = filteredTransactions.filter((t) => t.type === 'expense')
    const total = filtered.reduce((sum, t) => sum + t.amount, 0)
    const categoryMap = new Map<string, { amount: number; category: typeof categories[0] }>()
    filtered.forEach((t) => {
      const existing = categoryMap.get(t.categoryId)
      const category = categories.find((c) => c.id === t.categoryId)
      if (category) {
        categoryMap.set(t.categoryId, {
          amount: (existing?.amount || 0) + t.amount,
          category,
        })
      }
    })
    return Array.from(categoryMap.entries())
      .map(([categoryId, { amount, category }]) => ({
        categoryId,
        categoryName: category.name,
        amount,
        percentage: total > 0 ? Math.round((amount / total) * 100) : 0,
        color: category.color,
        icon: category.icon,
      }))
      .sort((a, b) => b.amount - a.amount)
  }, [filteredTransactions, categories, categoryDate])

  const incomeCategoryTotals = useMemo(() => {
    if (categoryDate) {
      return getCategoryTotals(filteredTransactions, categories, 'income', categoryDate)
    }
    const filtered = filteredTransactions.filter((t) => t.type === 'income')
    const total = filtered.reduce((sum, t) => sum + t.amount, 0)
    const categoryMap = new Map<string, { amount: number; category: typeof categories[0] }>()
    filtered.forEach((t) => {
      const existing = categoryMap.get(t.categoryId)
      const category = categories.find((c) => c.id === t.categoryId)
      if (category) {
        categoryMap.set(t.categoryId, {
          amount: (existing?.amount || 0) + t.amount,
          category,
        })
      }
    })
    return Array.from(categoryMap.entries())
      .map(([categoryId, { amount, category }]) => ({
        categoryId,
        categoryName: category.name,
        amount,
        percentage: total > 0 ? Math.round((amount / total) * 100) : 0,
        color: category.color,
        icon: category.icon,
      }))
      .sort((a, b) => b.amount - a.amount)
  }, [filteredTransactions, categories, categoryDate])

  /* ---- Summary amounts ---- */
  const totalIncome = useMemo(
    () => filteredTransactions.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0),
    [filteredTransactions]
  )
  const totalExpenses = useMemo(
    () => filteredTransactions.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0),
    [filteredTransactions]
  )
  const netSavings = totalIncome - totalExpenses

  /* ---- Daily spending data for area chart ---- */
  const areaChartData = useMemo((): DailySpend[] => {
    const expenseTxns = filteredTransactions.filter((t) => t.type === 'expense')
    if (expenseTxns.length === 0) return []

    const dayMap = new Map<string, number>()
    expenseTxns.forEach((t) => {
      const dayKey = t.date.slice(0, 10)
      dayMap.set(dayKey, (dayMap.get(dayKey) || 0) + t.amount)
    })

    const sorted = Array.from(dayMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, amount]) => ({ date, amount }))

    const result: DailySpend[] = []
    for (let i = 0; i < sorted.length; i++) {
      let sum = 0
      let count = 0
      for (let j = Math.max(0, i - 6); j <= i; j++) {
        sum += sorted[j].amount
        count++
      }
      result.push({
        date: sorted[i].date,
        amount: sorted[i].amount,
        movingAvg: Math.round(sum / count),
        label: formatDate(sorted[i].date),
      })
    }

    return result
  }, [filteredTransactions])

  /* ---- Top 5 expenses ---- */
  const topExpenses = useMemo(() => {
    return filteredTransactions
      .filter((t) => t.type === 'expense')
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 5)
  }, [filteredTransactions])

  /* ---- Financial health indicators ---- */
  const savingsRate = useMemo(() => {
    if (totalIncome === 0) return 0
    return Math.round(((totalIncome - totalExpenses) / totalIncome) * 100)
  }, [totalIncome, totalExpenses])

  const largestExpenseCategory = useMemo(() => {
    if (expenseCategoryTotals.length === 0) return null
    return expenseCategoryTotals[0]
  }, [expenseCategoryTotals])

  const averageDailySpend = useMemo(() => {
    const expenseTxns = filteredTransactions.filter((t) => t.type === 'expense')
    if (expenseTxns.length === 0) return 0
    const uniqueDays = new Set(expenseTxns.map((t) => t.date.slice(0, 10)))
    const days = uniqueDays.size || 1
    return Math.round(totalExpenses / days)
  }, [filteredTransactions, totalExpenses])

  const momChange = useMemo(() => {
    const now = new Date()
    // Determine which months to compare based on the selected period
    let currentDate: Date
    let prevDate: Date

    switch (period) {
      case 'this-month':
        currentDate = now
        prevDate = subMonths(now, 1)
        break
      case 'last-month':
        currentDate = subMonths(now, 1)
        prevDate = subMonths(now, 2)
        break
      case '3months':
      case '6months':
      case 'year':
      case 'all':
        // For multi-month periods, compare current month vs previous month
        currentDate = now
        prevDate = subMonths(now, 1)
        break
    }

    const currentMonthIncome = getMonthlyIncome(transactions, currentDate)
    const currentMonthExpenses = getMonthlyExpenses(transactions, currentDate)
    const prevIncome = getMonthlyIncome(transactions, prevDate)
    const prevExpenses = getMonthlyExpenses(transactions, prevDate)

    const currentNet = currentMonthIncome - currentMonthExpenses
    const prevNet = prevIncome - prevExpenses

    if (prevNet === 0) return currentNet > 0 ? 100 : 0
    return Math.round(((currentNet - prevNet) / Math.abs(prevNet)) * 100)
  }, [transactions, period])

  /* ---- Colors ---- */
  const INCOME_COLOR = '#10b981'
  const EXPENSE_COLOR = '#ef4444'
  const SAVINGS_COLOR = '#f59e0b'

  const savingsRateColor = useMemo(() => {
    if (savingsRate > 30) return '#10b981'
    if (savingsRate > 10) return '#f59e0b'
    return '#ef4444'
  }, [savingsRate])

  /* ---- Skeleton before hydration ---- */
  if (!hydrated) {
    return (
      <div className="space-y-6">
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <Skeleton className="h-4 w-16" />
              <Skeleton className="h-9 w-80" />
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <Skeleton className="h-5 w-44" />
          </CardHeader>
          <CardContent>
            <Skeleton className="h-[300px] w-full" />
          </CardContent>
        </Card>
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader className="pb-2">
              <Skeleton className="h-5 w-44" />
            </CardHeader>
            <CardContent>
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="space-y-1.5 mb-3">
                  <Skeleton className="h-4 w-full" />
                  <Skeleton className="h-2 w-full rounded-full" />
                </div>
              ))}
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <Skeleton className="h-5 w-36" />
            </CardHeader>
            <CardContent>
              <Skeleton className="h-[220px] w-full" />
            </CardContent>
          </Card>
        </div>
        <Card>
          <CardHeader className="pb-2">
            <Skeleton className="h-5 w-48" />
          </CardHeader>
          <CardContent>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="rounded-xl border border-border/50 bg-muted/20 p-4 space-y-2">
                  <Skeleton className="h-4 w-28" />
                  <Skeleton className="h-6 w-20" />
                  <Skeleton className="h-3 w-36" />
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>
    )
  }

  /* ---- Render ---- */
  return (
    <motion.div
      className="space-y-6"
      variants={containerVariants}
      initial="hidden"
      animate="visible"
    >


      {/* ─────────── Income vs Expenses Bar Chart ─────────── */}
      <motion.div variants={cardVariants}>
        <Card className="border-t-2 border-t-blue-500">
          <CardHeader className="pb-2">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <BarChart3 className="size-4.5 text-muted-foreground" />
                <CardTitle className="text-base">Доходы vs Расходы</CardTitle>
              </div>
              <div className="flex items-center gap-4 text-xs text-muted-foreground">
                <span className="flex items-center gap-1.5">
                  <span className="size-2.5 rounded-full" style={{ backgroundColor: INCOME_COLOR }} />
                  Доходы
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="size-2.5 rounded-full" style={{ backgroundColor: EXPENSE_COLOR }} />
                  Расходы
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="size-2.5 rounded-sm" style={{ backgroundColor: SAVINGS_COLOR }} />
                  Баланс
                </span>
              </div>
            </div>
          </CardHeader>
          <CardContent className="pt-0">
            {chartData.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
                <BarChart3 className="size-10 mb-2 opacity-40" />
                <p className="text-sm">Нет данных за этот период</p>
              </div>
            ) : (
              <div className="h-[200px] sm:h-[300px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart
                    data={chartData}
                    margin={{ top: 8, right: 8, left: -12, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient id="barIncomeGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={INCOME_COLOR} stopOpacity={0.9} />
                        <stop offset="100%" stopColor={INCOME_COLOR} stopOpacity={0.6} />
                      </linearGradient>
                      <linearGradient id="barExpenseGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={EXPENSE_COLOR} stopOpacity={0.9} />
                        <stop offset="100%" stopColor={EXPENSE_COLOR} stopOpacity={0.6} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid
                      strokeDasharray="3 6"
                      stroke={gridStroke}
                      vertical={false}
                    />
                    <XAxis
                      dataKey="month"
                      tick={{ fill: axisTickFill, fontSize: isDailyView ? 9 : 12 }}
                      axisLine={false}
                      tickLine={false}
                      interval={isDailyView ? Math.max(0, Math.floor(chartData.length / 10) - 1) : 0}
                    />
                    <YAxis
                      yAxisId="amount"
                      domain={[0, 'auto']}
                      tick={{ fill: axisTickFill, fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={(v: number) =>
                        v >= 1000 ? `${Math.round(v / 1000)}к` : String(v)
                      }
                    />
                    <YAxis
                      yAxisId="balance"
                      orientation="right"
                      domain={['auto', 'auto']}
                      tick={{ fill: axisTickFill, fontSize: 9 }}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={(v: number) => v >= 1000 ? `${Math.round(v / 1000)}к` : String(v)}
                      width={40}
                    />
                    <Tooltip content={<BarChartTooltip />} />
                    <Bar
                      yAxisId="amount"
                      dataKey="income"
                      fill="url(#barIncomeGrad)"
                      radius={isDailyView ? [2, 2, 0, 0] : [4, 4, 0, 0]}
                      maxBarSize={isDailyView ? 12 : 40}
                      name="income"
                      isAnimationActive={true}
                      animationBegin={0}
                      animationDuration={1200}
                      animationEasing="ease-out"
                    />
                    <Bar
                      yAxisId="amount"
                      dataKey="expense"
                      fill="url(#barExpenseGrad)"
                      radius={isDailyView ? [2, 2, 0, 0] : [4, 4, 0, 0]}
                      maxBarSize={isDailyView ? 12 : 40}
                      name="expense"
                      isAnimationActive={true}
                      animationBegin={200}
                      animationDuration={1200}
                      animationEasing="ease-out"
                    />
                    <Line
                      yAxisId="balance"
                      type="monotone"
                      dataKey="balance"
                      stroke={SAVINGS_COLOR}
                      strokeWidth={isDailyView ? 1.5 : 2.5}
                      dot={isDailyView ? false : { r: 4, fill: SAVINGS_COLOR, strokeWidth: 0 }}
                      activeDot={{ r: isDailyView ? 3 : 6, fill: SAVINGS_COLOR, strokeWidth: 2, stroke: isDark ? '#0a0a0a' : '#fff' }}
                      name="balance"
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>
      </motion.div>

      {/* ─────────── Expense Breakdown + Income Breakdown — Side-by-Side ─────────── */}
      <div className="grid gap-4 lg:grid-cols-2 items-stretch">
        {/* Expense Breakdown — Scrollable list with donut chart */}
        <motion.div variants={cardVariants}>
          <Card className="h-full border-t-2 border-t-red-500 flex flex-col">
            <CardHeader className="pb-1.5 shrink-0">
              <div className="flex items-center gap-2">
                <BarChart3 className="size-4 text-muted-foreground" />
                <CardTitle className="text-sm">Расходы по категориям</CardTitle>
                {expenseCategoryTotals.length > 0 && (
                  <span className="ml-auto text-[10px] text-muted-foreground tabular-nums">
                    {formatCurrency(totalExpenses, true)}
                  </span>
                )}
              </div>
            </CardHeader>
            <CardContent className="pt-0 flex-1 min-h-0 flex flex-col">
              {expenseCategoryTotals.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-8 text-muted-foreground">
                  <TrendingDown className="size-8 mb-1.5 opacity-40" />
                  <p className="text-xs">Нет расходов</p>
                </div>
              ) : (
                <div className="flex gap-4 items-start min-h-0 flex-1">
                  {/* Donut chart for expenses */}
                  <div className="shrink-0">
                    <DonutChart
                      segments={expenseCategoryTotals.map((cat) => ({
                        id: cat.categoryId,
                        label: cat.categoryName,
                        value: cat.amount,
                        color: cat.color,
                        percentage: cat.percentage,
                      }))}
                      centerLabel="Расходы"
                      centerValue={formatCurrency(totalExpenses, true)}
                      size={160}
                      ringThickness={24}
                      gapAngle={2}
                      hoverPushOut={6}
                      activeIndex={activeExpenseCategoryIndex}
                      onSegmentHover={setActiveExpenseCategoryIndex}
                      formatValueFn={(v) => formatCurrency(v, true)}
                    />
                  </div>

                  {/* Scrollable category list */}
                  <div className="flex-1 min-w-0 max-h-[280px] overflow-y-auto pr-1" style={{ scrollbarWidth: 'none' }}>
                    <div className="space-y-1.5">
                      {expenseCategoryTotals.map((cat, idx) => (
                        <motion.div
                          key={cat.categoryId}
                          initial={{ opacity: 0, x: -12 }}
                          animate={{ opacity: 1, x: 0 }}
                          transition={{ delay: idx * 0.03, type: 'spring' as const, stiffness: 300, damping: 26 }}
                          className="group rounded-md px-1.5 py-1 transition-colors cursor-default"
                          style={{
                            backgroundColor: activeExpenseCategoryIndex === idx ? `${cat.color}10` : 'transparent',
                          }}
                          onMouseEnter={() => setActiveExpenseCategoryIndex(idx)}
                          onMouseLeave={() => setActiveExpenseCategoryIndex(null)}
                        >
                          <div className="flex items-center gap-2">
                            {/* Category dot */}
                            <span
                              className="size-2 shrink-0 rounded-full transition-transform duration-200"
                              style={{
                                backgroundColor: cat.color,
                                transform: activeExpenseCategoryIndex === idx ? 'scale(1.5)' : 'scale(1)',
                              }}
                            />
                            {/* Name */}
                            <span
                              className="truncate text-xs font-medium transition-colors duration-200"
                              style={{ color: activeExpenseCategoryIndex === idx ? cat.color : undefined }}
                            >
                              {cat.categoryName}
                            </span>
                            {/* Percentage badge */}
                            <span className="shrink-0 text-[10px] tabular-nums text-muted-foreground">
                              {cat.percentage}%
                            </span>
                            {/* Amount */}
                            <span className="ml-auto shrink-0 text-xs font-semibold tabular-nums">
                              {formatCurrency(cat.amount, true)}
                            </span>
                          </div>
                          {/* Thin mini progress bar */}
                          <div className="mt-0.5 h-1 w-full rounded-full bg-muted/30 overflow-hidden">
                            <motion.div
                              className="h-full rounded-full"
                              style={{ backgroundColor: cat.color }}
                              initial={{ width: 0 }}
                              animate={{ width: `${cat.percentage}%` }}
                              transition={{ duration: 0.6, delay: idx * 0.03, ease: 'easeOut' }}
                            />
                          </div>
                        </motion.div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </motion.div>

        {/* Income Breakdown — Donut chart + scrollable legend */}
        <motion.div variants={cardVariants}>
          <Card className="h-full border-t-2 border-t-emerald-500 flex flex-col">
            <CardHeader className="pb-1.5 shrink-0">
              <div className="flex items-center gap-2">
                <PieChartIcon className="size-4 text-muted-foreground" />
                <CardTitle className="text-sm">Источники доходов</CardTitle>
                {incomeCategoryTotals.length > 0 && (
                  <span className="ml-auto text-[10px] text-muted-foreground tabular-nums">
                    {formatCurrency(totalIncome, true)}
                  </span>
                )}
              </div>
            </CardHeader>
            <CardContent className="pt-0 flex-1 min-h-0 flex flex-col">
              {incomeCategoryTotals.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-8 text-muted-foreground">
                  <TrendingUp className="size-8 mb-1.5 opacity-40" />
                  <p className="text-xs">Нет доходов</p>
                </div>
              ) : (
                <div className="flex gap-4 items-start min-h-0 flex-1">
                  {/* Donut chart for income */}
                  <div className="shrink-0">
                    <DonutChart
                      segments={incomeCategoryTotals.map((cat) => ({
                        id: cat.categoryId,
                        label: cat.categoryName,
                        value: cat.amount,
                        color: cat.color,
                        percentage: cat.percentage,
                      }))}
                      centerLabel="Доходы"
                      centerValue={formatCurrency(totalIncome, true)}
                      size={160}
                      ringThickness={24}
                      gapAngle={2}
                      hoverPushOut={6}
                      activeIndex={activeIncomeCategoryIndex}
                      onSegmentHover={setActiveIncomeCategoryIndex}
                      formatValueFn={(v) => formatCurrency(v, true)}
                    />
                  </div>

                  {/* Scrollable category list */}
                  <div className="flex-1 min-w-0 max-h-[280px] overflow-y-auto pr-1" style={{ scrollbarWidth: 'none' }}>
                    <div className="space-y-1">
                      {incomeCategoryTotals.map((cat, idx) => (
                        <div
                          key={cat.categoryId}
                          className="flex items-center gap-1.5 rounded px-1 py-0.5 transition-colors cursor-default"
                          style={{
                            backgroundColor: activeIncomeCategoryIndex === idx ? `${cat.color}10` : 'transparent',
                          }}
                          onMouseEnter={() => setActiveIncomeCategoryIndex(idx)}
                          onMouseLeave={() => setActiveIncomeCategoryIndex(null)}
                        >
                          <span
                            className="inline-block size-2 shrink-0 rounded-full transition-transform duration-200"
                            style={{
                              backgroundColor: cat.color,
                              transform: activeIncomeCategoryIndex === idx ? 'scale(1.3)' : 'scale(1)',
                            }}
                          />
                          <span
                            className="truncate text-xs transition-colors duration-200"
                            style={{ color: activeIncomeCategoryIndex === idx ? cat.color : undefined }}
                          >
                            {cat.categoryName}
                          </span>
                          <span className="ml-auto shrink-0 text-[10px] text-muted-foreground tabular-nums">
                            {cat.percentage}%
                          </span>
                          <span className="shrink-0 text-xs font-medium tabular-nums">
                            {formatCurrency(cat.amount, true)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </motion.div>
      </div>

      {/* ─────────── Spending Trends + Top Expenses ─────────── */}
      <div className="grid gap-6 lg:grid-cols-2 items-stretch">
        {/* Spending Trends Area Chart */}
        <motion.div variants={cardVariants}>
          <Card className="h-full border-t-2 border-t-amber-500">
            <CardHeader className="pb-2">
              <div className="flex items-center gap-2">
                <Activity className="size-4.5 text-muted-foreground" />
                <CardTitle className="text-base">Динамика расходов</CardTitle>
              </div>
            </CardHeader>
            <CardContent className="pt-0">
              {areaChartData.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
                  <Activity className="size-10 mb-2 opacity-40" />
                  <p className="text-sm">Нет данных за этот период</p>
                </div>
              ) : (
                <div className="h-[200px] sm:h-[260px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart
                      data={areaChartData}
                      margin={{ top: 8, right: 8, left: -12, bottom: 0 }}
                    >
                      <defs>
                        <linearGradient id="spendGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor={EXPENSE_COLOR} stopOpacity={isDark ? 0.35 : 0.3} />
                          <stop offset="100%" stopColor={EXPENSE_COLOR} stopOpacity={0.02} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid
                        strokeDasharray="3 6"
                        stroke={gridStroke}
                        vertical={false}
                      />
                      <XAxis
                        dataKey="label"
                        tick={{ fill: axisTickFill, fontSize: 10 }}
                        axisLine={false}
                        tickLine={false}
                        interval={Math.max(0, Math.floor(areaChartData.length / 8) - 1)}
                      />
                      <YAxis
                        tick={{ fill: axisTickFill, fontSize: 11 }}
                        axisLine={false}
                        tickLine={false}
                        tickFormatter={(v: number) =>
                          v >= 1000 ? `${Math.round(v / 1000)}к` : String(v)
                        }
                      />
                      <Tooltip content={<AreaChartTooltip />} />
                      <Area
                        type="monotone"
                        dataKey="amount"
                        stroke={EXPENSE_COLOR}
                        strokeWidth={2}
                        fill="url(#spendGrad)"
                        name="amount"
                      />
                      <Line
                        type="monotone"
                        dataKey="movingAvg"
                        stroke={SAVINGS_COLOR}
                        strokeWidth={2}
                        strokeDasharray="6 3"
                        dot={false}
                        name="movingAvg"
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              )}
            </CardContent>
          </Card>
        </motion.div>

        {/* Top Expenses List */}
        <motion.div variants={cardVariants}>
          <Card className="h-full border-t-2 border-t-purple-500">
            <CardHeader className="pb-2">
              <div className="flex items-center gap-2">
                <Trophy className="size-4.5 text-muted-foreground" />
                <CardTitle className="text-base">Крупнейшие расходы</CardTitle>
              </div>
            </CardHeader>
            <CardContent className="pt-0">
              {topExpenses.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
                  <Trophy className="size-10 mb-2 opacity-40" />
                  <p className="text-sm">Нет расходов за этот период</p>
                </div>
              ) : (
                <ul className="divide-y divide-border/50">
                  {topExpenses.map((txn, idx) => {
                    const cat = categories.find((c) => c.id === txn.categoryId)
                    const catColor = cat?.color || '#64748b'
                    const catName = cat?.name || 'Без категории'

                    return (
                      <motion.li
                        key={txn.id}
                        initial={{ opacity: 0, x: -10 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ delay: idx * 0.06, type: 'spring' as const, stiffness: 260, damping: 24 }}
                        className="flex items-center gap-3 py-2 first:pt-0 last:pb-0"
                      >
                        {/* Rank badge */}
                        <div
                          className="flex size-8 shrink-0 items-center justify-center rounded-lg text-xs font-bold"
                          style={{ backgroundColor: `${catColor}18`, color: catColor }}
                        >
                          {idx + 1}
                        </div>

                        {/* Details */}
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium">{txn.description}</p>
                          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                            <span>{formatDate(txn.date)}</span>
                            <span className="text-border">·</span>
                            <Badge
                              variant="secondary"
                              className="px-1.5 py-0 text-[10px] font-normal"
                            >
                              <span
                                className="mr-1 inline-block size-1.5 rounded-full"
                                style={{ backgroundColor: catColor }}
                              />
                              {catName}
                            </Badge>
                          </div>
                        </div>

                        {/* Amount */}
                        <span className={`shrink-0 text-sm font-bold tabular-nums ${formatTransactionAmount('expense', txn.amount).colorClass}`}>
                          {formatTransactionAmount('expense', txn.amount).display}
                        </span>
                      </motion.li>
                    )
                  })}
                </ul>
              )}
            </CardContent>
          </Card>
        </motion.div>
      </div>

      {/* ─────────── Financial Health Indicators ─────────── */}
      <motion.div variants={cardVariants}>
        <Card className="border-t-2 border-t-teal-500">
          <CardHeader className="pb-2">
            <div className="flex items-center gap-2">
              <HeartPulse className="size-4.5 text-muted-foreground" />
              <CardTitle className="text-base">Финансовое здоровье</CardTitle>
            </div>
          </CardHeader>
          <CardContent className="pt-0">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {/* Savings Rate */}
              <div className="rounded-xl border border-border/50 bg-muted/20 p-4 space-y-2">
                <div className="flex items-center gap-2">
                  <div
                    className="flex size-8 items-center justify-center rounded-lg"
                    style={{ backgroundColor: `${savingsRateColor}18` }}
                  >
                    <span style={{ color: savingsRateColor }}>
                      <PiggyBank className="size-4" />
                    </span>
                  </div>
                  <span className="text-xs font-medium text-muted-foreground">Норма сбережений</span>
                </div>
                <div className="text-lg font-bold tracking-tight" style={{ color: savingsRateColor }}>
                  {savingsRate}%
                </div>
                <div className="text-xs text-muted-foreground">
                  {formatCurrency(netSavings, true)}
                  <span className="mx-1">·</span>
                  От доходов
                </div>
                <div className="mt-1 h-2 w-full rounded-full bg-muted/40 overflow-hidden">
                  <motion.div
                    className="h-full rounded-full"
                    style={{ backgroundColor: savingsRateColor }}
                    initial={{ width: 0 }}
                    animate={{ width: `${Math.max(0, Math.min(100, savingsRate))}%` }}
                    transition={{ duration: 0.8, ease: 'easeOut' }}
                  />
                </div>
                <div className="flex justify-between text-[9px] text-muted-foreground">
                  <span>0%</span>
                  <span style={{ color: '#ef4444' }}>10%</span>
                  <span style={{ color: '#f59e0b' }}>30%</span>
                  <span style={{ color: '#10b981' }}>100%</span>
                </div>
              </div>

              {/* Largest Expense Category */}
              <div className="rounded-xl border border-border/50 bg-muted/20 p-4 space-y-2">
                <div className="flex items-center gap-2">
                  <div
                    className="flex size-8 items-center justify-center rounded-lg"
                    style={{ backgroundColor: `${largestExpenseCategory?.color || '#64748b'}18` }}
                  >
                    <span style={{ color: largestExpenseCategory?.color || '#64748b' }}>
                      <AlertCircle className="size-4" />
                    </span>
                  </div>
                  <span className="text-xs font-medium text-muted-foreground">Крупнейшая категория</span>
                </div>
                <div
                  className="text-lg font-bold tracking-tight truncate"
                  style={{ color: largestExpenseCategory?.color || '#64748b' }}
                >
                  {largestExpenseCategory?.categoryName || '—'}
                </div>
                <div className="text-xs text-muted-foreground">
                  {largestExpenseCategory
                    ? `${formatCurrency(largestExpenseCategory.amount, true)} · ${largestExpenseCategory.percentage}% расходов`
                    : 'Нет данных'}
                </div>
              </div>

              {/* Average Daily Spend */}
              <div className="rounded-xl border border-border/50 bg-muted/20 p-4 space-y-2">
                <div className="flex items-center gap-2">
                  <div
                    className="flex size-8 items-center justify-center rounded-lg"
                    style={{ backgroundColor: '#f9731618' }}
                  >
                    <span style={{ color: '#f97316' }}>
                      <CalendarDays className="size-4" />
                    </span>
                  </div>
                  <span className="text-xs font-medium text-muted-foreground">Средний расход / день</span>
                </div>
                <div className="text-lg font-bold tracking-tight" style={{ color: '#f97316' }}>
                  {formatCurrency(averageDailySpend, true)}
                </div>
                <div className="text-xs text-muted-foreground">
                  Всего {formatCurrency(totalExpenses, true)}
                  <span className="mx-1">·</span>
                  За период
                </div>
              </div>

              {/* Month-over-Month Change */}
              <div className="rounded-xl border border-border/50 bg-muted/20 p-4 space-y-2">
                <div className="flex items-center gap-2">
                  <div
                    className="flex size-8 items-center justify-center rounded-lg"
                    style={{ backgroundColor: momChange >= 0 ? '#10b98118' : '#ef444418' }}
                  >
                    <span style={{ color: momChange >= 0 ? '#10b981' : '#ef4444' }}>
                      {momChange >= 0 ? <TrendingUp className="size-4" /> : <TrendingDown className="size-4" />}
                    </span>
                  </div>
                  <span className="text-xs font-medium text-muted-foreground">Изменение за месяц</span>
                </div>
                <div
                  className="text-lg font-bold tracking-tight"
                  style={{ color: momChange >= 0 ? '#10b981' : '#ef4444' }}
                >
                  {momChange >= 0 ? '+' : ''}{momChange}%
                </div>
                <div className="text-xs text-muted-foreground">
                  Чистые сбережения
                  <span className="mx-1">·</span>
                  vs прошлый месяц
                </div>
                <div className="mt-1.5 flex items-center gap-1">
                  {momChange >= 0 ? (
                    <span style={{ color: '#10b981' }}>
                      <ArrowUpRight className="size-3.5" />
                    </span>
                  ) : momChange < 0 ? (
                    <span style={{ color: '#ef4444' }}>
                      <ArrowDownRight className="size-3.5" />
                    </span>
                  ) : (
                    <Minus className="size-3.5 text-muted-foreground" />
                  )}
                  <span
                    className="text-xs font-medium"
                    style={{ color: momChange >= 0 ? '#10b981' : '#ef4444' }}
                  >
                    {momChange >= 0 ? 'Рост' : 'Снижение'} сбережений
                  </span>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      </motion.div>
    </motion.div>
  )
}
