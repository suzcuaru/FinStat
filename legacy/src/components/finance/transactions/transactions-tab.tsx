'use client'

import React, { useState, useMemo, useCallback, useEffect } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import {
  Search,
  Pencil,
  Trash2,
  X,
  ArrowRight,
  CalendarIcon,
  Filter,
  Copy,
  CheckSquare,
  XCircle,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react'
import { format } from 'date-fns'
import { ru } from 'date-fns/locale'

import { useFinanceStore } from '@/lib/finance/store'
import { useHydrated } from '@/hooks/use-hydrated'
import { toast } from '@/hooks/use-toast'
import {
  formatCurrency,
  formatTransactionAmount,
} from '@/lib/finance/utils'
import { Transaction, TransactionType } from '@/lib/finance/types'
import { TransactionFormDialog } from '@/components/finance/transactions/transaction-form-dialog'
import { PeriodSelector, type PeriodValue } from '@/components/finance/ui/period-selector'

import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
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
import { Skeleton } from '@/components/ui/skeleton'
import { Checkbox } from '@/components/ui/checkbox'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'

// Keep React components
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from 'keep-react'
import { Badge } from 'keep-react'
import {
  Pagination,
  PaginationItem,
  PaginationList,
  PaginationNavigator,
} from 'keep-react'

/* ====================================================================== */
/*  Types                                                                  */
/* ====================================================================== */

type DateRange =
  | 'this-month'
  | 'last-month'
  | 'last-3-months'
  | 'this-year'
  | 'all-time'
  | 'custom'

type TypeFilter = 'all' | TransactionType

/* ====================================================================== */
/*  Constants                                                              */
/* ====================================================================== */

const PAGE_SIZE = 25

const DATE_RANGE_OPTIONS: { value: DateRange; label: string }[] = [
  { value: 'this-month', label: 'Этот месяц' },
  { value: 'last-month', label: 'Прошлый месяц' },
  { value: 'last-3-months', label: 'Последние 3 мес.' },
  { value: 'this-year', label: 'Этот год' },
  { value: 'all-time', label: 'Всё время' },
  { value: 'custom', label: 'Свои даты' },
]

const TYPE_OPTIONS: { value: TypeFilter; label: string }[] = [
  { value: 'all', label: 'Все типы' },
  { value: 'income', label: 'Доходы' },
  { value: 'expense', label: 'Расходы' },
  { value: 'transfer', label: 'Переводы' },
]

/* ====================================================================== */
/*  Animation variants                                                     */
/* ====================================================================== */

const containerVariants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: { staggerChildren: 0.04 },
  },
}

/* ====================================================================== */
/*  Pure helper functions                                                  */
/* ====================================================================== */

/** Returns a predicate function for filtering transaction dates by range */
function getDateRangePredicate(
  range: DateRange,
  customFrom?: Date | null,
  customTo?: Date | null
): ((date: string) => boolean) | null {
  const now = new Date()

  switch (range) {
    case 'this-month': {
      const start = new Date(now.getFullYear(), now.getMonth(), 1)
      const end = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999)
      return (d: string) => { const dt = new Date(d); return dt >= start && dt <= end }
    }
    case 'last-month': {
      const start = new Date(now.getFullYear(), now.getMonth() - 1, 1)
      const end = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999)
      return (d: string) => { const dt = new Date(d); return dt >= start && dt <= end }
    }
    case 'last-3-months': {
      const start = new Date(now.getFullYear(), now.getMonth() - 2, 1)
      const end = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999)
      return (d: string) => { const dt = new Date(d); return dt >= start && dt <= end }
    }
    case 'this-year': {
      const start = new Date(now.getFullYear(), 0, 1)
      const end = new Date(now.getFullYear(), 11, 31, 23, 59, 59, 999)
      return (d: string) => { const dt = new Date(d); return dt >= start && dt <= end }
    }
    case 'custom': {
      if (!customFrom && !customTo) return null
      return (d: string) => {
        const dt = new Date(d)
        if (customFrom && dt < customFrom) return false
        if (customTo) {
          const toEnd = new Date(customTo)
          toEnd.setHours(23, 59, 59, 999)
          if (dt > toEnd) return false
        }
        return true
      }
    }
    case 'all-time':
      return null
  }
}

/** Get the date key (yyyy-MM-dd) from an ISO date string */
function toDateKey(isoDate: string): string {
  return format(new Date(isoDate), 'yyyy-MM-dd')
}

/** Format a date key for group header display: "12 марта" */
function formatDateHeader(dateKey: string): string {
  return format(new Date(dateKey + 'T00:00:00'), 'd MMMM', { locale: ru })
}

/** Check if a date key is today */
function isToday(dateKey: string): boolean {
  return dateKey === format(new Date(), 'yyyy-MM-dd')
}

/** Check if a date key is yesterday */
function isYesterday(dateKey: string): boolean {
  const y = new Date()
  y.setDate(y.getDate() - 1)
  return dateKey === format(y, 'yyyy-MM-dd')
}

