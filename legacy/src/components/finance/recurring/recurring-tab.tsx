'use client'

import React, { useState, useMemo } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import {
  Plus,
  Pencil,
  Trash2,
  CalendarClock,
  Repeat,
  ToggleLeft,
  ToggleRight,
} from 'lucide-react'
import { format, addDays, addWeeks, addMonths, addYears } from 'date-fns'
import { ru as ruLocale } from 'date-fns/locale'

import { useFinanceStore } from '@/lib/finance/store'
import { formatCurrency, getCategoryName, getCategoryColor } from '@/lib/finance/utils'
import type { RecurringTransaction } from '@/lib/finance/types'

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Switch } from '@/components/ui/switch'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useToast } from '@/hooks/use-toast'

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */

const FREQUENCY_LABELS: Record<RecurringTransaction['frequency'], string> = {
  daily: 'Ежедневно',
  weekly: 'Еженедельно',
  monthly: 'Ежемесячно',
  yearly: 'Ежегодно',
}

const WEEKDAY_LABELS = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб']

function getNextOccurrence(rt: RecurringTransaction): Date | null {
  if (!rt.isActive) return null
  if (rt.endDate && new Date(rt.endDate) < new Date()) return null

  const today = new Date()
  const lastGen = rt.lastGenerated ? new Date(rt.lastGenerated) : new Date(rt.startDate)

  let next: Date
  switch (rt.frequency) {
    case 'daily':
      next = addDays(lastGen, 1)
      break
    case 'weekly':
      next = addWeeks(lastGen, 1)
      break
    case 'monthly':
      next = addMonths(lastGen, 1)
      break
    case 'yearly':
      next = addYears(lastGen, 1)
      break
  }

  // If next occurrence is in the past (e.g., we're past the generation date), use today
  if (next < today) {
    // For monthly with dayOfMonth, try to find the next upcoming date
    if (rt.frequency === 'monthly' && rt.dayOfMonth) {
      const thisMonth = new Date(today.getFullYear(), today.getMonth(), rt.dayOfMonth)
      if (thisMonth >= today) {
        next = thisMonth
      } else {
        next = new Date(today.getFullYear(), today.getMonth() + 1, rt.dayOfMonth)
      }
    } else if (rt.frequency === 'weekly' && rt.dayOfWeek !== undefined) {
      // Find next day of week
      const diff = (rt.dayOfWeek - today.getDay() + 7) % 7
      next = addDays(today, diff === 0 ? 7 : diff)
    } else {
      next = today
    }
  }

  return next
}

/* ------------------------------------------------------------------ */
/*  Recurring Form Dialog                                              */
/* ------------------------------------------------------------------ */

