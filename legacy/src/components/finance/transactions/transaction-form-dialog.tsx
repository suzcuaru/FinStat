'use client'

import React, { useState, useMemo, useCallback } from 'react'
import { format } from 'date-fns'
import { ru } from 'date-fns/locale'
import { CalendarIcon } from 'lucide-react'

import { useFinanceStore } from '@/lib/finance/store'
import { Transaction, TransactionType } from '@/lib/finance/types'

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
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { PeriodSelector } from '@/components/finance/ui/period-selector'

/* ------------------------------------------------------------------ */
/*  Types                                                               */
/* ------------------------------------------------------------------ */
interface FormData {
  type: TransactionType
  amount: string
  description: string
  categoryId: string
  accountId: string
  toAccountId: string
  date: string
}

const initialFormData: FormData = {
  type: 'expense',
  amount: '',
  description: '',
  categoryId: '',
  accountId: '',
  toAccountId: '',
  date: format(new Date(), 'yyyy-MM-dd'),
}

const TYPE_OPTIONS = [
  { value: 'expense' as const, label: 'Расход', activeClass: 'bg-red-500/10 text-red-600 border-red-400' },
  { value: 'income' as const, label: 'Доход', activeClass: 'bg-emerald-500/10 text-emerald-600 border-emerald-400' },
  { value: 'transfer' as const, label: 'Перевод', activeClass: 'bg-blue-500/10 text-blue-600 border-blue-400' },
]