/** Get relative date label (Сегодня / Вчера) */
function getRelativeLabel(dateKey: string): string | null {
  if (isToday(dateKey)) return 'Сегодня'
  if (isYesterday(dateKey)) return 'Вчера'
  return null
}

/** Compute signed net total for a group of transactions */
function computeGroupTotal(txns: Transaction[]): number {
  return txns.reduce((sum, t) => {
    if (t.type === 'income') return sum + t.amount
    if (t.type === 'expense') return sum - t.amount
    return sum // transfers don't affect net total
  }, 0)
}

/** Badge color for Keep React Badge */
type BadgeColor = NonNullable<React.ComponentProps<typeof Badge>['color']>

/** Keep React renders the `metal` colour, but its bundled type list omits it */
const METAL = 'metal' as BadgeColor

function typeBadgeColor(type: TransactionType): BadgeColor {
  return type === 'income' ? 'success' : type === 'expense' ? 'error' : METAL
}

/** Russian label for transaction type */
function typeLabel(type: TransactionType): string {
  return type === 'income' ? 'Доход' : type === 'expense' ? 'Расход' : 'Перевод'
}

/** Pluralize operation count in Russian */
function pluralizeOps(n: number): string {
  if (n === 1) return 'опер.'
  if (n >= 2 && n <= 4) return 'опер.'
  return 'опер.'
}

/** Compute page numbers with ellipsis for pagination */
function getPageNumbers(current: number, total: number): (number | 'ellipsis')[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1)
  const pages: (number | 'ellipsis')[] = [1]
  if (current > 3) pages.push('ellipsis')
  for (let i = Math.max(2, current - 1); i <= Math.min(total - 1, current + 1); i++) {
    pages.push(i)
  }
  if (current < total - 2) pages.push('ellipsis')
  pages.push(total)
  return pages
}

/** Group transactions by date key, preserving order */
function groupByDate(txns: Transaction[]): { dateKey: string; txns: Transaction[] }[] {
  const groups: { dateKey: string; txns: Transaction[] }[] = []
  let currentKey = ''
  let currentTxns: Transaction[] = []

  for (const txn of txns) {
    const key = toDateKey(txn.date)
    if (key !== currentKey) {
      if (currentKey) groups.push({ dateKey: currentKey, txns: currentTxns })
      currentKey = key
      currentTxns = [txn]
    } else {
      currentTxns.push(txn)
    }
  }
  if (currentKey) groups.push({ dateKey: currentKey, txns: currentTxns })

  return groups
}

/** Build date group label + summary info for desktop table rows */
function buildDateGroupInfo(dateKey: string, txns: Transaction[]) {
  const relative = getRelativeLabel(dateKey)
  const header = formatDateHeader(dateKey)
  const groupTotal = computeGroupTotal(txns)

  const label = relative ? `${relative}, ${header}` : header
  const totalStr = `${groupTotal >= 0 ? '+' : ''}${formatCurrency(Math.abs(groupTotal))}`
  const info = `${txns.length} ${pluralizeOps(txns.length)} · ${totalStr}`

  return { label, info }
}

/* ====================================================================== */
/*  Sub-components                                                         */
/* ====================================================================== */

/* ─── Desktop Transaction Row ─────────────────────────────────────────── */