function RecurringFormDialog({
  open,
  onOpenChange,
  recurring,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  recurring: RecurringTransaction | null
}) {
  const { categories, accounts, addRecurringTransaction, updateRecurringTransaction } = useFinanceStore()

  const [type, setType] = useState<'income' | 'expense'>(recurring?.type === 'income' ? 'income' : 'expense')
  const [amount, setAmount] = useState(recurring?.amount?.toString() || '')
  const [description, setDescription] = useState(recurring?.description || '')
  const [categoryId, setCategoryId] = useState(recurring?.categoryId || '')
  const [accountId, setAccountId] = useState(recurring?.accountId || '')
  const [frequency, setFrequency] = useState<RecurringTransaction['frequency']>(recurring?.frequency || 'monthly')
  const [dayOfWeek, setDayOfWeek] = useState(recurring?.dayOfWeek?.toString() || '1')
  const [dayOfMonth, setDayOfMonth] = useState(recurring?.dayOfMonth?.toString() || '1')
  const [startDate, setStartDate] = useState(recurring?.startDate || format(new Date(), 'yyyy-MM-dd'))
  const [endDate, setEndDate] = useState(recurring?.endDate || '')
  const [isActive, setIsActive] = useState(recurring?.isActive ?? true)

  // Reset form when dialog opens/closes or when recurring changes
  const [formKey, setFormKey] = useState(0)
  React.useEffect(() => {
    if (open) {
      setType(recurring?.type === 'income' ? 'income' : 'expense')
      setAmount(recurring?.amount?.toString() || '')
      setDescription(recurring?.description || '')
      setCategoryId(recurring?.categoryId || '')
      setAccountId(recurring?.accountId || '')
      setFrequency(recurring?.frequency || 'monthly')
      setDayOfWeek(recurring?.dayOfWeek?.toString() || '1')
      setDayOfMonth(recurring?.dayOfMonth?.toString() || '1')
      setStartDate(recurring?.startDate || format(new Date(), 'yyyy-MM-dd'))
      setEndDate(recurring?.endDate || '')
      setIsActive(recurring?.isActive ?? true)
      setFormKey((k) => k + 1)
    }
  }, [open, recurring])

  const filteredCategories = useMemo(
    () => categories.filter((c) => c.type === type),
    [categories, type]
  )

  const handleSubmit = () => {
    if (!amount || !description || !categoryId || !accountId) return

    const data = {
      type,
      amount: Number(amount),
      description,
      categoryId,
      accountId,
      frequency,
      dayOfWeek: frequency === 'weekly' ? Number(dayOfWeek) : undefined,
      dayOfMonth: frequency === 'monthly' || frequency === 'yearly' ? Number(dayOfMonth) : undefined,
      startDate,
      endDate: endDate || undefined,
      isActive,
    }

    if (recurring) {
      updateRecurringTransaction(recurring.id, data)
    } else {
      addRecurringTransaction(data)
    }

    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {recurring ? 'Редактировать повторяющуюся транзакцию' : 'Новая повторяющаяся транзакция'}
          </DialogTitle>
        </DialogHeader>

        <div key={formKey} className="space-y-4 pt-2">
          {/* Type selector */}
          <div className="space-y-2">
            <Label>Тип</Label>
            <div className="flex gap-2">
              <Button
                type="button"
                variant={type === 'expense' ? 'default' : 'outline'}
                size="sm"
                className="flex-1"
                onClick={() => {
                  setType('expense')
                  setCategoryId('')
                }}
              >
                Расход
              </Button>
              <Button
                type="button"
                variant={type === 'income' ? 'default' : 'outline'}
                size="sm"
                className="flex-1"
                onClick={() => {
                  setType('income')
                  setCategoryId('')
                }}
              >
                Доход
              </Button>
            </div>
          </div>

          {/* Amount */}
          <div className="space-y-2">
            <Label>Сумма (₽)</Label>
            <Input
              type="number"
              min="0"
              step="1"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0"
            />
          </div>

          {/* Description */}
          <div className="space-y-2">
            <Label>Описание</Label>
            <Input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Например: Аренда квартиры"
            />
          </div>

          {/* Category */}
          <div className="space-y-2">
            <Label>Категория</Label>
            <Select value={categoryId} onValueChange={setCategoryId}>
              <SelectTrigger>
                <SelectValue placeholder="Выберите категорию" />
              </SelectTrigger>
              <SelectContent>
                {filteredCategories.map((cat) => (
                  <SelectItem key={cat.id} value={cat.id}>
                    {cat.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Account */}
          <div className="space-y-2">
            <Label>Счёт</Label>
            <Select value={accountId} onValueChange={setAccountId}>
              <SelectTrigger>
                <SelectValue placeholder="Выберите счёт" />
              </SelectTrigger>
              <SelectContent>
                {accounts.map((acc) => (
                  <SelectItem key={acc.id} value={acc.id}>
                    {acc.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Frequency */}
          <div className="space-y-2">
            <Label>Частота</Label>
            <Select value={frequency} onValueChange={(v) => setFrequency(v as RecurringTransaction['frequency'])}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="daily">Ежедневно</SelectItem>
                <SelectItem value="weekly">Еженедельно</SelectItem>
                <SelectItem value="monthly">Ежемесячно</SelectItem>
                <SelectItem value="yearly">Ежегодно</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Day of week (for weekly) */}
          {frequency === 'weekly' && (
            <div className="space-y-2">
              <Label>День недели</Label>
              <Select value={dayOfWeek} onValueChange={setDayOfWeek}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {WEEKDAY_LABELS.map((label, idx) => (
                    <SelectItem key={idx} value={idx.toString()}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {/* Day of month (for monthly/yearly) */}
          {(frequency === 'monthly' || frequency === 'yearly') && (
            <div className="space-y-2">
              <Label>День месяца</Label>
              <Input
                type="number"
                min="1"
                max="31"
                value={dayOfMonth}
                onChange={(e) => setDayOfMonth(e.target.value)}
                placeholder="1-31"
              />
            </div>
          )}

          {/* Start date */}
          <div className="space-y-2">
            <Label>Дата начала</Label>
            <Input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
            />
          </div>

          {/* End date (optional) */}
          <div className="space-y-2">
            <Label>Дата окончания (необязательно)</Label>
            <Input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
            />
          </div>

          {/* Active toggle */}
          <div className="flex items-center justify-between">
            <Label>Активна</Label>
            <Switch checked={isActive} onCheckedChange={setIsActive} />
          </div>

          {/* Submit */}
          <Button
            className="w-full"
            onClick={handleSubmit}
            disabled={!amount || !description || !categoryId || !accountId}
          >
            {recurring ? 'Сохранить' : 'Создать'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

/* ------------------------------------------------------------------ */
/*  Delete Confirmation Dialog                                         */
/* ------------------------------------------------------------------ */

function DeleteRecurringDialog({
  open,
  onOpenChange,
  recurring,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  recurring: RecurringTransaction | null
}) {
  const { deleteRecurringTransaction } = useFinanceStore()

  const handleDelete = () => {
    if (recurring) {
      deleteRecurringTransaction(recurring.id)
    }
    onOpenChange(false)
  }

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Удалить повторяющуюся транзакцию?</AlertDialogTitle>
          <AlertDialogDescription>
            Повторяющаяся транзакция &laquo;{recurring?.description}&raquo; будет удалена.
            Уже созданные транзакции затронуты не будут.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Отмена</AlertDialogCancel>
          <AlertDialogAction onClick={handleDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
            Удалить
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

/* ------------------------------------------------------------------ */
/*  Main Dialog: RecurringTransactionsDialog                          */
/* ------------------------------------------------------------------ */

export function RecurringTransactionsDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const {
    recurringTransactions,
    categories,
    accounts,
    toggleRecurringTransaction,
  } = useFinanceStore()
  const { toast } = useToast()

  const [formOpen, setFormOpen] = useState(false)
  const [editingRt, setEditingRt] = useState<RecurringTransaction | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<RecurringTransaction | null>(null)

  const handleAdd = () => {
    setEditingRt(null)
    setFormOpen(true)
  }

  const handleEdit = (rt: RecurringTransaction) => {
    setEditingRt(rt)
    setFormOpen(true)
  }

  const handleToggle = (rt: RecurringTransaction) => {
    toggleRecurringTransaction(rt.id)
    toast({
      title: rt.isActive ? 'Повторяющаяся транзакция приостановлена' : 'Повторяющаяся транзакция возобновлена',
      description: rt.description,
    })
  }

  // Sort: active first, then by next occurrence
  const sortedRecurring = useMemo(() => {
    return [...recurringTransactions].sort((a, b) => {
      if (a.isActive && !b.isActive) return -1
      if (!a.isActive && b.isActive) return 1
      return 0
    })
  }, [recurringTransactions])

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-2xl max-h-[85vh] overflow-hidden flex flex-col">
          <DialogHeader>
            <div className="flex items-center justify-between">
              <DialogTitle className="flex items-center gap-2">
                <Repeat className="size-5 text-primary" />
                Повторяющиеся транзакции
              </DialogTitle>
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5"
                onClick={handleAdd}
              >
                <Plus className="size-3.5" />
                Добавить
              </Button>
            </div>
          </DialogHeader>

          <div className="flex-1 overflow-y-auto -mx-6 px-6">
            {sortedRecurring.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-12 text-center">
                <Repeat className="size-12 text-muted-foreground/30 mb-3" />
                <p className="text-sm text-muted-foreground mb-1">
                  Нет повторяющихся транзакций
                </p>
                <p className="text-xs text-muted-foreground/70 mb-4">
                  Создайте автоматические платежи, чтобы не забывать о регулярных расходах
                </p>
                <Button variant="outline" size="sm" className="gap-1.5" onClick={handleAdd}>
                  <Plus className="size-3.5" />
                  Создать
                </Button>
              </div>
            ) : (
              <div className="space-y-3 pb-4">
                <AnimatePresence mode="popLayout">
                  {sortedRecurring.map((rt) => {
                    const catName = getCategoryName(categories, rt.categoryId)
                    const catColor = getCategoryColor(categories, rt.categoryId)
                    const accName = accounts.find((a) => a.id === rt.accountId)?.name || ''
                    const nextOccurrence = getNextOccurrence(rt)
                    const borderColor = rt.type === 'income' ? '#10b981' : '#ef4444'

                    return (
                      <motion.div
                        key={rt.id}
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, scale: 0.95 }}
                        transition={{ type: 'spring', stiffness: 260, damping: 24 }}
                        className="group relative rounded-xl border border-border/50 p-4 transition-all duration-200 hover:border-border hover:shadow-sm"
                        style={{
                          borderLeftWidth: 3,
                          borderLeftColor: borderColor,
                        }}
                      >
                        <div className="flex items-start gap-3">
                          {/* Icon */}
                          <div
                            className="flex size-9 shrink-0 items-center justify-center rounded-lg mt-0.5"
                            style={{ backgroundColor: `${catColor}18` }}
                          >
                            <CalendarClock className="size-4" style={{ color: catColor }} />
                          </div>

                          {/* Content */}
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 mb-1">
                              <span className="text-sm font-semibold truncate">
                                {rt.description}
                              </span>
                              <Badge
                                variant="secondary"
                                className="shrink-0 px-1.5 py-0 text-[10px]"
                              >
                                {FREQUENCY_LABELS[rt.frequency]}
                              </Badge>
                              {!rt.isActive && (
                                <Badge
                                  variant="outline"
                                  className="shrink-0 px-1.5 py-0 text-[10px] text-muted-foreground"
                                >
                                  Пауза
                                </Badge>
                              )}
                            </div>

                            <div className="flex items-center gap-1.5 text-xs text-muted-foreground mb-1">
                              <span>{catName}</span>
                              <span className="text-border">·</span>
                              <span>{accName}</span>
                              {(rt.frequency === 'monthly' || rt.frequency === 'yearly') && rt.dayOfMonth && (
                                <>
                                  <span className="text-border">·</span>
                                  <span>{rt.dayOfMonth} числа</span>
                                </>
                              )}
                              {rt.frequency === 'weekly' && rt.dayOfWeek !== undefined && (
                                <>
                                  <span className="text-border">·</span>
                                  <span>{WEEKDAY_LABELS[rt.dayOfWeek]}</span>
                                </>
                              )}
                            </div>

                            {nextOccurrence && (
                              <div className="flex items-center gap-1 text-xs text-muted-foreground">
                                <CalendarClock className="size-3" />
                                <span>
                                  Следующая: {format(nextOccurrence, 'd MMM yyyy', { locale: ruLocale })}
                                </span>
                              </div>
                            )}
                          </div>

                          {/* Amount */}
                          <div className="text-right shrink-0">
                            <span
                              className="text-sm font-bold tabular-nums"
                              style={{ color: borderColor }}
                            >
                              {rt.type === 'income' ? '+' : '−'}{formatCurrency(rt.amount)}
                            </span>
                          </div>
                        </div>

                        {/* Actions row */}
                        <div className="flex items-center justify-between mt-3 pt-2 border-t border-border/30">
                          {/* Active toggle */}
                          <div className="flex items-center gap-2">
                            {rt.isActive ? (
                              <ToggleRight
                                className="size-5 text-primary cursor-pointer"
                                onClick={() => handleToggle(rt)}
                              />
                            ) : (
                              <ToggleLeft
                                className="size-5 text-muted-foreground cursor-pointer"
                                onClick={() => handleToggle(rt)}
                              />
                            )}
                            <span className="text-xs text-muted-foreground">
                              {rt.isActive ? 'Активна' : 'Приостановлена'}
                            </span>
                            {rt.isActive && (
                              <span className="relative flex size-2">
                                <span className="absolute inline-flex size-full animate-ping rounded-full bg-primary opacity-50" />
                                <span className="relative inline-flex size-2 rounded-full bg-primary" />
                              </span>
                            )}
                          </div>

                          {/* Edit / Delete */}
                          <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                            <Button
                              variant="ghost"
                              size="icon"
                              className="size-7 text-muted-foreground hover:text-foreground"
                              onClick={() => handleEdit(rt)}
                            >
                              <Pencil className="size-3" />
                              <span className="sr-only">Редактировать</span>
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="size-7 text-muted-foreground hover:text-destructive"
                              onClick={() => setDeleteTarget(rt)}
                            >
                              <Trash2 className="size-3" />
                              <span className="sr-only">Удалить</span>
                            </Button>
                          </div>
                        </div>
                      </motion.div>
                    )
                  })}
                </AnimatePresence>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Form Dialog */}
      <RecurringFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        recurring={editingRt}
      />

      {/* Delete Confirmation */}
      <DeleteRecurringDialog
        open={!!deleteTarget}
        onOpenChange={(open) => { if (!open) setDeleteTarget(null) }}
        recurring={deleteTarget}
      />
    </>
  )
}
