'use client'

import React, { useState, useCallback, useMemo } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import {
  Wallet,
  CreditCard,
  Landmark,
  PiggyBank,
  TrendingUp,
  Plus,
  Pencil,
  Trash2,
  Building2,
  ArrowUpRight,
  ArrowDownRight,
  CircleDollarSign,
  EyeOff,
  CalendarDays,
  Percent,
  Banknote,
  MoreHorizontal,
  Shield,
  Sparkles,
  Clock,
  LayoutGrid,
  List,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Filter,
} from 'lucide-react'

import { useFinanceStore } from '@/lib/finance/store'
import { useHydrated } from '@/hooks/use-hydrated'
import { formatCurrency, getTotalBalance, getBalanceChange, getAccountTypeSummary } from '@/lib/finance/utils'
import { Account, AccountType } from '@/lib/finance/types'
import { ACCOUNT_COLORS } from '@/lib/finance/constants'
import { cn } from '@/lib/utils'

import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectTrigger,
  SelectContent,
  SelectItem,
  SelectValue,
} from '@/components/ui/select'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog'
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
import { Badge } from '@/components/ui/badge'
import { Switch } from '@/components/ui/switch'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Tooltip,
  TooltipTrigger,
  TooltipContent,
} from '@/components/ui/tooltip'
import {
  Table,
  TableHeader,
  TableBody,
  TableHead,
  TableRow,
  TableCell,
} from '@/components/ui/table'

/* ------------------------------------------------------------------ */
/*  Constants                                                           */
/* ------------------------------------------------------------------ */
const ACCOUNT_TYPE_OPTIONS: { value: AccountType; label: string }[] = [
  { value: 'cash', label: 'Наличные' },
  { value: 'bank', label: 'Банковский счёт' },
  { value: 'card', label: 'Карта' },
  { value: 'savings', label: 'Накопления' },
  { value: 'investment', label: 'Инвестиции' },
  { value: 'credit', label: 'Кредитная карта' },
]

const VIEW_STORAGE_KEY = 'finflow-accounts-view'

function getTypeLabel(type: AccountType): string {
  return ACCOUNT_TYPE_OPTIONS.find((o) => o.value === type)?.label ?? type
}

function getTypeIcon(type: AccountType) {
  switch (type) {
    case 'cash':
      return Wallet
    case 'bank':
      return Landmark
    case 'card':
      return CreditCard
    case 'savings':
      return PiggyBank
    case 'investment':
      return TrendingUp
    case 'credit':
      return CircleDollarSign
    default:
      return Wallet
  }
}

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

const balanceVariants = {
  hidden: { opacity: 0, y: -10 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { type: 'spring' as const, stiffness: 200, damping: 22 },
  },
}

/* ------------------------------------------------------------------ */
/*  Sort types                                                          */
/* ------------------------------------------------------------------ */
type SortField = 'name' | 'balance' | 'type'
type SortDirection = 'asc' | 'desc'

/* ------------------------------------------------------------------ */
/*  Form types                                                          */
/* ------------------------------------------------------------------ */
interface AccountFormData {
  name: string
  type: AccountType | ''
  balance: string
  color: string
  excludeFromBalance: boolean
  creditLimit: string
  interestRate: string
  gracePeriodDays: string
  paymentDueDay: string
  minimumPayment: string
}

const initialFormData: AccountFormData = {
  name: '',
  type: '',
  balance: '0',
  color: ACCOUNT_COLORS[0],
  excludeFromBalance: false,
  creditLimit: '',
  interestRate: '',
  gracePeriodDays: '',
  paymentDueDay: '',
  minimumPayment: '',
}

