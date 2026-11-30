'use client'

import React, { useState, useMemo, useCallback, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { motion, AnimatePresence } from 'framer-motion'
import { format } from 'date-fns'
import { ru } from 'date-fns/locale'

import {
  Target,
  Plus,
  Pencil,
  Trash2,
  AlertTriangle,
  TrendingDown,
  Search,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react'

import { cn } from '@/lib/utils'
import { useFinanceStore } from '@/lib/finance/store'
import {
  formatCurrency,
  getExpensesByCategoryForMonth,
  getCategoryName,
  getCategoryColor,
} from '@/lib/finance/utils'
import { Budget } from '@/lib/finance/types'
import { useHydrated } from '@/hooks/use-hydrated'

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog'
import {
  Select,
  SelectTrigger,
  SelectContent,
  SelectItem,
  SelectValue,
} from '@/components/ui/select'
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
  AlertDialogAction,
} from '@/components/ui/alert-dialog'

import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'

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
/*  Sort options                                                        */
/* ------------------------------------------------------------------ */
type SortOption = 'amount-desc' | 'spent-desc' | 'remaining-asc'

/* ------------------------------------------------------------------ */
/*  Helpers                                                             */
/* ------------------------------------------------------------------ */
function getProgressColor(percentage: number): string {
  if (percentage >= 90) return '#ef4444'
  if (percentage >= 70) return '#f59e0b'
  return '#10b981'
}

function getProgressLabel(percentage: number): string {
  if (percentage >= 100) return 'Превышен!'
  if (percentage >= 90) return 'Почти лимит'
  if (percentage >= 70) return 'Внимание'
  return 'В норме'
}

const RU_MONTHS_FULL = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь']

/* ------------------------------------------------------------------ */
/*  Budget Form Dialog                                                  */
/* ------------------------------------------------------------------ */
function BudgetFormDialog({
  open,
  onOpenChange,
  editingBudget,
  month,
  existingBudgets,
  categories,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  editingBudget: Budget | null
  month: string
  existingBudgets: Budget[]
  categories: { id: string; name: string; color: string }[]
}) {
  const { addBudget, updateBudget } = useFinanceStore()
  const [categoryId, setCategoryId] = useState('')
  const [amount, setAmount] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})

  // Available categories (expense categories without a budget for this month, unless editing)
  const availableCategories = useMemo(() => {
    const usedIds = existingBudgets
      .filter((b) => b.month === month && b.id !== editingBudget?.id)
      .map((b) => b.categoryId)
    return categories.filter((c) => !usedIds.includes(c.id))
  }, [categories, existingBudgets, month, editingBudget])

  React.useEffect(() => {
    if (open) {
      if (editingBudget) {
        setCategoryId(editingBudget.categoryId)
        setAmount(String(editingBudget.amount))
      } else {
        setCategoryId('')
        setAmount('')
      }
      setErrors({})
    }
  }, [open, editingBudget])

  const validate = useCallback((): boolean => {
    const newErrors: Record<string, string> = {}
    if (!categoryId) newErrors.categoryId = 'Выберите категорию'
    if (!amount || Number(amount) <= 0) newErrors.amount = 'Сумма должна быть больше 0'
    setErrors(newErrors)
    return Object.keys(newErrors).length === 0
  }, [categoryId, amount])

  const handleSubmit = useCallback(() => {
    if (!validate()) return

    const budgetData = {
      categoryId,
      amount: Number(amount),
      month,
    }

    if (editingBudget) {
      updateBudget(editingBudget.id, budgetData)
    } else {
      addBudget(budgetData)
    }

    onOpenChange(false)
  }, [categoryId, amount, month, editingBudget, validate, addBudget, updateBudget, onOpenChange])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {editingBudget ? 'Редактировать бюджет' : 'Новый бюджет'}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {/* Category */}
          <div className="space-y-2">
            <Label>Категория</Label>
            <Select
              value={categoryId}
              onValueChange={setCategoryId}
            >
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Выберите категорию" />
              </SelectTrigger>
              <SelectContent>
                {availableCategories.map((cat) => (
                  <SelectItem key={cat.id} value={cat.id}>
                    <span className="flex items-center gap-2">
                      <span
                        className="inline-block size-2.5 rounded-full"
                        style={{ backgroundColor: cat.color }}
                      />
                      {cat.name}
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {errors.categoryId && (
              <p className="text-xs text-destructive">{errors.categoryId}</p>
            )}
          </div>

          {/* Amount */}
          <div className="space-y-2">
            <Label>Месячный лимит</Label>
            <div className="relative">
              <Input
                type="number"
                min="0"
                step="1000"
                placeholder="0"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="pr-8"
              />
              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
                ₽
              </span>
            </div>
            {errors.amount && (
              <p className="text-xs text-destructive">{errors.amount}</p>
            )}
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Отмена
          </Button>
          <Button onClick={handleSubmit}>
            {editingBudget ? 'Сохранить' : 'Добавить'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/* ------------------------------------------------------------------ */
/*  Budget Item Card                                                    */
/* ------------------------------------------------------------------ */
function BudgetItemCard({
  budget,
  spent,
  categoryName,
  categoryColor,
  index,
  onEdit,
  onDelete,
}: {
  budget: Budget
  spent: number
  categoryName: string
  categoryColor: string
  index: number
  onEdit: (budget: Budget) => void
  onDelete: (budget: Budget) => void
}) {
  const remaining = budget.amount - spent
  const percentage = budget.amount > 0 ? Math.round((spent / budget.amount) * 100) : 0
  const isOverBudget = spent > budget.amount
  const progressColor = getProgressColor(percentage)

  return (
    <motion.div
      variants={cardVariants}
      className="group"
    >
      <Card className={`relative overflow-hidden transition-all hover:shadow-md ${isOverBudget ? 'border-red-500/30' : ''}`}>
        {/* Subtle gradient */}
        <div
          className="absolute inset-0 opacity-[0.04] pointer-events-none"
          style={{
            background: `linear-gradient(135deg, ${categoryColor} 0%, transparent 50%)`,
          }}
        />

        <CardContent className="relative p-4 sm:p-5">
          <div className="flex items-start justify-between gap-3">
            {/* Category info */}
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <div
                className="flex size-10 shrink-0 items-center justify-center rounded-xl"
                style={{ backgroundColor: `${categoryColor}18` }}
              >
                <span style={{ color: categoryColor }}>
                  <Target className="size-4.5" />
                </span>
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold truncate">{categoryName}</p>
                <div className="flex items-center gap-2 mt-0.5 text-xs text-muted-foreground">
                  <span>Бюджет: {formatCurrency(budget.amount)}</span>
                  <span className="text-border">·</span>
                  <span>
                    Потрачено: <span className="font-medium" style={{ color: progressColor }}>{formatCurrency(spent)}</span>
                  </span>
                </div>
              </div>
            </div>

            {/* Actions */}
            <div className="flex items-center gap-0.5 shrink-0 opacity-0 transition-opacity group-hover:opacity-100">
              <Button
                variant="ghost"
                size="icon"
                className="size-7 text-muted-foreground hover:text-foreground"
                onClick={() => onEdit(budget)}
              >
                <Pencil className="size-3.5" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="size-7 text-muted-foreground hover:text-destructive"
                onClick={() => onDelete(budget)}
              >
                <Trash2 className="size-3.5" />
              </Button>
            </div>
          </div>

          {/* Progress bar */}
          <div className="mt-3 space-y-1.5">
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <div className="h-2.5 w-full rounded-full bg-muted/40 overflow-hidden cursor-default">
                    <motion.div
                      className={`h-full rounded-full ${percentage >= 90 ? 'budget-stripe-danger' : ''} ${percentage >= 100 ? 'budget-over-limit' : ''}`}
                      style={{ backgroundColor: progressColor }}
                      initial={{ width: 0 }}
                      animate={{ width: `${Math.min(percentage, 100)}%` }}
                      transition={{ duration: 0.8, delay: index * 0.05, ease: 'easeOut' }}
                    />
                  </div>
                </TooltipTrigger>
                <TooltipContent side="top" className="text-xs">
                  Потрачено {formatCurrency(spent)} из {formatCurrency(budget.amount)} · {percentage}%
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
            <div className="flex items-center justify-between text-xs">
              <div className="flex items-center gap-1.5">
                <span
                  className="font-medium"
                  style={{ color: progressColor }}
                >
                  {percentage}%
                </span>
                <span className="text-muted-foreground">
                  · {getProgressLabel(percentage)}
                </span>
                {isOverBudget && (
                  <span className="flex items-center gap-0.5 text-red-500 font-medium">
                    <AlertTriangle className="size-3" />
                    +{formatCurrency(spent - budget.amount)}
                  </span>
                )}
              </div>
              <span className={`font-medium ${remaining >= 0 ? 'text-emerald-600' : 'text-red-500'}`}>
                {remaining >= 0 ? `Осталось ${formatCurrency(remaining)}` : `Перерасход ${formatCurrency(Math.abs(remaining))}`}
              </span>
            </div>
          </div>
        </CardContent>
      </Card>
    </motion.div>
  )
}

/* ------------------------------------------------------------------ */
/*  Skeleton Loading                                                    */
/* ------------------------------------------------------------------ */
function BudgetSkeleton() {
  return (
    <div className="space-y-6">
      {/* Summary cards skeleton */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Card key={i}>
            <CardContent className="p-5">
              <Skeleton className="h-3 w-20 mb-3" />
              <Skeleton className="h-7 w-28 mb-2" />
              <Skeleton className="h-2 w-full" />
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Budget items skeleton */}
      <Card>
        <CardHeader>
          <Skeleton className="h-5 w-40" />
        </CardHeader>
        <CardContent className="space-y-4">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="space-y-2">
              <div className="flex items-center gap-3">
                <Skeleton className="size-10 rounded-xl" />
                <div className="flex-1 space-y-1.5">
                  <Skeleton className="h-4 w-32" />
                  <Skeleton className="h-3 w-48" />
                </div>
              </div>
              <Skeleton className="h-2.5 w-full rounded-full" />
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/*  Main Budgets Tab                                                    */
/* ------------------------------------------------------------------ */
export function BudgetsTab() {
  const hydrated = useHydrated()
  const { transactions, categories, budgets, addBudget, updateBudget, deleteBudget } = useFinanceStore()

  /* ---- Month state ---- */
  const [selectedMonth, setSelectedMonth] = useState(() => format(new Date(), 'yyyy-MM'))
  const [calendarOpen, setCalendarOpen] = useState(false)
  const calendarRef = useRef<HTMLDivElement>(null)
  const monthBtnRef = useRef<HTMLButtonElement>(null)

  /* ---- Data for selected month ---- */
  const expensesByCategory = useMemo(
    () => getExpensesByCategoryForMonth(transactions, categories, selectedMonth),
    [transactions, categories, selectedMonth]
  )

  const monthBudgets = useMemo(
    () => budgets.filter((b) => b.month === selectedMonth),
    [budgets, selectedMonth]
  )

  const totalBudget = useMemo(
    () => monthBudgets.reduce((sum, b) => sum + b.amount, 0),
    [monthBudgets]
  )

  const totalSpent = useMemo(
    () => monthBudgets.reduce((sum, b) => sum + (expensesByCategory.get(b.categoryId) || 0), 0),
    [monthBudgets, expensesByCategory]
  )

  const totalRemaining = totalBudget - totalSpent
  const utilizationPct = totalBudget > 0 ? Math.round((totalSpent / totalBudget) * 100) : 0

  /* ---- Month navigation helpers ---- */
  const prevMonth = useCallback(() => {
    setSelectedMonth((prev) => {
      const [y, m] = prev.split('-').map(Number)
      const date = new Date(y, m - 2, 1) // m-2 because months are 0-indexed and we want previous
      return format(date, 'yyyy-MM')
    })
  }, [])

  const nextMonth = useCallback(() => {
    setSelectedMonth((prev) => {
      const [y, m] = prev.split('-').map(Number)
      const date = new Date(y, m, 1) // m because months are 0-indexed and we want next
      return format(date, 'yyyy-MM')
    })
  }, [])

  /* ---- Get display label for selected month ---- */
  const selectedMonthLabel = useMemo(() => {
    const [y, m] = selectedMonth.split('-').map(Number)
    const date = new Date(y, m - 1, 1)
    const label = format(date, 'LLLL yyyy', { locale: ru })
    return label.charAt(0).toUpperCase() + label.slice(1)
  }, [selectedMonth])

  /* ---- Close calendar on outside click ---- */
  useEffect(() => {
    if (!calendarOpen) return
    const handler = (e: MouseEvent) => {
      if (calendarRef.current && !calendarRef.current.contains(e.target as Node)) {
        setCalendarOpen(false)
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [calendarOpen])

  /* ---- Calendar year — derived from selectedMonth, or independently navigable ---- */
  const [calendarYearRaw, setCalendarYearRaw] = useState(() => parseInt(format(new Date(), 'yyyy-MM').split('-')[0]))
  const calendarYear = calendarOpen ? calendarYearRaw : parseInt(selectedMonth.split('-')[0])

  /* ---- Budgeted months indicator ---- */
  const budgetedMonths = useMemo(() => new Set(budgets.map((b) => b.month)), [budgets])

  /* ---- Dispatch budget utilization to status bar ---- */
  useEffect(() => {
    if (!hydrated) return

    const progressColor = utilizationPct >= 90 ? '#ef4444' : utilizationPct >= 70 ? '#f59e0b' : '#10b981'
    const content = (
      <>
        {/* Budget utilization data (left side, before month selector) */}
        {monthBudgets.length > 0 && (
          <>
            <div className="flex items-center gap-1.5">
              <div className="h-1.5 w-16 rounded-full bg-muted/60 overflow-hidden">
                <div
                  className="h-full rounded-full transition-all duration-500"
                  style={{ width: `${Math.min(utilizationPct, 100)}%`, backgroundColor: progressColor }}
                />
              </div>
              <span className="text-xs font-semibold tabular-nums" style={{ color: progressColor }}>
                {utilizationPct}%
              </span>
            </div>
            <span className="text-border/50 hidden sm:inline">·</span>
            <span className="text-xs text-muted-foreground hidden sm:inline tabular-nums whitespace-nowrap">
              {formatCurrency(totalSpent)} / {formatCurrency(totalBudget)}
            </span>
            <span className="text-border/50">·</span>
          </>
        )}

        {/* Month navigator (right of data, left of notifications) */}
        <div className="flex items-center gap-1">
          <button
            onClick={prevMonth}
            className="flex size-6 items-center justify-center rounded-md text-muted-foreground hover:text-foreground hover:bg-accent/50 transition-colors"
          >
            <ChevronLeft className="size-4" />
          </button>
          <button
            ref={monthBtnRef}
            onClick={() => {
              if (!calendarOpen) {
                // Sync calendar year to current selected month before opening
                setCalendarYearRaw(parseInt(selectedMonth.split('-')[0]))
              }
              setCalendarOpen(!calendarOpen)
            }}
            className="text-sm font-semibold tabular-nums min-w-[120px] text-center hover:text-primary transition-colors rounded-md px-2 py-1 hover:bg-primary/10 whitespace-nowrap"
          >
            {selectedMonthLabel}
          </button>
          <button
            onClick={nextMonth}
            className="flex size-6 items-center justify-center rounded-md text-muted-foreground hover:text-foreground hover:bg-accent/50 transition-colors"
          >
            <ChevronRight className="size-4" />
          </button>
        </div>
      </>
    )

    window.dispatchEvent(new CustomEvent('finflow-status-content', { detail: { content } }))
  }, [hydrated, selectedMonth, selectedMonthLabel, prevMonth, nextMonth, monthBudgets.length, utilizationPct, totalSpent, totalBudget, calendarOpen])

  /* ---- Clear status content on unmount ---- */
  useEffect(() => {
    return () => {
      window.dispatchEvent(new CustomEvent('finflow-status-content', { detail: { content: null } }))
    }
  }, [])

  /* ---- Unbudgeted categories ---- */
  const expenseCategories = useMemo(
    () => categories.filter((c) => c.type === 'expense'),
    [categories]
  )

  const unbudgetedCategories = useMemo(
    () => expenseCategories.filter(
      (c) => !monthBudgets.some((b) => b.categoryId === c.id)
    ),
    [expenseCategories, monthBudgets]
  )

  /* ---- Search / Sort state ---- */
  const [searchQuery, setSearchQuery] = useState('')
  const [sortOption, setSortOption] = useState<SortOption>('amount-desc')

  /* ---- Dialogs ---- */
  const [formOpen, setFormOpen] = useState(false)
  const [editingBudget, setEditingBudget] = useState<Budget | null>(null)
  const [deletingBudget, setDeletingBudget] = useState<Budget | null>(null)

  const handleAdd = useCallback(() => {
    setEditingBudget(null)
    setFormOpen(true)
  }, [setEditingBudget, setFormOpen])

  const handleEdit = useCallback((budget: Budget) => {
    setEditingBudget(budget)
    setFormOpen(true)
  }, [setEditingBudget, setFormOpen])

  const handleDelete = useCallback((budget: Budget) => {
    setDeletingBudget(budget)
  }, [setDeletingBudget])

  const confirmDelete = useCallback(() => {
    if (deletingBudget) {
      deleteBudget(deletingBudget.id)
      setDeletingBudget(null)
    }
  }, [deletingBudget, deleteBudget, setDeletingBudget])

  /* ---- Filtered & sorted budgets ---- */
  const filteredSortedBudgets = useMemo(() => {
    let result = monthBudgets

    // Filter by search query
    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase().trim()
      result = result.filter((b) => {
        const catName = getCategoryName(categories, b.categoryId).toLowerCase()
        return catName.includes(query)
      })
    }

    // Sort
    result = [...result].sort((a, b) => {
      const aSpent = expensesByCategory.get(a.categoryId) || 0
      const bSpent = expensesByCategory.get(b.categoryId) || 0

      switch (sortOption) {
        case 'amount-desc':
          return b.amount - a.amount
        case 'spent-desc': {
          const aPct = a.amount > 0 ? (aSpent / a.amount) * 100 : 0
          const bPct = b.amount > 0 ? (bSpent / b.amount) * 100 : 0
          return bPct - aPct
        }
        case 'remaining-asc': {
          const aRem = a.amount - aSpent
          const bRem = b.amount - bSpent
          return aRem - bRem
        }
        default:
          return 0
      }
    })

    return result
  }, [monthBudgets, searchQuery, sortOption, categories, expensesByCategory])

  /* ---- Skeleton when not hydrated ---- */
  if (!hydrated) {
    return <BudgetSkeleton />
  }

  return (
    <motion.div
      className="space-y-6"
      variants={containerVariants}
      initial="hidden"
      animate="visible"
    >
      {/* ─────────── Summary Cards ─────────── */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {/* Total Budget */}
        <motion.div variants={cardVariants}>
          <Card className="overflow-hidden relative h-full">
            <div
              className="absolute inset-0 opacity-[0.06]"
              style={{
                background: 'linear-gradient(135deg, #10b981 0%, transparent 60%)',
              }}
            />
            <CardContent className="relative p-5 flex flex-col">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-medium text-muted-foreground">Общий бюджет</span>
                <div className="flex size-8 items-center justify-center rounded-lg bg-emerald-500/10">
                  <Target className="size-4 text-emerald-500" />
                </div>
              </div>
              <div className="text-xl font-bold tracking-tight">{formatCurrency(totalBudget)}</div>
              <p className="mt-1 text-xs text-muted-foreground">
                {monthBudgets.length} {monthBudgets.length === 1 ? 'категория' : monthBudgets.length >= 2 && monthBudgets.length <= 4 ? 'категории' : 'категорий'}
              </p>
            </CardContent>
          </Card>
        </motion.div>

        {/* Total Spent */}
        <motion.div variants={cardVariants}>
          <Card className="overflow-hidden relative h-full">
            <div
              className="absolute inset-0 opacity-[0.06]"
              style={{
                background: 'linear-gradient(135deg, #ef4444 0%, transparent 60%)',
              }}
            />
            <CardContent className="relative p-5 flex flex-col">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-medium text-muted-foreground">Потрачено</span>
                <div className="flex size-8 items-center justify-center rounded-lg bg-red-500/10">
                  <TrendingDown className="size-4 text-red-500" />
                </div>
              </div>
              <div className="text-xl font-bold tracking-tight">{formatCurrency(totalSpent)}</div>
              <p className="mt-1 text-xs text-muted-foreground">За выбранный месяц</p>
            </CardContent>
          </Card>
        </motion.div>

        {/* Remaining */}
        <motion.div variants={cardVariants}>
          <Card className="overflow-hidden relative h-full">
            <div
              className="absolute inset-0 opacity-[0.06]"
              style={{
                background: `linear-gradient(135deg, ${totalRemaining >= 0 ? '#10b981' : '#ef4444'} 0%, transparent 60%)`,
              }}
            />
            <CardContent className="relative p-5 flex flex-col">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-medium text-muted-foreground">Остаток</span>
                <div className={`flex size-8 items-center justify-center rounded-lg ${totalRemaining >= 0 ? 'bg-emerald-500/10' : 'bg-red-500/10'}`}>
                  <span className={totalRemaining >= 0 ? 'text-emerald-500' : 'text-red-500'}>
                    {totalRemaining >= 0 ? '✓' : '✗'}
                  </span>
                </div>
              </div>
              <div className={`text-xl font-bold tracking-tight ${totalRemaining >= 0 ? 'text-emerald-600' : 'text-red-500'}`}>
                {formatCurrency(totalRemaining)}
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                {totalRemaining >= 0 ? 'В рамках бюджета' : 'Превышение бюджета!'}
              </p>
            </CardContent>
          </Card>
        </motion.div>

        {/* Utilization */}
        <motion.div variants={cardVariants}>
          <Card className="overflow-hidden relative h-full">
            <div
              className="absolute inset-0 opacity-[0.06]"
              style={{
                background: `linear-gradient(135deg, ${getProgressColor(utilizationPct)} 0%, transparent 60%)`,
              }}
            />
            <CardContent className="relative p-5 flex flex-col">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-medium text-muted-foreground">Использование</span>
                <span className="text-sm font-bold" style={{ color: getProgressColor(utilizationPct) }}>
                  {utilizationPct}%
                </span>
              </div>
              <div className="mt-2 flex-1">
                <div className="h-3 w-full rounded-full bg-muted/40 overflow-hidden">
                  <motion.div
                    className="h-full rounded-full"
                    style={{ backgroundColor: getProgressColor(utilizationPct) }}
                    initial={{ width: 0 }}
                    animate={{ width: `${Math.min(utilizationPct, 100)}%` }}
                    transition={{ duration: 0.8, ease: 'easeOut' }}
                  />
                </div>
                <div className="mt-1.5 flex justify-between text-[10px] text-muted-foreground">
                  <span>0%</span>
                  <span style={{ color: '#10b981' }}>70%</span>
                  <span style={{ color: '#f59e0b' }}>90%</span>
                  <span style={{ color: '#ef4444' }}>100%</span>
                </div>
              </div>
            </CardContent>
          </Card>
        </motion.div>
      </div>

      {/* ─────────── Budget List ─────────── */}
      <motion.div variants={cardVariants}>
        <Card>
          <CardHeader>
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <CardTitle className="text-base">Бюджеты по категориям</CardTitle>
                <Button size="sm" onClick={handleAdd}>
                  <Plus className="mr-1.5 size-4" />
                  Добавить
                </Button>
              </div>
              {/* Search and Sort */}
              <div className="flex flex-col sm:flex-row gap-2">
                <div className="relative flex-1">
                  <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
                  <input
                    type="text"
                    placeholder="Поиск по категории..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="h-8 w-full rounded-md border border-input bg-background pl-8 pr-3 text-xs ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                  />
                </div>
                <div className="flex items-center gap-1.5">
                  <ArrowUpDown className="size-3.5 text-muted-foreground" />
                  <select
                    value={sortOption}
                    onChange={(e) => setSortOption(e.target.value as SortOption)}
                    className="h-8 rounded-md border border-input bg-background px-2 text-xs ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <option value="amount-desc">По сумме ↓</option>
                    <option value="spent-desc">По % трат ↓</option>
                    <option value="remaining-asc">По остатку ↑</option>
                  </select>
                </div>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {monthBudgets.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
                <Target className="mb-3 size-10 opacity-30" />
                <p className="text-sm font-medium">Нет бюджетов</p>
                <p className="mt-1 text-xs">
                  Добавьте бюджет для категории расходов, чтобы отслеживать траты
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-4"
                  onClick={handleAdd}
                >
                  <Plus className="mr-1.5 size-3.5" />
                  Добавить бюджет
                </Button>
              </div>
            ) : filteredSortedBudgets.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-8 text-muted-foreground">
                <Search className="mb-2 size-8 opacity-30" />
                <p className="text-sm">Ничего не найдено</p>
                <p className="mt-1 text-xs">Попробуйте изменить запрос</p>
              </div>
            ) : (
              <motion.div
                className="grid gap-3 sm:grid-cols-2"
                variants={containerVariants}
                initial="hidden"
                animate="visible"
              >
                {filteredSortedBudgets.map((budget, index) => {
                  const spent = expensesByCategory.get(budget.categoryId) || 0
                  const catName = getCategoryName(categories, budget.categoryId)
                  const catColor = getCategoryColor(categories, budget.categoryId)

                  return (
                    <BudgetItemCard
                      key={budget.id}
                      budget={budget}
                      spent={spent}
                      categoryName={catName}
                      categoryColor={catColor}
                      index={index}
                      onEdit={handleEdit}
                      onDelete={handleDelete}
                    />
                  )
                })}
              </motion.div>
            )}
          </CardContent>
        </Card>
      </motion.div>

      {/* ─────────── Unbudgeted Categories ─────────── */}
      {unbudgetedCategories.length > 0 && (
        <motion.div variants={cardVariants}>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Категории без бюджета</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {unbudgetedCategories.map((cat) => {
                  const spent = expensesByCategory.get(cat.id) || 0
                  return (
                    <div
                      key={cat.id}
                      className="flex items-center justify-between gap-3 rounded-lg border border-border/50 bg-muted/20 p-3 transition-colors hover:bg-muted/30"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className="size-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: cat.color }}
                        />
                        <div className="min-w-0">
                          <p className="text-sm font-medium truncate">{cat.name}</p>
                          {spent > 0 && (
                            <p className="text-xs text-muted-foreground">
                              Потрачено: {formatCurrency(spent)}
                            </p>
                          )}
                        </div>
                      </div>
                      <Button
                        variant="outline"
                        size="sm"
                        className="shrink-0 h-7 text-xs"
                        onClick={() => {
                          setEditingBudget(null)
                          addBudget({
                            categoryId: cat.id,
                            amount: 10000,
                            month: selectedMonth,
                          })
                        }}
                      >
                        <Plus className="mr-1 size-3" />
                        Задать
                      </Button>
                    </div>
                  )
                })}
              </div>
            </CardContent>
          </Card>
        </motion.div>
      )}

      {/* ─────────── Add/Edit Dialog ─────────── */}
      <BudgetFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        editingBudget={editingBudget}
        month={selectedMonth}
        existingBudgets={budgets}
        categories={expenseCategories.map((c) => ({ id: c.id, name: c.name, color: c.color }))}
      />

      {/* ─────────── Delete Confirmation ─────────── */}
      <AlertDialog
        open={deletingBudget !== null}
        onOpenChange={(open) => {
          if (!open) setDeletingBudget(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Удалить бюджет?</AlertDialogTitle>
            <AlertDialogDescription>
              {deletingBudget && (
                <>
                  Бюджет для категории &laquo;{getCategoryName(categories, deletingBudget.categoryId)}&raquo; будет удалён.
                  Это действие нельзя отменить.
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отмена</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Удалить
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* ─────────── Month Calendar Portal ─────────── */}
      {calendarOpen && typeof document !== 'undefined' && createPortal(
        <>
          {/* Backdrop */}
          <div
            className="fixed inset-0 z-[100]"
            onClick={() => setCalendarOpen(false)}
          />
          {/* Calendar popup */}
          <div
            ref={calendarRef}
            className="fixed z-[101] top-14 left-1/2 -translate-x-1/2 sm:left-auto sm:translate-x-0 sm:right-auto rounded-xl border border-border/50 bg-card/95 backdrop-blur-xl shadow-2xl p-3 w-[240px]"
          >
            {/* Year navigation */}
            <div className="flex items-center justify-between mb-2.5">
              <button
                onClick={() => setCalendarYearRaw((y) => y - 1)}
                className="flex size-6 items-center justify-center rounded-md text-muted-foreground hover:text-foreground hover:bg-accent/50 transition-colors"
              >
                <ChevronLeft className="size-3.5" />
              </button>
              <span className="text-sm font-bold tabular-nums">{calendarYear}</span>
              <button
                onClick={() => setCalendarYearRaw((y) => y + 1)}
                className="flex size-6 items-center justify-center rounded-md text-muted-foreground hover:text-foreground hover:bg-accent/50 transition-colors"
              >
                <ChevronRight className="size-3.5" />
              </button>
            </div>

            {/* Month grid */}
            <div className="grid grid-cols-3 gap-1.5">
              {RU_MONTHS_FULL.map((m, i) => {
                const monthKey = `${calendarYear}-${String(i + 1).padStart(2, '0')}`
                const isSelected = monthKey === selectedMonth
                const isCurrent = calendarYear === new Date().getFullYear() && i === new Date().getMonth()
                const hasBudget = budgetedMonths.has(monthKey)
                return (
                  <button
                    key={i}
                    onClick={() => {
                      setSelectedMonth(monthKey)
                      setCalendarOpen(false)
                    }}
                    className={cn(
                      'relative rounded-lg px-1 py-2 text-[11px] font-medium transition-all duration-150',
                      isSelected
                        ? 'bg-primary text-primary-foreground shadow-sm'
                        : isCurrent
                        ? 'bg-primary/10 text-primary ring-1 ring-primary/30'
                        : 'text-muted-foreground hover:bg-accent/50 hover:text-foreground'
                    )}
                  >
                    {m.slice(0, 3)}
                    {/* Budget indicator dot */}
                    {hasBudget && !isSelected && (
                      <span className="absolute bottom-0.5 left-1/2 -translate-x-1/2 size-1 rounded-full bg-primary/50" />
                    )}
                  </button>
                )
              })}
            </div>
          </div>
        </>,
        document.body
      )}
    </motion.div>
  )
}
