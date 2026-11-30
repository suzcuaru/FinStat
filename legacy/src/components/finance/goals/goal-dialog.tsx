'use client'

import React, { useState } from 'react'
import { Plus } from 'lucide-react'
import { useFinanceStore } from '@/lib/finance/store'
import { formatCurrency } from '@/lib/finance/utils'
import type { Goal } from '@/lib/finance/types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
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
import { useToast } from '@/hooks/use-toast'

/* ------------------------------------------------------------------ */
/*  Color options (same 10 colors as accounts)                          */
/* ------------------------------------------------------------------ */
const COLOR_OPTIONS = [
  '#10b981', '#3b82f6', '#f59e0b', '#8b5cf6', '#ef4444',
  '#ec4899', '#06b6d4', '#f97316', '#6366f1', '#64748b',
]

/* ------------------------------------------------------------------ */
/*  Add / Edit Goal Dialog                                              */
/* ------------------------------------------------------------------ */
interface GoalFormDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  goal?: Goal | null
}

function GoalFormDialogInner({ open, onOpenChange, goal }: GoalFormDialogProps) {
  const { addGoal, updateGoal } = useFinanceStore()
  const { toast } = useToast()

  const isEditing = !!goal

  const [name, setName] = useState(goal?.name ?? '')
  const [targetAmount, setTargetAmount] = useState(String(goal?.targetAmount ?? ''))
  const [currentAmount, setCurrentAmount] = useState(String(goal?.currentAmount ?? '0'))
  const [deadline, setDeadline] = useState(goal?.deadline ? goal.deadline.split('T')[0] : '')
  const [color, setColor] = useState(goal?.color ?? COLOR_OPTIONS[0])

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim() || !targetAmount || Number(targetAmount) <= 0) return

    const goalData = {
      name: name.trim(),
      targetAmount: Number(targetAmount),
      currentAmount: Number(currentAmount) || 0,
      deadline: deadline ? new Date(deadline).toISOString() : undefined,
      color,
    }

    if (isEditing && goal) {
      updateGoal(goal.id, goalData)
      toast({
        title: 'Цель обновлена',
        description: `Цель "${name.trim()}" успешно обновлена`,
      })
    } else {
      addGoal(goalData)
      toast({
        title: 'Цель добавлена',
        description: `Цель "${name.trim()}" успешно создана`,
      })
    }

    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle>{isEditing ? 'Редактировать цель' : 'Новая финансовая цель'}</DialogTitle>
            <DialogDescription>
              {isEditing
                ? 'Измените параметры вашей финансовой цели'
                : 'Укажите параметры новой финансовой цели'}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            {/* Name */}
            <div className="space-y-2">
              <Label htmlFor="goal-name">Название</Label>
              <Input
                id="goal-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Например: Отпуск"
                required
              />
            </div>

            {/* Target amount */}
            <div className="space-y-2">
              <Label htmlFor="goal-target">Целевая сумма</Label>
              <div className="relative">
                <Input
                  id="goal-target"
                  type="number"
                  min="1"
                  step="1000"
                  value={targetAmount}
                  onChange={(e) => setTargetAmount(e.target.value)}
                  placeholder="150 000"
                  required
                  className="pr-8"
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
                  ₽
                </span>
              </div>
            </div>

            {/* Current amount */}
            <div className="space-y-2">
              <Label htmlFor="goal-current">Текущая сумма</Label>
              <div className="relative">
                <Input
                  id="goal-current"
                  type="number"
                  min="0"
                  step="1000"
                  value={currentAmount}
                  onChange={(e) => setCurrentAmount(e.target.value)}
                  placeholder="0"
                  className="pr-8"
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
                  ₽
                </span>
              </div>
            </div>

            {/* Deadline */}
            <div className="space-y-2">
              <Label htmlFor="goal-deadline">Дедлайн (необязательно)</Label>
              <Input
                id="goal-deadline"
                type="date"
                value={deadline}
                onChange={(e) => setDeadline(e.target.value)}
              />
            </div>

            {/* Color picker */}
            <div className="space-y-2">
              <Label>Цвет</Label>
              <div className="flex flex-wrap gap-2">
                {COLOR_OPTIONS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setColor(c)}
                    className={`size-8 rounded-full border-2 transition-all duration-150 ${
                      color === c
                        ? 'border-foreground scale-110'
                        : 'border-transparent hover:scale-105'
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Отмена
            </Button>
            <Button
              type="submit"
              disabled={!name.trim() || !targetAmount || Number(targetAmount) <= 0}
              className="bg-primary hover:bg-primary/90 text-primary-foreground"
            >
              {isEditing ? 'Сохранить' : 'Создать'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function GoalFormDialog(props: GoalFormDialogProps) {
  if (!props.open) return null
  // Use key to force remount when goal changes, avoiding useEffect for state init
  const key = props.goal?.id ?? 'new'
  return <GoalFormDialogInner key={key} {...props} />
}

/* ------------------------------------------------------------------ */
/*  Add Funds Dialog                                                    */
/* ------------------------------------------------------------------ */
interface AddFundsDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  goal: Goal | null
}

function AddFundsDialogInner({ open, onOpenChange, goal }: AddFundsDialogProps) {
  const { addToGoal } = useFinanceStore()
  const { toast } = useToast()
  const [amount, setAmount] = useState('')

  if (!goal) return null

  const remaining = goal.targetAmount - goal.currentAmount

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    const numAmount = Number(amount)
    if (!numAmount || numAmount <= 0) return

    addToGoal(goal.id, numAmount)
    toast({
      title: 'Средства добавлены',
      description: `${formatCurrency(numAmount)} добавлено к цели "${goal.name}"`,
    })
    setAmount('')
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle>Добавить средства</DialogTitle>
            <DialogDescription>
              Пополните цель «{goal.name}» ({formatCurrency(goal.currentAmount)} из {formatCurrency(goal.targetAmount)})
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="add-funds-amount">Сумма</Label>
              <div className="relative">
                <Input
                  id="add-funds-amount"
                  type="number"
                  min="1"
                  max={remaining}
                  step="1000"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="10 000"
                  required
                  className="pr-8"
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
                  ₽
                </span>
              </div>
              {remaining > 0 && (
                <p className="text-xs text-muted-foreground">
                  Осталось накопить: {formatCurrency(remaining)}
                </p>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Отмена
            </Button>
            <Button
              type="submit"
              disabled={!amount || Number(amount) <= 0}
              className="bg-primary hover:bg-primary/90 text-primary-foreground"
            >
              <Plus className="size-3.5 mr-1" />
              Добавить
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function AddFundsDialog(props: AddFundsDialogProps) {
  if (!props.open || !props.goal) return null
  // Use key to force remount when goal changes, resetting form state
  const key = props.goal.id
  return <AddFundsDialogInner key={key} {...props} />
}

/* ------------------------------------------------------------------ */
/*  Delete Goal Confirmation                                            */
/* ------------------------------------------------------------------ */
interface DeleteGoalDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  goal: Goal | null
}

export function DeleteGoalDialog({ open, onOpenChange, goal }: DeleteGoalDialogProps) {
  const { deleteGoal } = useFinanceStore()
  const { toast } = useToast()

  if (!goal) return null

  const handleDelete = () => {
    deleteGoal(goal.id)
    toast({
      title: 'Цель удалена',
      description: `Цель "${goal.name}" удалена`,
    })
    onOpenChange(false)
  }

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Удалить цель?</AlertDialogTitle>
          <AlertDialogDescription>
            Цель &laquo;{goal.name}&raquo; будет удалена. Это действие невозможно отменить.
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