function TransactionRow({
  txn,
  onEdit,
  onDelete,
  onDuplicate,
  categoryName,
  categoryColor,
  accountName,
  toAccountName,
  selectionMode,
  isSelected,
  onToggleSelect,
  isFirstInGroup,
  dateGroupLabel,
  dateGroupInfo,
}: {
  txn: Transaction
  onEdit: (txn: Transaction) => void
  onDelete: (txn: Transaction) => void
  onDuplicate: (txn: Transaction) => void
  categoryName: string
  categoryColor: string
  accountName: string
  toAccountName: string
  selectionMode: boolean
  isSelected: boolean
  onToggleSelect: (id: string) => void
  isFirstInGroup: boolean
  dateGroupLabel: string | null
  dateGroupInfo: string | null
}) {
  const { display: amountDisplay, colorClass } = formatTransactionAmount(txn.type, txn.amount)

  return (
    <TableRow
      className={`group ${
        isFirstInGroup ? 'border-t-2 border-t-border/60' : ''
      } ${isSelected ? 'bg-emerald-50/50 dark:bg-emerald-950/20' : ''}`}
    >
      {selectionMode && (
        <TableCell className="w-10 pl-6 pr-0">
          <Checkbox
            checked={isSelected}
            onCheckedChange={() => onToggleSelect(txn.id)}
            className="data-[state=checked]:bg-primary data-[state=checked]:border-primary"
          />
        </TableCell>
      )}
      <TableCell className="capitalize">
        {isFirstInGroup && dateGroupLabel && (
          <div className="flex items-center gap-2 -mt-0.5 mb-1">
            <span className="text-body-5 font-semibold text-muted-foreground">
              {dateGroupLabel}
            </span>
            {dateGroupInfo && (
              <span className="text-body-5 text-muted-foreground/70">
                {dateGroupInfo}
              </span>
            )}
          </div>
        )}
        <span className="font-medium text-foreground normal-case">
          {txn.description}
        </span>
      </TableCell>
      <TableCell>
        <div className="flex items-center gap-2">
          <Badge
            color={typeBadgeColor(txn.type)}
            variant="base"
            className="cursor-default focus:ring-0 px-1.5 py-px text-[10px]"
          >
            {typeLabel(txn.type)}
          </Badge>
          <span className="flex items-center gap-1.5">
            <span
              className="inline-block size-2 shrink-0 rounded-full"
              style={{ backgroundColor: categoryColor }}
            />
            <span className="text-muted-foreground">{categoryName}</span>
          </span>
        </div>
      </TableCell>
      <TableCell className="text-muted-foreground normal-case">
        {accountName}
        {txn.type === 'transfer' && toAccountName && (
          <>
            <ArrowRight className="mx-1 inline size-3 text-metal-400/60" />
            {toAccountName}
          </>
        )}
      </TableCell>
      <TableCell className="text-right">
        <span className={`font-semibold tabular-nums ${colorClass}`}>
          {amountDisplay}
        </span>
      </TableCell>
      <TableCell className="text-right pr-4">
        <div className="flex items-center justify-end gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
          <Button
            variant="ghost"
            size="icon"
            className="size-6 text-muted-foreground hover:text-foreground"
            onClick={() => onDuplicate(txn)}
            title="Копировать"
          >
            <Copy className="size-3" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="size-6 text-muted-foreground hover:text-foreground"
            onClick={() => onEdit(txn)}
          >
            <Pencil className="size-3" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="size-6 text-muted-foreground hover:text-red-500"
            onClick={() => onDelete(txn)}
          >
            <Trash2 className="size-3" />
          </Button>
        </div>
      </TableCell>
    </TableRow>
  )
}

/* ─── Mobile Transaction Card ─────────────────────────────────────────── */