/* ------------------------------------------------------------------ */
/*  Account Form Dialog (Add / Edit)                                    */
/* ------------------------------------------------------------------ */
function AccountFormDialog({
  open,
  onOpenChange,
  editingAccount,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  editingAccount: Account | null
}) {
  const { addAccount, updateAccount } = useFinanceStore()
  const [form, setForm] = useState<AccountFormData>(initialFormData)
  const [errors, setErrors] = useState<Partial<Record<keyof AccountFormData, string>>>({})

  // Reset form when dialog opens
  React.useEffect(() => {
    if (open) {
      if (editingAccount) {
        setForm({
          name: editingAccount.name,
          type: editingAccount.type,
          balance: String(editingAccount.balance),
          color: editingAccount.color,
          excludeFromBalance: editingAccount.excludeFromBalance ?? false,
          creditLimit: editingAccount.creditLimit != null ? String(editingAccount.creditLimit) : '',
          interestRate: editingAccount.interestRate != null ? String(editingAccount.interestRate) : '',
          gracePeriodDays: editingAccount.gracePeriodDays != null ? String(editingAccount.gracePeriodDays) : '',
          paymentDueDay: editingAccount.paymentDueDay != null ? String(editingAccount.paymentDueDay) : '',
          minimumPayment: editingAccount.minimumPayment != null ? String(editingAccount.minimumPayment) : '',
        })
      } else {
        setForm({ ...initialFormData, color: ACCOUNT_COLORS[0] })
      }
      setErrors({})
    }
  }, [open, editingAccount])

  const isCreditType = form.type === 'credit'

  const validate = useCallback((): boolean => {
    const newErrors: Partial<Record<keyof AccountFormData, string>> = {}
    if (!form.name.trim()) {
      newErrors.name = 'Введите название счёта'
    }
    if (!form.type) {
      newErrors.type = 'Выберите тип счёта'
    }
    setErrors(newErrors)
    return Object.keys(newErrors).length === 0
  }, [form])

  const handleSubmit = useCallback(() => {
    if (!validate()) return

    const accountData: Record<string, unknown> = {
      name: form.name.trim(),
      type: form.type as AccountType,
      balance: Number(form.balance) || 0,
      currency: 'RUB',
      color: form.color,
      excludeFromBalance: form.excludeFromBalance,
    }

    // Add credit-specific fields only if type is 'credit'
    if (isCreditType) {
      if (form.creditLimit) accountData.creditLimit = Number(form.creditLimit) || 0
      if (form.interestRate) accountData.interestRate = Number(form.interestRate) || 0
      if (form.gracePeriodDays) accountData.gracePeriodDays = Number(form.gracePeriodDays) || 0
      if (form.paymentDueDay) accountData.paymentDueDay = Math.min(31, Math.max(1, Number(form.paymentDueDay) || 1))
      if (form.minimumPayment) accountData.minimumPayment = Number(form.minimumPayment) || 0
    } else {
      // Clear credit fields when not a credit account
      accountData.creditLimit = null
      accountData.interestRate = null
      accountData.gracePeriodDays = null
      accountData.paymentDueDay = null
      accountData.minimumPayment = null
    }

    if (editingAccount) {
      updateAccount(editingAccount.id, accountData)
    } else {
      addAccount(accountData as Omit<Account, 'id' | 'createdAt'>)
    }

    onOpenChange(false)
  }, [form, editingAccount, validate, addAccount, updateAccount, onOpenChange, isCreditType])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {editingAccount ? 'Редактировать счёт' : 'Новый счёт'}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-5 py-2">
          {/* Name */}
          <div className="space-y-2">
            <Label>Название</Label>
            <Input
              placeholder="Например: Основной счёт"
              value={form.name}
              onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
            />
            {errors.name && (
              <p className="text-xs text-destructive">{errors.name}</p>
            )}
          </div>

          {/* Type */}
          <div className="space-y-2">
            <Label>Тип</Label>
            <Select
              value={form.type}
              onValueChange={(val) =>
                setForm((prev) => ({ ...prev, type: val as AccountType }))
              }
            >
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Выберите тип счёта" />
              </SelectTrigger>
              <SelectContent>
                {ACCOUNT_TYPE_OPTIONS.map((opt) => {
                  const Icon = getTypeIcon(opt.value)
                  return (
                    <SelectItem key={opt.value} value={opt.value}>
                      <span className="flex items-center gap-2">
                        <Icon className="size-3.5" />
                        {opt.label}
                      </span>
                    </SelectItem>
                  )
                })}
              </SelectContent>
            </Select>
            {errors.type && (
              <p className="text-xs text-destructive">{errors.type}</p>
            )}
          </div>

          {/* Initial Balance */}
          <div className="space-y-2">
            <Label>{editingAccount ? 'Баланс' : 'Начальный баланс'}</Label>
            <div className="relative">
              <Input
                type="number"
                step="100"
                placeholder="0"
                value={form.balance}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, balance: e.target.value }))
                }
                className="pr-8"
              />
              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
                ₽
              </span>
            </div>
          </div>

          {/* ──── Credit card specific fields ──── */}
          {isCreditType && (
            <div className="space-y-4 rounded-xl border border-red-200/60 dark:border-red-900/40 bg-red-50/50 dark:bg-red-950/20 p-4">
              <div className="flex items-center gap-2">
                <div className="flex size-7 items-center justify-center rounded-lg bg-red-100 dark:bg-red-900/40">
                  <CircleDollarSign className="size-3.5 text-red-500" />
                </div>
                <p className="text-sm font-semibold text-red-700 dark:text-red-400">
                  Параметры кредитной карты
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3">
                {/* Credit Limit */}
                <div className="space-y-1.5">
                  <Label className="text-xs">Кредитный лимит</Label>
                  <div className="relative">
                    <Input
                      type="number"
                      min="0"
                      step="1000"
                      placeholder="0"
                      value={form.creditLimit}
                      onChange={(e) =>
                        setForm((prev) => ({ ...prev, creditLimit: e.target.value }))
                      }
                      className="pr-8 text-sm"
                    />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
                      ₽
                    </span>
                  </div>
                </div>

                {/* Interest Rate */}
                <div className="space-y-1.5">
                  <Label className="text-xs">Процентная ставка</Label>
                  <div className="relative">
                    <Input
                      type="number"
                      min="0"
                      step="0.1"
                      placeholder="0"
                      value={form.interestRate}
                      onChange={(e) =>
                        setForm((prev) => ({ ...prev, interestRate: e.target.value }))
                      }
                      className="pr-12 text-sm"
                    />
                    <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
                      % годовых
                    </span>
                  </div>
                </div>

                {/* Grace Period */}
                <div className="space-y-1.5">
                  <Label className="text-xs">Беспроцентный период</Label>
                  <div className="relative">
                    <Input
                      type="number"
                      min="0"
                      max="365"
                      step="1"
                      placeholder="0"
                      value={form.gracePeriodDays}
                      onChange={(e) =>
                        setForm((prev) => ({ ...prev, gracePeriodDays: e.target.value }))
                      }
                      className="pr-12 text-sm"
                    />
                    <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
                      дней
                    </span>
                  </div>
                </div>

                {/* Payment Due Day */}
                <div className="space-y-1.5">
                  <Label className="text-xs">День платежа</Label>
                  <div className="relative">
                    <Input
                      type="number"
                      min="1"
                      max="31"
                      step="1"
                      placeholder="1–31"
                      value={form.paymentDueDay}
                      onChange={(e) =>
                        setForm((prev) => ({ ...prev, paymentDueDay: e.target.value }))
                      }
                      className="pr-12 text-sm"
                    />
                    <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
                      число
                    </span>
                  </div>
                </div>
              </div>

              {/* Minimum Payment - full width */}
              <div className="space-y-1.5">
                <Label className="text-xs">Минимальный платёж</Label>
                <div className="relative">
                  <Input
                    type="number"
                    min="0"
                    step="100"
                    placeholder="0"
                    value={form.minimumPayment}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, minimumPayment: e.target.value }))
                    }
                    className="pr-8 text-sm"
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
                    ₽
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Exclude from balance toggle */}
          <div className="flex items-center justify-between gap-4 rounded-xl border border-border/60 bg-muted/30 p-4">
            <div className="flex items-center gap-3">
              <div className="flex size-8 items-center justify-center rounded-lg bg-muted">
                <Shield className="size-4 text-muted-foreground" />
              </div>
              <div className="space-y-0.5">
                <Label className="text-sm cursor-pointer">Не учитывать в общем балансе</Label>
                <p className="text-xs text-muted-foreground">
                  Счёт не будет включён в общий баланс
                </p>
              </div>
            </div>
            <Switch
              checked={form.excludeFromBalance}
              onCheckedChange={(checked) =>
                setForm((prev) => ({ ...prev, excludeFromBalance: checked }))
              }
            />
          </div>

          {/* Color Picker */}
          <div className="space-y-2">
            <Label>Цвет</Label>
            <div className="flex flex-wrap gap-2.5">
              {ACCOUNT_COLORS.map((color) => (
                <button
                  key={color}
                  type="button"
                  onClick={() => setForm((prev) => ({ ...prev, color }))}
                  className={`flex size-8 items-center justify-center rounded-full transition-all ${
                    form.color === color
                      ? 'ring-2 ring-offset-2 ring-offset-background scale-110'
                      : 'hover:scale-105'
                  }`}
                  style={{
                    backgroundColor: color,
                    ...(form.color === color ? { boxShadow: `0 0 0 2px var(--background), 0 0 0 4px ${color}` } : {}),
                  }}
                  aria-label={`Выбрать цвет ${color}`}
                >
                  {form.color === color && (
                    <svg
                      className="size-4 text-white"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                      strokeWidth={3}
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M5 13l4 4L19 7"
                      />
                    </svg>
                  )}
                </button>
              ))}
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Отмена
          </Button>
          <Button onClick={handleSubmit}>
            {editingAccount ? 'Сохранить' : 'Добавить'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/* ------------------------------------------------------------------ */
/*  Account Card — Redesigned (unchanged)                               */
/* ------------------------------------------------------------------ */
function AccountCard({
  account,
  icon: Icon,
  index,
  onEdit,
  onDelete,
}: {
  account: Account
  icon: React.ComponentType<{ className?: string; style?: React.CSSProperties }>
  index: number
  onEdit: (account: Account) => void
  onDelete: (account: Account) => void
}) {
  const typeLabel = getTypeLabel(account.type)
  const isCredit = account.type === 'credit'
  const isNegative = account.balance < 0

  // Credit utilization calculation
  const creditLimit = account.creditLimit ?? 0
  const creditUsed = isCredit && creditLimit > 0
    ? Math.min(100, Math.round((Math.abs(account.balance) / creditLimit) * 100))
    : 0

  const accentColor = isCredit ? '#ef4444' : account.color

  // Grace period remaining calculation
  const getGraceRemaining = () => {
    if (!isCredit || !account.gracePeriodDays || !account.paymentDueDay) return null
    const now = new Date()
    const dueDay = account.paymentDueDay
    const currentDay = now.getDate()
    const daysUntilDue = dueDay >= currentDay
      ? dueDay - currentDay
      : new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() - currentDay + dueDay
    return daysUntilDue
  }
  const graceRemaining = getGraceRemaining()
  const isGraceWarning = graceRemaining !== null && graceRemaining <= 7 && graceRemaining > 0

  return (
    <motion.div variants={cardVariants}>
      <Card
        className="group relative overflow-hidden transition-all duration-200 hover:shadow-lg hover:-translate-y-0.5 border-0 shadow-sm cursor-pointer"
        onClick={() => {
          window.dispatchEvent(new CustomEvent('finflow-navigate', { detail: 'transactions' }))
          window.dispatchEvent(new CustomEvent('finflow-filter-account', { detail: { accountId: account.id } }))
        }}
      >
        {/* Top color accent line */}
        <div
          className="h-1 w-full transition-all duration-200 group-hover:h-1.5"
          style={{ backgroundColor: accentColor }}
        />

        {/* Content */}
        <CardContent className="p-5">
          {/* Header row: icon + name + actions */}
          <div className="flex items-start justify-between mb-4">
            <div className="flex items-center gap-3 min-w-0">
              <div
                className="flex size-10 shrink-0 items-center justify-center rounded-xl transition-transform duration-200 group-hover:scale-110"
                style={{
                  backgroundColor: `${accentColor}15`,
                }}
              >
                <Icon className="size-5" style={{ color: accentColor }} />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <h3 className="text-sm font-semibold truncate leading-tight">
                    {account.name}
                  </h3>
                  {account.excludeFromBalance && (
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <span className="shrink-0">
                          <EyeOff className="size-3 text-muted-foreground" />
                        </span>
                      </TooltipTrigger>
                      <TooltipContent>
                        Не учитывается в общем балансе
                      </TooltipContent>
                    </Tooltip>
                  )}
                </div>
                <Badge
                  variant="secondary"
                  className="mt-0.5 px-1.5 py-0 text-[10px] font-normal"
                  style={isCredit ? {
                    backgroundColor: `${accentColor}15`,
                    color: accentColor,
                    borderColor: 'transparent',
                  } : undefined}
                >
                  {typeLabel}
                </Badge>
              </div>
            </div>

            {/* Action buttons — appear on hover */}
            <div className="flex items-center gap-0.5 opacity-0 transition-opacity duration-200 group-hover:opacity-100">
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-7 text-muted-foreground hover:text-foreground"
                    onClick={(e) => { e.stopPropagation(); onEdit(account) }}
                  >
                    <Pencil className="size-3.5" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Редактировать</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-7 text-muted-foreground hover:text-destructive"
                    onClick={(e) => { e.stopPropagation(); onDelete(account) }}
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Удалить</TooltipContent>
              </Tooltip>
            </div>
          </div>

          {/* Balance section */}
          <div className="space-y-3">
            <div>
              <p className="text-xs text-muted-foreground mb-1">
                {isCredit ? 'Задолженность' : 'Баланс'}
              </p>
              <p
                className="text-2xl font-bold tracking-tight tabular-nums leading-none"
                style={{ color: isNegative || isCredit ? '#ef4444' : accentColor }}
              >
                {isCredit
                  ? formatCurrency(Math.abs(account.balance))
                  : formatCurrency(account.balance)
                }
              </p>
            </div>

            {/* Credit limit and utilization */}
            {isCredit && creditLimit > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-muted-foreground">
                    Лимит: {formatCurrency(creditLimit)}
                  </span>
                  <span className={`text-xs font-medium ${
                    creditUsed > 80 ? 'text-red-500' : creditUsed > 50 ? 'text-amber-500' : 'text-emerald-500'
                  }`}>
                    {creditUsed}% использовано
                  </span>
                </div>
                <div className="h-2 rounded-full bg-muted overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-500"
                    style={{
                      width: `${creditUsed}%`,
                      backgroundColor: creditUsed > 80 ? '#ef4444' : creditUsed > 50 ? '#f59e0b' : accentColor,
                    }}
                  />
                </div>
              </div>
            )}

            {/* Credit card info pills */}
            {isCredit && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {account.gracePeriodDays != null && account.gracePeriodDays > 0 && (
                  <div className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-medium ${
                    isGraceWarning
                      ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/30 dark:text-amber-400'
                      : 'bg-muted text-muted-foreground'
                  }`}>
                    <Sparkles className="size-2.5" />
                    {graceRemaining !== null
                      ? `${graceRemaining} дн. до окончания льготного`
                      : `${account.gracePeriodDays} дн. льготный период`
                    }
                  </div>
                )}
                {account.interestRate != null && account.interestRate > 0 && (
                  <div className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                    <Percent className="size-2.5" />
                    {account.interestRate}% годовых
                  </div>
                )}
                {account.paymentDueDay != null && account.paymentDueDay > 0 && (
                  <div className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                    <Clock className="size-2.5" />
                    Платёж {account.paymentDueDay}-го числа
                  </div>
                )}
                {account.minimumPayment != null && account.minimumPayment > 0 && (
                  <div className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                    <Banknote className="size-2.5" />
                    Мин. {formatCurrency(account.minimumPayment)}
                  </div>
                )}
              </div>
            )}

            {/* Available balance for regular accounts */}
            {!isCredit && (
              <div className="flex items-center justify-between pt-1">
                <span className="text-[10px] text-muted-foreground">
                  Доступно
                </span>
                <span
                  className="text-xs font-semibold tabular-nums"
                  style={{ color: isNegative ? '#ef4444' : accentColor }}
                >
                  {formatCurrency(account.balance)}
                </span>
              </div>
            )}
          </div>
        </CardContent>
      </Card>
    </motion.div>
  )
}

/* ------------------------------------------------------------------ */
/*  Account List Row (for table view)                                   */
/* ------------------------------------------------------------------ */
function AccountListRow({
  account,
  icon: Icon,
  onEdit,
  onDelete,
}: {
  account: Account
  icon: React.ComponentType<{ className?: string; style?: React.CSSProperties }>
  onEdit: (account: Account) => void
  onDelete: (account: Account) => void
}) {
  const typeLabel = getTypeLabel(account.type)
  const isCredit = account.type === 'credit'
  const isNegative = account.balance < 0

  const creditLimit = account.creditLimit ?? 0
  const creditUsed = isCredit && creditLimit > 0
    ? Math.min(100, Math.round((Math.abs(account.balance) / creditLimit) * 100))
    : 0

  const accentColor = isCredit ? '#ef4444' : account.color

  const handleRowClick = () => {
    window.dispatchEvent(new CustomEvent('finflow-navigate', { detail: 'transactions' }))
    window.dispatchEvent(new CustomEvent('finflow-filter-account', { detail: { accountId: account.id } }))
  }

  return (
    <TableRow
      className={cn(
        'group cursor-pointer transition-colors',
        isCredit && 'border-l-2 border-l-red-400 dark:border-l-red-500'
      )}
      onClick={handleRowClick}
    >
      {/* Color dot */}
      <TableCell className="w-4 pl-4 pr-0">
        <div
          className="size-2.5 rounded-full shrink-0"
          style={{ backgroundColor: accentColor }}
        />
      </TableCell>

      {/* Icon + Name */}
      <TableCell className="min-w-0">
        <div className="flex items-center gap-3">
          <div
            className="flex size-8 shrink-0 items-center justify-center rounded-lg"
            style={{ backgroundColor: `${accentColor}15` }}
          >
            <Icon className="size-4" style={{ color: accentColor }} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-sm font-medium truncate">
                {account.name}
              </span>
              {account.excludeFromBalance && (
                <span className="shrink-0 sm:hidden">
                  <EyeOff className="size-3 text-muted-foreground" />
                </span>
              )}
            </div>
            {/* Mobile-only: type + balance row */}
            <div className="flex items-center gap-2 sm:hidden">
              <Badge
                variant="secondary"
                className="px-1.5 py-0 text-[10px] font-normal"
                style={isCredit ? {
                  backgroundColor: `${accentColor}15`,
                  color: accentColor,
                  borderColor: 'transparent',
                } : undefined}
              >
                {typeLabel}
              </Badge>
              <span
                className="text-sm font-semibold tabular-nums"
                style={{ color: isNegative || isCredit ? '#ef4444' : accentColor }}
              >
                {isCredit
                  ? formatCurrency(Math.abs(account.balance))
                  : formatCurrency(account.balance)
                }
              </span>
            </div>
          </div>
        </div>
      </TableCell>

      {/* Type badge with icon — desktop only */}
      <TableCell className="hidden sm:table-cell">
        <Badge
          variant="secondary"
          className="px-1.5 py-0 text-[10px] font-normal gap-1"
          style={isCredit ? {
            backgroundColor: `${accentColor}15`,
            color: accentColor,
            borderColor: 'transparent',
          } : undefined}
        >
          <Icon className="size-2.5" />
          {typeLabel}
        </Badge>
      </TableCell>

      {/* Balance — desktop only */}
      <TableCell className="hidden sm:table-cell text-right">
        <span
          className="text-sm font-semibold tabular-nums"
          style={{ color: isNegative || isCredit ? '#ef4444' : accentColor }}
        >
          {isCredit
            ? formatCurrency(Math.abs(account.balance))
            : formatCurrency(account.balance)
          }
        </span>
      </TableCell>

      {/* Status indicators — desktop only */}
      <TableCell className="hidden md:table-cell">
        <div className="flex items-center gap-1.5">
          {account.excludeFromBalance && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Badge variant="outline" className="px-1.5 py-0 text-[10px] font-normal gap-1 text-muted-foreground border-muted-foreground/30">
                  <EyeOff className="size-2.5" />
                  Не в балансе
                </Badge>
              </TooltipTrigger>
              <TooltipContent>Не учитывается в общем балансе</TooltipContent>
            </Tooltip>
          )}
          {isCredit && (
            <Badge variant="outline" className="px-1.5 py-0 text-[10px] font-normal gap-1 text-red-500 border-red-300 dark:border-red-800">
              <CircleDollarSign className="size-2.5" />
              Кредит
            </Badge>
          )}
        </div>
      </TableCell>

      {/* Credit info — desktop only */}
      <TableCell className="hidden lg:table-cell">
        {isCredit && creditLimit > 0 ? (
          <div className="flex items-center gap-2 min-w-[120px]">
            <div className="h-1.5 w-16 rounded-full bg-muted overflow-hidden shrink-0">
              <div
                className="h-full rounded-full transition-all duration-500"
                style={{
                  width: `${creditUsed}%`,
                  backgroundColor: creditUsed > 80 ? '#ef4444' : creditUsed > 50 ? '#f59e0b' : accentColor,
                }}
              />
            </div>
            <span className={`text-[10px] font-medium tabular-nums shrink-0 ${
              creditUsed > 80 ? 'text-red-500' : creditUsed > 50 ? 'text-amber-500' : 'text-emerald-500'
            }`}>
              {creditUsed}%
            </span>
            <span className="text-[10px] text-muted-foreground truncate">
              из {formatCurrency(creditLimit)}
            </span>
          </div>
        ) : isCredit ? (
          <span className="text-xs text-muted-foreground">—</span>
        ) : null}
      </TableCell>

      {/* Actions */}
      <TableCell className="w-24 text-right pr-4">
        <div className="flex items-center justify-end gap-0.5 opacity-0 transition-opacity duration-200 group-hover:opacity-100">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="size-7 text-muted-foreground hover:text-foreground"
                onClick={(e) => { e.stopPropagation(); onEdit(account) }}
              >
                <Pencil className="size-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Редактировать</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="size-7 text-muted-foreground hover:text-destructive"
                onClick={(e) => { e.stopPropagation(); onDelete(account) }}
              >
                <Trash2 className="size-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Удалить</TooltipContent>
          </Tooltip>
        </div>
      </TableCell>
    </TableRow>
  )
}

/* ------------------------------------------------------------------ */
/*  Sortable Header Cell                                                */
/* ------------------------------------------------------------------ */
function SortableTableHead({
  label,
  field,
  sortField,
  sortDirection,
  onSort,
  className,
  align = 'left',
}: {
  label: string
  field: SortField
  sortField: SortField
  sortDirection: SortDirection
  onSort: (field: SortField) => void
  className?: string
  align?: 'left' | 'right'
}) {
  const isActive = sortField === field
  return (
    <TableHead
      className={cn(
        'cursor-pointer select-none hover:text-foreground transition-colors',
        align === 'right' && 'text-right',
        className
      )}
      onClick={() => onSort(field)}
    >
      <div className={cn('flex items-center gap-1', align === 'right' && 'justify-end')}>
        <span>{label}</span>
        {isActive ? (
          sortDirection === 'asc' ? (
            <ArrowUp className="size-3" />
          ) : (
            <ArrowDown className="size-3" />
          )
        ) : (
          <ArrowUpDown className="size-3 opacity-30" />
        )}
      </div>
    </TableHead>
  )
}

/* ------------------------------------------------------------------ */
/*  Accounts Table (list view)                                          */
/* ------------------------------------------------------------------ */
function AccountsTable({
  accounts,
  onEdit,
  onDelete,
}: {
  accounts: Account[]
  onEdit: (account: Account) => void
  onDelete: (account: Account) => void
}) {
  const [sortField, setSortField] = useState<SortField>('name')
  const [sortDirection, setSortDirection] = useState<SortDirection>('asc')
  const [typeFilter, setTypeFilter] = useState<AccountType | 'all'>('all')

  const handleSort = useCallback((field: SortField) => {
    if (sortField === field) {
      setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortField(field)
      setSortDirection('asc')
    }
  }, [sortField])

  const filteredAccounts = useMemo(() => {
    let result = typeFilter === 'all' ? accounts : accounts.filter((a) => a.type === typeFilter)
    result = [...result].sort((a, b) => {
      let cmp = 0
      switch (sortField) {
        case 'name':
          cmp = a.name.localeCompare(b.name, 'ru')
          break
        case 'balance':
          cmp = a.balance - b.balance
          break
        case 'type':
          cmp = a.type.localeCompare(b.type)
          break
      }
      return sortDirection === 'asc' ? cmp : -cmp
    })
    return result
  }, [accounts, typeFilter, sortField, sortDirection])

  // Compute unique types present in accounts for the filter
  const availableTypes = useMemo(() => {
    const types = new Set(accounts.map((a) => a.type))
    return ACCOUNT_TYPE_OPTIONS.filter((opt) => types.has(opt.value))
  }, [accounts])

  return (
    <div className="space-y-3">
      {/* Filter bar */}
      {availableTypes.length > 1 && (
        <div className="flex items-center gap-2">
          <Filter className="size-3.5 text-muted-foreground" />
          <Select
            value={typeFilter}
            onValueChange={(val) => setTypeFilter(val as AccountType | 'all')}
          >
            <SelectTrigger className="h-8 w-[160px] text-xs">
              <SelectValue placeholder="Все типы" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Все типы</SelectItem>
              {availableTypes.map((opt) => {
                const Icon = getTypeIcon(opt.value)
                return (
                  <SelectItem key={opt.value} value={opt.value}>
                    <span className="flex items-center gap-2">
                      <Icon className="size-3" />
                      {opt.label}
                    </span>
                  </SelectItem>
                )
              })}
            </SelectContent>
          </Select>
          {typeFilter !== 'all' && (
            <Button
              variant="ghost"
              size="sm"
              className="h-7 text-xs text-muted-foreground"
              onClick={() => setTypeFilter('all')}
            >
              Сбросить
            </Button>
          )}
        </div>
      )}

      {/* Table */}
      <div className="rounded-xl border bg-card shadow-sm overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="w-4 pl-4 pr-0" />
              <SortableTableHead
                label="Счёт"
                field="name"
                sortField={sortField}
                sortDirection={sortDirection}
                onSort={handleSort}
              />
              <SortableTableHead
                label="Тип"
                field="type"
                sortField={sortField}
                sortDirection={sortDirection}
                onSort={handleSort}
                className="hidden sm:table-cell"
              />
              <SortableTableHead
                label="Баланс"
                field="balance"
                sortField={sortField}
                sortDirection={sortDirection}
                onSort={handleSort}
                className="hidden sm:table-cell"
                align="right"
              />
              <TableHead className="hidden md:table-cell">Статус</TableHead>
              <TableHead className="hidden lg:table-cell">Кредит</TableHead>
              <TableHead className="w-24 pr-4" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredAccounts.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="h-24 text-center text-muted-foreground">
                  {typeFilter !== 'all'
                    ? 'Нет счетов выбранного типа'
                    : 'Нет счетов'
                  }
                </TableCell>
              </TableRow>
            ) : (
              filteredAccounts.map((account) => {
                const Icon = getTypeIcon(account.type)
                return (
                  <AccountListRow
                    key={account.id}
                    account={account}
                    icon={Icon}
                    onEdit={onEdit}
                    onDelete={onDelete}
                  />
                )
              })
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/*  View Toggle Component                                               */
/* ------------------------------------------------------------------ */
function ViewToggle({
  view,
  onChange,
}: {
  view: 'card' | 'list'
  onChange: (view: 'card' | 'list') => void
}) {
  return (
    <div className="flex items-center rounded-lg border bg-muted/50 p-0.5">
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant={view === 'card' ? 'secondary' : 'ghost'}
            size="icon"
            className="size-7"
            onClick={() => onChange('card')}
          >
            <LayoutGrid className="size-3.5" />
          </Button>
        </TooltipTrigger>
        <TooltipContent>Карточки</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant={view === 'list' ? 'secondary' : 'ghost'}
            size="icon"
            className="size-7"
            onClick={() => onChange('list')}
          >
            <List className="size-3.5" />
          </Button>
        </TooltipTrigger>
        <TooltipContent>Список</TooltipContent>
      </Tooltip>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/*  Main Accounts Tab                                                   */
/* ------------------------------------------------------------------ */
export function AccountsTab() {
  const hydrated = useHydrated()
  const { accounts, transactions, addAccount, updateAccount, deleteAccount } = useFinanceStore()

  /* ---- View toggle with localStorage ---- */
  const [view, setView] = useState<'card' | 'list'>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem(VIEW_STORAGE_KEY)
      if (saved === 'card' || saved === 'list') return saved
    }
    return 'list'
  })

  const handleViewChange = useCallback((newView: 'card' | 'list') => {
    setView(newView)
    localStorage.setItem(VIEW_STORAGE_KEY, newView)
  }, [])

  /* ---- Dialogs ---- */
  const [formOpen, setFormOpen] = useState(false)
  const [editingAccount, setEditingAccount] = useState<Account | null>(null)
  const [deletingAccount, setDeletingAccount] = useState<Account | null>(null)

  /* ---- Derived data ---- */
  const totalBalance = useMemo(() => getTotalBalance(accounts), [accounts])
  const balanceChangeInfo = useMemo(() => getBalanceChange(accounts, transactions), [accounts, transactions])
  const accountTypeSummary = useMemo(() => getAccountTypeSummary(accounts), [accounts])

  // Separate accounts by type for visual grouping (card view)
  const regularAccounts = useMemo(() => accounts.filter(a => a.type !== 'credit'), [accounts])
  const creditAccounts = useMemo(() => accounts.filter(a => a.type === 'credit'), [accounts])

  const handleAdd = useCallback(() => {
    setEditingAccount(null)
    setFormOpen(true)
  }, [])

  const handleEdit = useCallback((account: Account) => {
    setEditingAccount(account)
    setFormOpen(true)
  }, [])

  const handleDelete = useCallback((account: Account) => {
    setDeletingAccount(account)
  }, [])

  const confirmDelete = useCallback(() => {
    if (deletingAccount) {
      deleteAccount(deletingAccount.id)
      setDeletingAccount(null)
    }
  }, [deletingAccount, deleteAccount])

  /* ---- Skeleton before hydration ---- */
  if (!hydrated) {
    return (
      <div className="space-y-6">
        <Card>
          <CardContent className="p-6">
            <div className="flex items-center justify-between">
              <div>
                <Skeleton className="h-3.5 w-24 mb-2" />
                <Skeleton className="h-9 w-48 mb-1" />
                <Skeleton className="h-3 w-16" />
              </div>
              <Skeleton className="h-10 w-36" />
            </div>
          </CardContent>
        </Card>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <Card key={i}>
              <div className="h-1 w-full bg-muted" />
              <CardContent className="p-5">
                <div className="flex items-center gap-3 mb-4">
                  <Skeleton className="size-10 rounded-xl" />
                  <div className="space-y-1.5">
                    <Skeleton className="h-4 w-28" />
                    <Skeleton className="h-4 w-16" />
                  </div>
                </div>
                <Skeleton className="h-3 w-12 mb-1" />
                <Skeleton className="h-7 w-32" />
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    )
  }

  return (
    <motion.div
      className="space-y-6"
      variants={containerVariants}
      initial="hidden"
      animate="visible"
    >
      {/* ─────────── Total Balance Header ─────────── */}
      <motion.div variants={balanceVariants}>
        <Card className="relative overflow-hidden border-0 shadow-sm">
          {/* Background gradient */}
          <div
            className="absolute inset-0 opacity-[0.06] pointer-events-none"
            style={{
              background: `linear-gradient(135deg, ${accounts.length > 0 ? accounts[0].color : '#10b981'} 0%, transparent 60%)`,
            }}
          />
          <CardContent className="relative flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-6">
            <div>
              <p className="text-sm font-medium text-muted-foreground">
                Общий баланс
              </p>
              <p className="mt-1 text-3xl font-bold tracking-tight sm:text-4xl tabular-nums">
                {formatCurrency(totalBalance)}
              </p>
              <div className="mt-1.5 flex items-center gap-2 flex-wrap">
                {/* Account type summary */}
                <p className="text-xs text-muted-foreground">
                  {accountTypeSummary.map((s) => `${s.count} ${s.label}`).join(' · ')}
                </p>
                {/* Total change indicator */}
                {balanceChangeInfo.change !== 0 && (
                  <span className="flex items-center gap-0.5 text-xs font-medium">
                    {balanceChangeInfo.change > 0 ? (
                      <>
                        <ArrowUpRight className="size-3 text-emerald-500" />
                        <span className="text-emerald-500">
                          +{formatCurrency(balanceChangeInfo.change)}
                        </span>
                      </>
                    ) : (
                      <>
                        <ArrowDownRight className="size-3 text-red-500" />
                        <span className="text-red-500">
                          {formatCurrency(balanceChangeInfo.change)}
                        </span>
                      </>
                    )}
                    <span className="text-muted-foreground">за месяц</span>
                  </span>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <ViewToggle view={view} onChange={handleViewChange} />
              <Button onClick={handleAdd}>
                <Plus className="mr-1.5 size-4" />
                Добавить счёт
              </Button>
            </div>
          </CardContent>
        </Card>
      </motion.div>

      {/* ─────────── Accounts Content ─────────── */}
      {accounts.length === 0 ? (
        <motion.div variants={cardVariants}>
          <Card className="border-0 shadow-sm">
            <CardContent className="flex flex-col items-center justify-center py-16 text-muted-foreground">
              <Building2 className="mb-3 size-10 opacity-30" />
              <p className="text-sm font-medium">Нет счетов</p>
              <p className="mt-1 text-xs">
                Добавьте первый счёт, чтобы начать отслеживание
              </p>
              <Button
                variant="outline"
                size="sm"
                className="mt-4"
                onClick={handleAdd}
              >
                <Plus className="mr-1.5 size-3.5" />
                Добавить счёт
              </Button>
            </CardContent>
          </Card>
        </motion.div>
      ) : view === 'card' ? (
        /* ─────────── Card View (original) ─────────── */
        <>
          {/* Regular accounts section */}
          {regularAccounts.length > 0 && (
            <motion.div
              className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
              variants={containerVariants}
              initial="hidden"
              animate="visible"
            >
              <AnimatePresence mode="popLayout">
                {regularAccounts.map((account, index) => {
                  const Icon = getTypeIcon(account.type)
                  return (
                    <AccountCard
                      key={account.id}
                      account={account}
                      icon={Icon}
                      index={index}
                      onEdit={handleEdit}
                      onDelete={handleDelete}
                    />
                  )
                })}
              </AnimatePresence>
            </motion.div>
          )}

          {/* Credit accounts section */}
          {creditAccounts.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <CircleDollarSign className="size-4 text-red-500" />
                <h2 className="text-sm font-semibold text-foreground">Кредитные карты</h2>
                <Badge variant="secondary" className="text-[10px] px-1.5 py-0">
                  {creditAccounts.length}
                </Badge>
              </div>
              <motion.div
                className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
                variants={containerVariants}
                initial="hidden"
                animate="visible"
              >
                <AnimatePresence mode="popLayout">
                  {creditAccounts.map((account, index) => {
                    const Icon = getTypeIcon(account.type)
                    return (
                      <AccountCard
                        key={account.id}
                        account={account}
                        icon={Icon}
                        index={index}
                        onEdit={handleEdit}
                        onDelete={handleDelete}
                      />
                    )
                  })}
                </AnimatePresence>
              </motion.div>
            </div>
          )}
        </>
      ) : (
        /* ─────────── List/Table View ─────────── */
        <AccountsTable
          accounts={accounts}
          onEdit={handleEdit}
          onDelete={handleDelete}
        />
      )}

      {/* ─────────── Add/Edit Dialog ─────────── */}
      <AccountFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        editingAccount={editingAccount}
      />

      {/* ─────────── Delete Confirmation ─────────── */}
      <AlertDialog
        open={deletingAccount !== null}
        onOpenChange={(open) => {
          if (!open) setDeletingAccount(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Удалить счёт?</AlertDialogTitle>
            <AlertDialogDescription>
              {deletingAccount && (
                <>
                  Счёт &laquo;{deletingAccount.name}&raquo; будет удалён.
                  Все транзакции этого счёта будут также удалены. Это действие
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
    </motion.div>
  )
}