/* ------------------------------------------------------------------ */
/*  Transaction Form Dialog                                             */
/* ------------------------------------------------------------------ */
export function TransactionFormDialog({
  open,
  onOpenChange,
  editingTransaction,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  editingTransaction: Transaction | null
}) {
  const { accounts, categories, addTransaction, updateTransaction } = useFinanceStore()
  const [form, setForm] = useState<FormData>(initialFormData)
  const [errors, setErrors] = useState<Partial<Record<keyof FormData, string>>>({})

  // Reset form when dialog opens / editing transaction changes
  React.useEffect(() => {
    if (open) {
      if (editingTransaction) {
        setForm({
          type: editingTransaction.type,
          amount: String(editingTransaction.amount),
          description: editingTransaction.description,
          categoryId: editingTransaction.categoryId,
          accountId: editingTransaction.accountId,
          toAccountId: editingTransaction.toAccountId ?? '',
          date: format(new Date(editingTransaction.date), 'yyyy-MM-dd'),
        })
      } else {
        setForm({
          ...initialFormData,
          accountId: accounts.length > 0 ? accounts[0].id : '',
          date: format(new Date(), 'yyyy-MM-dd'),
        })
      }
      setErrors({})
    }
  }, [open, editingTransaction, accounts])

  const filteredCategories = useMemo(() => {
    if (form.type === 'transfer') return categories.filter((c) => c.type === 'expense')
    return categories.filter((c) => c.type === form.type)
  }, [categories, form.type])

  const handleTypeChange = useCallback((newType: TransactionType) => {
    setForm((prev) => ({
      ...prev,
      type: newType,
      categoryId: '', // Reset category when type changes
    }))
  }, [])

  const validate = useCallback((): boolean => {
    const newErrors: Partial<Record<keyof FormData, string>> = {}
    if (!form.amount || Number(form.amount) <= 0) {
      newErrors.amount = 'Сумма должна быть больше 0'
    }
    if (!form.description.trim()) {
      newErrors.description = 'Введите описание'
    }
    if (!form.categoryId) {
      newErrors.categoryId = 'Выберите категорию'
    }
    if (!form.accountId) {
      newErrors.accountId = 'Выберите счёт'
    }
    if (form.type === 'transfer' && !form.toAccountId) {
      newErrors.toAccountId = 'Выберите счёт получения'
    }
    if (form.type === 'transfer' && form.toAccountId === form.accountId) {
      newErrors.toAccountId = 'Счета должны отличаться'
    }
    setErrors(newErrors)
    return Object.keys(newErrors).length === 0
  }, [form])

  const handleSubmit = useCallback(() => {
    if (!validate()) return

    const txnData = {
      type: form.type,
      amount: Number(form.amount),
      description: form.description.trim(),
      categoryId: form.categoryId,
      accountId: form.accountId,
      toAccountId: form.type === 'transfer' ? form.toAccountId : undefined,
      date: new Date(form.date).toISOString(),
    }

    if (editingTransaction) {
      updateTransaction(editingTransaction.id, txnData)
    } else {
      addTransaction(txnData)
    }

    onOpenChange(false)
  }, [form, editingTransaction, validate, addTransaction, updateTransaction, onOpenChange])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {editingTransaction ? 'Редактировать транзакцию' : 'Новая транзакция'}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {/* Type selector */}
          <div className="space-y-2">
            <Label>Тип</Label>
            <div className="grid grid-cols-3 gap-2">
              {TYPE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => handleTypeChange(opt.value)}
                  className={`rounded-lg border px-3 py-2 text-sm font-medium transition-all ${
                    form.type === opt.value
                      ? opt.activeClass
                      : 'border-border bg-background text-muted-foreground hover:bg-muted/50'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Amount */}
          <div className="space-y-2">
            <Label>Сумма</Label>
            <div className="relative">
              <Input
                type="number"
                min="0"
                step="100"
                placeholder="0"
                value={form.amount}
                onChange={(e) => setForm((prev) => ({ ...prev, amount: e.target.value }))}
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

          {/* Description */}
          <div className="space-y-2">
            <Label>Описание</Label>
            <Input
              placeholder="Введите описание"
              value={form.description}
              onChange={(e) => setForm((prev) => ({ ...prev, description: e.target.value }))}
            />
            {errors.description && (
              <p className="text-xs text-destructive">{errors.description}</p>
            )}
          </div>

          {/* Category */}
          <div className="space-y-2">
            <Label>Категория</Label>
            <Select
              value={form.categoryId}
              onValueChange={(val) => setForm((prev) => ({ ...prev, categoryId: val }))}
            >
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Выберите категорию" />
              </SelectTrigger>
              <SelectContent>
                {filteredCategories.map((cat) => (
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

          {/* Account */}
          <div className="space-y-2">
            <Label>{form.type === 'transfer' ? 'Со счёта' : 'Счёт'}</Label>
            <Select
              value={form.accountId}
              onValueChange={(val) => setForm((prev) => ({ ...prev, accountId: val }))}
            >
              <SelectTrigger className="w-full">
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
            {errors.accountId && (
              <p className="text-xs text-destructive">{errors.accountId}</p>
            )}
          </div>

          {/* To Account (transfer only) */}
          {form.type === 'transfer' && (
            <div className="space-y-2">
              <Label>На счёт</Label>
              <Select
                value={form.toAccountId}
                onValueChange={(val) =>
                  setForm((prev) => ({ ...prev, toAccountId: val }))
                }
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Выберите счёт получения" />
                </SelectTrigger>
                <SelectContent>
                  {accounts
                    .filter((acc) => acc.id !== form.accountId)
                    .map((acc) => (
                      <SelectItem key={acc.id} value={acc.id}>
                        {acc.name}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
              {errors.toAccountId && (
                <p className="text-xs text-destructive">{errors.toAccountId}</p>
              )}
            </div>
          )}

          {/* Date */}
          <div className="space-y-2">
            <Label>Дата</Label>
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  variant="outline"
                  className="w-full justify-start text-left font-normal gap-2"
                >
                  <CalendarIcon className="size-4 text-muted-foreground" />
                  {form.date
                    ? format(new Date(form.date + 'T00:00:00'), 'd MMMM yyyy', { locale: ru })
                    : 'Выберите дату'}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-auto p-0" align="start">
                <PeriodSelector
                  mode="single"
                  value={form.date ? new Date(form.date + 'T00:00:00') : null}
                  onChange={(val) => {
                    if (val instanceof Date) {
                      setForm((prev) => ({ ...prev, date: format(val, 'yyyy-MM-dd') }))
                    }
                  }}
                  presets={false}
                />
              </PopoverContent>
            </Popover>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Отмена
          </Button>
          <Button onClick={handleSubmit}>
            {editingTransaction ? 'Сохранить' : 'Добавить'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