function TransactionCard({
  txn,
  onEdit,
  onDelete,
  onDuplicate,
  categoryName,
  categoryColor,
  accountName,
  toAccountName,
  selectionMode,
  isSelected,
  onToggleSelect,
}: {
  txn: Transaction
  onEdit: (txn: Transaction) => void
  onDelete: (txn: Transaction) => void
  onDuplicate: (txn: Transaction) => void
  categoryName: string
  categoryColor: string
  accountName: string
  toAccountName: string
  selectionMode: boolean
  isSelected: boolean
  onToggleSelect: (id: string) => void
}) {
  const { display: amountDisplay, colorClass } = formatTransactionAmount(txn.type, txn.amount)

  return (
    <div
      className={`flex items-start gap-3 rounded-xl border border-border/50 bg-card px-3.5 py-3 transition-colors ${
        isSelected ? 'border-emerald-300 bg-emerald-50/50 dark:border-emerald-700 dark:bg-emerald-950/20' : ''
      }`}
    >
      {selectionMode && (
        <Checkbox
          checked={isSelected}
          onCheckedChange={() => onToggleSelect(txn.id)}
          className="mt-1 data-[state=checked]:bg-primary data-[state=checked]:border-primary"
        />
      )}
      <span
        className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg text-xs"
        style={{ backgroundColor: `${categoryColor}15` }}
      >
        <span
          className="size-2.5 rounded-full"
          style={{ backgroundColor: categoryColor }}
        />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-foreground">
              {txn.description}
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              <Badge
                color={typeBadgeColor(txn.type)}
                variant="base"
                className="cursor-default focus:ring-0 px-1.5 py-px text-[10px]"
              >
                {typeLabel(txn.type)}
              </Badge>
              <Badge
                color={METAL}
                variant="border"
                className="cursor-default focus:ring-0 px-1.5 py-px text-[10px]"
              >
                {categoryName}
              </Badge>
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {accountName}
              {txn.type === 'transfer' && toAccountName && (
                <>
                  <ArrowRight className="mx-0.5 inline size-2.5 text-metal-400/60" />
                  {toAccountName}
                </>
              )}
            </p>
          </div>
          <div className="flex flex-col items-end gap-0.5 shrink-0">
            <span className={`text-sm font-semibold tabular-nums ${colorClass}`}>
              {amountDisplay}
            </span>
            <div className="flex items-center gap-0.5">
              <Button
                variant="ghost"
                size="icon"
                className="size-6 text-muted-foreground hover:text-foreground"
                onClick={() => onDuplicate(txn)}
                title="Копировать"
              >
                <Copy className="size-3" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="size-6 text-muted-foreground hover:text-foreground"
                onClick={() => onEdit(txn)}
              >
                <Pencil className="size-3" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="size-6 text-muted-foreground hover:text-red-500"
                onClick={() => onDelete(txn)}
              >
                <Trash2 className="size-3" />
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

/* ─── Mobile Date Separator ───────────────────────────────────────────── */

function DateSeparatorMobile({
  dateKey,
  txns,
}: {
  dateKey: string
  txns: Transaction[]
}) {
  const groupTotal = useMemo(() => computeGroupTotal(txns), [txns])
  const headerLabel = formatDateHeader(dateKey)
  const relativeLabel = getRelativeLabel(dateKey)

  return (
    <div className="flex items-center gap-2 px-1 pt-3 pb-1 first:pt-1">
      <span className="text-body-5 font-semibold text-muted-foreground">
        {relativeLabel && (
          <Badge
            color={METAL}
            variant="background"
            className="mr-1.5 cursor-default focus:ring-0 px-1.5 py-px text-[10px] bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-400"
          >
            {relativeLabel}
          </Badge>
        )}
        {headerLabel}
      </span>
      <span className="ml-auto text-body-5 text-muted-foreground/70 shrink-0">
        {txns.length} {pluralizeOps(txns.length)}
        {' · '}
        <span className={groupTotal >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}>
          {groupTotal >= 0 ? '+' : ''}{formatCurrency(Math.abs(groupTotal))}
        </span>
      </span>
    </div>
  )
}

/* ─── Empty State ─────────────────────────────────────────────────────── */

function EmptyState() {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-border/50 bg-card py-16 text-muted-foreground">
      <Search className="mb-3 size-10 opacity-30" />
      <p className="text-sm font-medium text-foreground">
        Нет транзакций
      </p>
      <p className="mt-1 text-body-5 text-metal-400">
        Попробуйте изменить фильтры или добавьте новую транзакцию
      </p>
    </div>
  )
}

/* ─── Pagination Component ────────────────────────────────────────────── */

function PaginationBar({
  currentPage,
  totalPages,
  onPageChange,
  compact = false,
}: {
  currentPage: number
  totalPages: number
  onPageChange: (page: number) => void
  compact?: boolean
}) {
  const pageNumbers = useMemo(
    () => getPageNumbers(currentPage, totalPages),
    [currentPage, totalPages]
  )

  return (
    <Pagination shape="rounded">
      <PaginationNavigator
        onClick={() => onPageChange(Math.max(1, currentPage - 1))}
        className={`gap-1 text-xs ${compact ? 'px-2 py-1.5' : ''}`}
      >
        <ChevronLeft className="size-3.5" />
        {!compact && <span className="hidden sm:inline">Назад</span>}
      </PaginationNavigator>
      <PaginationList>
        {pageNumbers.map((page, idx) =>
          page === 'ellipsis' ? (
            <li
              key={`ellipsis-${idx}`}
              className="flex h-9 w-9 items-center justify-center text-body-4 text-metal-400"
            >
              …
            </li>
          ) : (
            <PaginationItem
              key={page}
              active={page === currentPage}
              onClick={() => onPageChange(page)}
            >
              {page}
            </PaginationItem>
          )
        )}
      </PaginationList>
      <PaginationNavigator
        onClick={() => onPageChange(Math.min(totalPages, currentPage + 1))}
        className={`gap-1 text-xs ${compact ? 'px-2 py-1.5' : ''}`}
      >
        {!compact && <span className="hidden sm:inline">Вперёд</span>}
        <ChevronRight className="size-3.5" />
      </PaginationNavigator>
    </Pagination>
  )
}

/* ====================================================================== */
/*  Main Transactions Tab Component                                        */
/* ====================================================================== */

export function TransactionsTab() {
  const hydrated = useHydrated()
  const { transactions, categories, accounts, addTransaction, deleteTransaction, transactionPeriod } = useFinanceStore()

  /* ─── Filter state ──────────────────────────────────────────────────── */
  const [search, setSearch] = useState('')
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all')
  const [categoryFilter, setCategoryFilter] = useState<string>('all')
  const [accountFilter, setAccountFilter] = useState<string>('all')
  const [dateRange, setDateRange] = useState<DateRange>('all-time')
  const [hasUserChangedDateRange, setHasUserChangedDateRange] = useState(false)
  const [customDateFrom, setCustomDateFrom] = useState<Date | null>(null)
  const [customDateTo, setCustomDateTo] = useState<Date | null>(null)

  // effectiveDateRange: uses store's transactionPeriod as default unless user manually changes it
  const effectiveDateRange: DateRange = hasUserChangedDateRange
    ? dateRange
    : (transactionPeriod as DateRange)

  const handleDateRangeChange = useCallback((val: string) => {
    const newRange = val as DateRange
    setDateRange(newRange)
    setHasUserChangedDateRange(true)
    if (newRange !== 'custom') {
      setCustomDateFrom(null)
      setCustomDateTo(null)
    }
  }, [])

  /* ─── Dialog state ──────────────────────────────────────────────────── */
  const [formOpen, setFormOpen] = useState(false)
  const [editingTransaction, setEditingTransaction] = useState<Transaction | null>(null)
  const [deletingTransaction, setDeletingTransaction] = useState<Transaction | null>(null)

  /* ─── Selection state ───────────────────────────────────────────────── */
  const [selectionMode, setSelectionMode] = useState(false)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false)

  /* ─── Pagination state ──────────────────────────────────────────────── */
  const [currentPage, setCurrentPage] = useState(1)

  /* ─── Listen for account filter from accounts tab ───────────────────── */
  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail as { accountId: string }
      if (detail?.accountId) {
        setAccountFilter(detail.accountId)
      }
    }
    window.addEventListener('finflow-filter-account', handler)
    return () => window.removeEventListener('finflow-filter-account', handler)
  }, [])

  /* ─── Filtered transactions ─────────────────────────────────────────── */
  const filteredTransactions = useMemo(() => {
    let result = [...transactions]

    // Search filter
    if (search.trim()) {
      const q = search.toLowerCase()
      result = result.filter((t) => t.description.toLowerCase().includes(q))
    }

    // Type filter
    if (typeFilter !== 'all') {
      result = result.filter((t) => t.type === typeFilter)
    }

    // Category filter
    if (categoryFilter !== 'all') {
      result = result.filter((t) => t.categoryId === categoryFilter)
    }

    // Account filter (includes both source and destination for transfers)
    if (accountFilter !== 'all') {
      result = result.filter(
        (t) => t.accountId === accountFilter || t.toAccountId === accountFilter
      )
    }

    // Date range filter
    const datePredicate = getDateRangePredicate(effectiveDateRange, customDateFrom, customDateTo)
    if (datePredicate) {
      result = result.filter((t) => datePredicate(t.date))
    }

    // Sort by date descending (newest first)
    result.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())

    return result
  }, [transactions, search, typeFilter, categoryFilter, accountFilter, effectiveDateRange, customDateFrom, customDateTo])

  /* ─── Pagination computations ───────────────────────────────────────── */
  const totalPages = Math.max(1, Math.ceil(filteredTransactions.length / PAGE_SIZE))

  const paginatedTransactions = useMemo(() => {
    const start = (currentPage - 1) * PAGE_SIZE
    return filteredTransactions.slice(start, start + PAGE_SIZE)
  }, [filteredTransactions, currentPage])

  /* ─── Group paginated transactions by date ──────────────────────────── */
  const dateGroups = useMemo(
    () => groupByDate(paginatedTransactions),
    [paginatedTransactions]
  )

  /* ─── Reset page when filters change ────────────────────────────────── */
  const filterKey = `${search}|${typeFilter}|${categoryFilter}|${accountFilter}|${effectiveDateRange}|${customDateFrom}|${customDateTo}`
  const [prevFilterKey, setPrevFilterKey] = useState('')
  if (filterKey !== prevFilterKey) {
    setPrevFilterKey(filterKey)
    setCurrentPage(1)
  }

  /* ─── Active filters check ──────────────────────────────────────────── */
  const hasActiveFilters =
    search !== '' ||
    typeFilter !== 'all' ||
    categoryFilter !== 'all' ||
    accountFilter !== 'all' ||
    effectiveDateRange !== (transactionPeriod as DateRange) ||
    (effectiveDateRange === 'custom' && (customDateFrom !== null || customDateTo !== null))

  /* ─── Summary totals for status bar ─────────────────────────────────── */
  const summaryTotals = useMemo(() => {
    let totalIncome = 0
    let totalExpenses = 0
    filteredTransactions.forEach((t) => {
      if (t.type === 'income') totalIncome += t.amount
      if (t.type === 'expense') totalExpenses += t.amount
    })
    return { totalIncome, totalExpenses, net: totalIncome - totalExpenses }
  }, [filteredTransactions])

  /* ─── Dispatch summary to status bar ────────────────────────────────── */
  useEffect(() => {
    if (!hydrated || filteredTransactions.length === 0) {
      window.dispatchEvent(new CustomEvent('finflow-status-content', { detail: { content: null } }))
      return
    }

    const content = (
      <>
        <span className="flex items-center gap-1 text-xs">
          <span className="text-muted-foreground hidden sm:inline">Доходы:</span>
          <span className="font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
            +{formatCurrency(summaryTotals.totalIncome)}
          </span>
        </span>
        <span className="text-border/50">·</span>
        <span className="flex items-center gap-1 text-xs">
          <span className="text-muted-foreground hidden sm:inline">Расходы:</span>
          <span className="font-semibold text-red-500 dark:text-red-400 tabular-nums">
            -{formatCurrency(summaryTotals.totalExpenses)}
          </span>
        </span>
        <span className="text-border/50">·</span>
        <span className="flex items-center gap-1 text-xs">
          <span className="text-muted-foreground hidden sm:inline">Итого:</span>
          <span className={`font-bold tabular-nums ${summaryTotals.net >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-500 dark:text-red-400'}`}>
            {summaryTotals.net >= 0 ? '+' : ''}{formatCurrency(summaryTotals.net)}
          </span>
        </span>
      </>
    )

    window.dispatchEvent(new CustomEvent('finflow-status-content', { detail: { content } }))
  }, [summaryTotals, hydrated, filteredTransactions.length])

  /* ─── Clear status content on unmount ───────────────────────────────── */
  useEffect(() => {
    return () => {
      window.dispatchEvent(new CustomEvent('finflow-status-content', { detail: { content: null } }))
    }
  }, [])

  /* ─── Action handlers ───────────────────────────────────────────────── */
  const clearFilters = useCallback(() => {
    setSearch('')
    setTypeFilter('all')
    setCategoryFilter('all')
    setAccountFilter('all')
    setDateRange(transactionPeriod as DateRange)
    setHasUserChangedDateRange(false)
    setCustomDateFrom(null)
    setCustomDateTo(null)
  }, [transactionPeriod])

  const handleEdit = useCallback((txn: Transaction) => {
    setEditingTransaction(txn)
    setFormOpen(true)
  }, [])

  const handleDelete = useCallback((txn: Transaction) => {
    setDeletingTransaction(txn)
  }, [])

  const confirmDelete = useCallback(() => {
    if (deletingTransaction) {
      deleteTransaction(deletingTransaction.id)
      setDeletingTransaction(null)
    }
  }, [deletingTransaction, deleteTransaction])

  const handleDuplicate = useCallback((txn: Transaction) => {
    addTransaction({
      type: txn.type,
      amount: txn.amount,
      description: txn.description,
      categoryId: txn.categoryId,
      accountId: txn.accountId,
      toAccountId: txn.toAccountId,
      date: new Date().toISOString(),
    })
    toast({ title: 'Транзакция скопирована' })
  }, [addTransaction])

  /* ─── Selection handlers ────────────────────────────────────────────── */
  const toggleSelect = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  const deselectAll = useCallback(() => {
    setSelectedIds(new Set())
  }, [])

  const selectAll = useCallback(() => {
    setSelectedIds(new Set(filteredTransactions.map((t) => t.id)))
  }, [filteredTransactions])

  const toggleSelectionMode = useCallback(() => {
    setSelectionMode((prev) => {
      if (prev) setSelectedIds(new Set())
      return !prev
    })
  }, [])

  const handleBulkDelete = useCallback(() => {
    setBulkDeleteOpen(true)
  }, [])

  const confirmBulkDelete = useCallback(() => {
    const store = useFinanceStore.getState()
    selectedIds.forEach((id) => {
      store.deleteTransaction(id)
    })
    setSelectedIds(new Set())
    setSelectionMode(false)
    setBulkDeleteOpen(false)
  }, [selectedIds])

  /* ─── Precompute lookups ────────────────────────────────────────────── */
  const categoryLookup = useMemo(() => {
    const map = new Map<string, { name: string; color: string }>()
    categories.forEach((c) => map.set(c.id, { name: c.name, color: c.color }))
    return map
  }, [categories])

  const accountLookup = useMemo(() => {
    const map = new Map<string, string>()
    accounts.forEach((a) => map.set(a.id, a.name))
    return map
  }, [accounts])

  /* ─── Resolve category/account info for a transaction ───────────────── */
  const resolveTxnInfo = useCallback(
    (txn: Transaction) => {
      const catInfo = categoryLookup.get(txn.categoryId)
      const accName = accountLookup.get(txn.accountId) ?? 'Неизвестный счёт'
      const toAccName = txn.toAccountId ? (accountLookup.get(txn.toAccountId) ?? '') : ''
      return {
        catName: catInfo?.name ?? 'Без категории',
        catColor: catInfo?.color ?? '#64748b',
        accName,
        toAccName,
      }
    },
    [categoryLookup, accountLookup]
  )

  /* ==================================================================== */
  /*  Skeleton before hydration                                            */
  /* ==================================================================== */
  if (!hydrated) {
    return (
      <div className="space-y-4">
        <div className="flex items-center gap-2 px-3 py-2">
          <Skeleton className="h-7 flex-1" />
          <Skeleton className="h-7 w-24" />
        </div>
        <Card>
          <CardContent className="p-0">
            <div className="p-4 space-y-3">
              {Array.from({ length: 8 }).map((_, i) => (
                <div key={i} className="flex items-center gap-3">
                  <Skeleton className="size-8 rounded-lg" />
                  <div className="flex-1 space-y-1.5">
                    <Skeleton className="h-4 w-48" />
                    <Skeleton className="h-3 w-32" />
                  </div>
                  <Skeleton className="h-4 w-20" />
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>
    )
  }

  /* ==================================================================== */
  /*  Render                                                               */
  /* ==================================================================== */
  return (
    <motion.div
      className="flex flex-col gap-3"
      variants={containerVariants}
      initial="hidden"
      animate="visible"
    >
      {/* ──────── Compact Sticky Filter Bar ──────── */}
      <div className="sticky top-0 z-20 bg-background border-b border-border/40 -mx-1 px-1 shrink-0">
        <div className="flex flex-wrap items-center gap-1.5 py-1.5">
          {/* Search */}
          <div className="relative min-w-[120px] flex-1 sm:max-w-[200px]">
            <Search className="absolute left-2 top-1/2 size-3 -translate-y-1/2 text-metal-400" />
            <Input
              placeholder="Поиск..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-7 h-7 text-xs"
            />
          </div>

          {/* Selection toggle */}
          <Button
            variant={selectionMode ? 'default' : 'outline'}
            size="sm"
            onClick={toggleSelectionMode}
            className="shrink-0 h-7 gap-1 text-xs px-2"
          >
            {selectionMode ? (
              <>
                <XCircle className="size-3" />
                <span className="hidden sm:inline">Отмена</span>
              </>
            ) : (
              <>
                <CheckSquare className="size-3" />
                <span className="hidden sm:inline">Выбрать</span>
              </>
            )}
          </Button>

          {/* Type filter */}
          <Select
            value={typeFilter}
            onValueChange={(val) => setTypeFilter(val as TypeFilter)}
          >
            <SelectTrigger className="h-7 w-[90px] sm:w-[110px] text-xs" size="sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {TYPE_OPTIONS.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {/* Category filter */}
          <Select value={categoryFilter} onValueChange={setCategoryFilter}>
            <SelectTrigger className="h-7 w-[105px] sm:w-[135px] text-xs" size="sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Все категории</SelectItem>
              {categories.map((cat) => (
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

          {/* Account filter */}
          <Select value={accountFilter} onValueChange={setAccountFilter}>
            <SelectTrigger className="h-7 w-[95px] sm:w-[125px] text-xs" size="sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Все счета</SelectItem>
              {accounts.map((acc) => (
                <SelectItem key={acc.id} value={acc.id}>
                  {acc.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {/* Date range filter */}
          <Select value={effectiveDateRange} onValueChange={handleDateRangeChange}>
            <SelectTrigger className="h-7 w-[110px] sm:w-[130px] text-xs" size="sm">
              <CalendarIcon className="mr-1 size-3 text-metal-400" />
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {DATE_RANGE_OPTIONS.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.value === 'custom' ? (
                    <>
                      {opt.label}
                      {effectiveDateRange === 'custom' && customDateFrom && customDateTo && (
                        <span className="ml-1 text-metal-400">
                          ({format(customDateFrom, 'd MMM', { locale: ru })} — {format(customDateTo, 'd MMM yyyy', { locale: ru })})
                        </span>
                      )}
                    </>
                  ) : (
                    opt.label
                  )}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {/* Custom date range picker */}
          {effectiveDateRange === 'custom' && (
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-7 gap-1 text-xs px-2"
                >
                  <CalendarIcon className="size-3 text-metal-400" />
                  {customDateFrom && customDateTo
                    ? `${format(customDateFrom, 'd MMM', { locale: ru })} — ${format(customDateTo, 'd MMM yyyy', { locale: ru })}`
                    : customDateFrom
                      ? `${format(customDateFrom, 'd MMM', { locale: ru })} — ...`
                      : 'Выберите период'
                  }
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-auto p-0" align="start">
                <PeriodSelector
                  mode="range"
                  value={
                    customDateFrom && customDateTo
                      ? { from: customDateFrom, to: customDateTo }
                      : customDateFrom
                        ? { from: customDateFrom, to: customDateFrom }
                        : null
                  }
                  onChange={(val: PeriodValue) => {
                    if (val && typeof val === 'object' && 'from' in val) {
                      const range = val as { from: Date; to: Date }
                      setCustomDateFrom(range.from)
                      setCustomDateTo(range.to)
                    } else {
                      setCustomDateFrom(null)
                      setCustomDateTo(null)
                    }
                  }}
                  presets={true}
                />
              </PopoverContent>
            </Popover>
          )}

          {/* Clear filters */}
          {hasActiveFilters && (
            <Button
              variant="ghost"
              size="sm"
              className="h-7 text-muted-foreground hover:text-foreground text-xs px-2"
              onClick={clearFilters}
            >
              <X className="mr-1 size-3" />
              Сбросить
            </Button>
          )}

          {/* Select all / deselect all */}
          {selectionMode && filteredTransactions.length > 0 && (
            <Button
              variant="ghost"
              size="sm"
              className="h-7 text-primary text-xs px-2"
              onClick={selectedIds.size === filteredTransactions.length ? deselectAll : selectAll}
            >
              {selectedIds.size === filteredTransactions.length ? 'Снять все' : 'Выбрать все'}
            </Button>
          )}

          {/* Results count */}
          <span className="ml-auto text-body-5 text-muted-foreground/70">
            <Filter className="mr-1 inline size-3" />
            {filteredTransactions.length} из {transactions.length}
          </span>
        </div>
      </div>

      {/* ──────── Desktop Table ──────── */}
      <div className="hidden md:block">
        {filteredTransactions.length === 0 ? (
          <EmptyState />
        ) : (
          <div className="overflow-hidden rounded-2xl border border-border/50 bg-white dark:bg-metal-900">
            <Table className="bg-white dark:bg-metal-900">
              <TableHeader>
                <TableRow>
                  {selectionMode && <TableHead className="w-10 pl-6 pr-0" />}
                  <TableHead>Описание</TableHead>
                  <TableHead>Категория</TableHead>
                  <TableHead>Счёт</TableHead>
                  <TableHead className="text-right pr-6">Сумма</TableHead>
                  <TableHead className="w-[90px]" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {dateGroups.map((group) => {
                  const { label: dateLabel, info: dateInfo } = buildDateGroupInfo(group.dateKey, group.txns)
                  return group.txns.map((txn, txnIdx) => {
                    const info = resolveTxnInfo(txn)
                    const isFirst = txnIdx === 0

                    return (
                      <TransactionRow
                        key={txn.id}
                        txn={txn}
                        onEdit={handleEdit}
                        onDelete={handleDelete}
                        onDuplicate={handleDuplicate}
                        categoryName={info.catName}
                        categoryColor={info.catColor}
                        accountName={info.accName}
                        toAccountName={info.toAccName}
                        selectionMode={selectionMode}
                        isSelected={selectedIds.has(txn.id)}
                        onToggleSelect={toggleSelect}
                        isFirstInGroup={isFirst}
                        dateGroupLabel={isFirst ? dateLabel : null}
                        dateGroupInfo={isFirst ? dateInfo : null}
                      />
                    )
                  })
                })}
              </TableBody>
            </Table>

            {/* Desktop Pagination */}
            {totalPages > 1 && (
              <div className="border-t border-border/50 bg-muted/30 px-6 py-3">
                <PaginationBar
                  currentPage={currentPage}
                  totalPages={totalPages}
                  onPageChange={setCurrentPage}
                />
              </div>
            )}
          </div>
        )}
      </div>

      {/* ──────── Mobile Cards ──────── */}
      <div className="md:hidden">
        {filteredTransactions.length === 0 ? (
          <EmptyState />
        ) : (
          <motion.div
            className="space-y-1.5"
            variants={containerVariants}
            initial="hidden"
            animate="visible"
          >
            {dateGroups.map((group) => (
              <React.Fragment key={group.dateKey}>
                <DateSeparatorMobile dateKey={group.dateKey} txns={group.txns} />
                {group.txns.map((txn) => {
                  const info = resolveTxnInfo(txn)
                  return (
                    <TransactionCard
                      key={txn.id}
                      txn={txn}
                      onEdit={handleEdit}
                      onDelete={handleDelete}
                      onDuplicate={handleDuplicate}
                      categoryName={info.catName}
                      categoryColor={info.catColor}
                      accountName={info.accName}
                      toAccountName={info.toAccName}
                      selectionMode={selectionMode}
                      isSelected={selectedIds.has(txn.id)}
                      onToggleSelect={toggleSelect}
                    />
                  )
                })}
              </React.Fragment>
            ))}

            {/* Mobile Pagination */}
            {totalPages > 1 && (
              <div className="pt-3 pb-1">
                <PaginationBar
                  currentPage={currentPage}
                  totalPages={totalPages}
                  onPageChange={setCurrentPage}
                  compact
                />
              </div>
            )}
          </motion.div>
        )}
      </div>

      {/* ──────── Bulk Delete Action Bar ──────── */}
      <AnimatePresence>
        {selectionMode && selectedIds.size > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 20 }}
            transition={{ type: 'spring', stiffness: 300, damping: 28 }}
            className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-50"
          >
            <div className="glass-card flex items-center gap-3 rounded-xl px-5 py-3 shadow-lg">
              <span className="text-sm font-medium">
                Выбрано: {selectedIds.size}
              </span>
              <Button
                variant="destructive"
                size="sm"
                onClick={handleBulkDelete}
                className="gap-1.5"
              >
                <Trash2 className="size-3.5" />
                Удалить ({selectedIds.size})
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={deselectAll}
                className="gap-1.5"
              >
                <XCircle className="size-3.5" />
                Отменить
              </Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ──────── Add/Edit Dialog ──────── */}
      <TransactionFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        editingTransaction={editingTransaction}
      />

      {/* ──────── Single Delete Confirmation ──────── */}
      <AlertDialog
        open={deletingTransaction !== null}
        onOpenChange={(open) => {
          if (!open) setDeletingTransaction(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Удалить транзакцию?</AlertDialogTitle>
            <AlertDialogDescription>
              {deletingTransaction && (
                <>
                  Транзакция &laquo;{deletingTransaction.description}&raquo; на сумму{' '}
                  {formatCurrency(deletingTransaction.amount)} будет удалена. Это действие
                  нельзя отменить.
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

      {/* ──────── Bulk Delete Confirmation ──────── */}
      <AlertDialog open={bulkDeleteOpen} onOpenChange={setBulkDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Удалить выбранные транзакции?</AlertDialogTitle>
            <AlertDialogDescription>
              Вы выбрали {selectedIds.size}{' '}
              {selectedIds.size === 1
                ? 'транзакцию'
                : selectedIds.size >= 2 && selectedIds.size <= 4
                  ? 'транзакции'
                  : 'транзакций'}
              . Это действие нельзя отменить.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отмена</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmBulkDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Удалить ({selectedIds.size})
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </motion.div>
  )
}
