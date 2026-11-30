'use client'

import React, { useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import { Bell, X, CreditCard, AlertTriangle, Clock } from 'lucide-react'
import { useFinanceStore } from '@/lib/finance/store'
import { formatCurrency, getExpensesByCategoryForMonth } from '@/lib/finance/utils'
import { format as formatDateUtil, getDate as getDayOfMonth, differenceInDays, endOfMonth } from 'date-fns'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

interface BudgetNotification {
  type: 'budget'
  categoryId: string
  categoryName: string
  categoryColor: string
  spent: number
  budget: number | null
  percentage: number
  status: 'over' | 'warning' | 'no-budget'
}

interface CreditNotification {
  type: 'credit'
  accountId: string
  accountName: string
  accountColor: string
  debt: number
  creditLimit: number | null
  minimumPayment: number | null
  daysUntilDue: number // negative = overdue
  paymentDueDay: number
  status: 'overdue' | 'due-soon' | 'upcoming'
}

type Notification = BudgetNotification | CreditNotification

export function NotificationBell() {
  const { budgets, transactions, categories, accounts } = useFinanceStore()
  const [open, setOpen] = useState(false)

  const currentMonth = formatDateUtil(new Date(), 'yyyy-MM')
  const expensesByCategory = useMemo(
    () => getExpensesByCategoryForMonth(transactions, categories, currentMonth),
    [transactions, categories, currentMonth]
  )

  // Budget notifications
  const budgetNotifications = useMemo(() => {
    const result: BudgetNotification[] = []
    const expenseCategories = categories.filter((c) => c.type === 'expense')

    for (const cat of expenseCategories) {
      const spent = expensesByCategory.get(cat.id) || 0
      if (spent === 0) continue

      const budgetEntry = budgets.find(
        (b) => b.categoryId === cat.id && b.month === currentMonth
      )

      if (budgetEntry) {
        const percentage = Math.round((spent / budgetEntry.amount) * 100)
        if (percentage >= 100) {
          result.push({
            type: 'budget',
            categoryId: cat.id,
            categoryName: cat.name,
            categoryColor: cat.color,
            spent,
            budget: budgetEntry.amount,
            percentage,
            status: 'over',
          })
        } else if (percentage >= 80) {
          result.push({
            type: 'budget',
            categoryId: cat.id,
            categoryName: cat.name,
            categoryColor: cat.color,
            spent,
            budget: budgetEntry.amount,
            percentage,
            status: 'warning',
          })
        }
      } else {
        result.push({
          type: 'budget',
          categoryId: cat.id,
          categoryName: cat.name,
          categoryColor: cat.color,
          spent,
          budget: null,
          percentage: 0,
          status: 'no-budget',
        })
      }
    }

    const statusOrder = { over: 0, warning: 1, 'no-budget': 2 }
    result.sort((a, b) => statusOrder[a.status] - statusOrder[b.status])

    return result
  }, [budgets, transactions, categories, expensesByCategory, currentMonth])

  // Credit payment notifications
  const creditNotifications = useMemo(() => {
    const result: CreditNotification[] = []
    const now = new Date()
    const currentDay = getDayOfMonth(now)
    const lastDayOfMonth = getDayOfMonth(endOfMonth(now))

    const creditAccounts = accounts.filter(
      (a) => a.type === 'credit' && a.balance < 0 && a.paymentDueDay
    )

    for (const acc of creditAccounts) {
      const dueDay = acc.paymentDueDay!
      // Calculate days until due this month
      // If the due day has passed this month, it means the next payment is due next month
      let dueDateThisMonth: Date
      const effectiveDueDay = Math.min(dueDay, lastDayOfMonth)

      if (currentDay <= effectiveDueDay) {
        // Due date is still coming this month
        dueDateThisMonth = new Date(now.getFullYear(), now.getMonth(), effectiveDueDay)
      } else {
        // Due date was this month, already passed — next month
        dueDateThisMonth = new Date(now.getFullYear(), now.getMonth() + 1, effectiveDueDay)
      }

      const daysUntil = differenceInDays(dueDateThisMonth, now)

      let status: CreditNotification['status']
      if (daysUntil < 0) {
        status = 'overdue'
      } else if (daysUntil <= 3) {
        status = 'due-soon'
      } else if (daysUntil <= 7) {
        status = 'upcoming'
      } else {
        // Not urgent enough for a notification (more than 7 days)
        continue
      }

      result.push({
        type: 'credit',
        accountId: acc.id,
        accountName: acc.name,
        accountColor: acc.color,
        debt: Math.abs(acc.balance),
        creditLimit: acc.creditLimit ?? null,
        minimumPayment: acc.minimumPayment ?? null,
        daysUntilDue: daysUntil,
        paymentDueDay: dueDay,
        status,
      })
    }

    // Sort: overdue first, then due-soon, then upcoming
    const statusOrder = { overdue: 0, 'due-soon': 1, upcoming: 2 }
    result.sort((a, b) => statusOrder[a.status] - statusOrder[b.status])

    return result
  }, [accounts])

  // Combine all notifications
  const allNotifications = useMemo(() => {
    return [
      ...creditNotifications.map((n) => n as Notification),
      ...budgetNotifications.map((n) => n as Notification),
    ]
  }, [creditNotifications, budgetNotifications])

  const urgentCount = allNotifications.filter(
    (n) => n.type === 'credit'
      ? (n as CreditNotification).status === 'overdue'
      : (n as BudgetNotification).status === 'over'
  ).length
  const totalCount = allNotifications.length

  const navigateToBudgets = () => {
    setOpen(false)
    window.dispatchEvent(new CustomEvent('finflow-navigate', { detail: 'budgets' }))
  }

  const navigateToAccounts = () => {
    setOpen(false)
    window.dispatchEvent(new CustomEvent('finflow-navigate', { detail: 'accounts' }))
  }

  const budgetStatusBadge = (status: BudgetNotification['status']) => {
    switch (status) {
      case 'over':
        return (
          <Badge variant="destructive" className="text-[10px] px-1.5 py-0">
            Превышен
          </Badge>
        )
      case 'warning':
        return (
          <Badge className="text-[10px] px-1.5 py-0 bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/20 hover:bg-amber-500/20">
            Внимание
          </Badge>
        )
      case 'no-budget':
        return (
          <Badge variant="secondary" className="text-[10px] px-1.5 py-0">
            Нет бюджета
          </Badge>
        )
    }
  }

  const creditStatusBadge = (status: CreditNotification['status']) => {
    switch (status) {
      case 'overdue':
        return (
          <Badge variant="destructive" className="text-[10px] px-1.5 py-0">
            Просрочен
          </Badge>
        )
      case 'due-soon':
        return (
          <Badge className="text-[10px] px-1.5 py-0 bg-red-500/15 text-red-600 dark:text-red-400 border-red-500/20 hover:bg-red-500/20">
            Скоро
          </Badge>
        )
      case 'upcoming':
        return (
          <Badge className="text-[10px] px-1.5 py-0 bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/20 hover:bg-amber-500/20">
            Напоминание
          </Badge>
        )
    }
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative size-9"
        >
          <motion.div
            className={cn(urgentCount > 0 && 'animate-bell-shake')}
          >
            <Bell className="size-4" />
          </motion.div>
          {totalCount > 0 && (
            <span
              className={cn(
                'absolute -top-0.5 -right-0.5 flex size-4 items-center justify-center rounded-full text-[9px] font-bold text-white',
                urgentCount > 0
                  ? 'bg-red-500 animate-pulse-ring'
                  : 'bg-amber-500'
              )}
            >
              {totalCount > 9 ? '9+' : totalCount}
            </span>
          )}
          <span className="sr-only">Уведомления</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="w-72 p-0 overflow-hidden"
      >
        <div className="px-3 py-2.5 border-b border-border/50 bg-muted/30">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-semibold">Уведомления</h4>
            <div className="flex items-center gap-1.5">
              {totalCount > 0 && (
                <span className="text-[10px] text-muted-foreground">
                  {totalCount} увед.
                </span>
              )}
              <button
                onClick={() => setOpen(false)}
                className="size-5 flex items-center justify-center rounded-md text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors"
              >
                <X className="size-3" />
                <span className="sr-only">Закрыть</span>
              </button>
            </div>
          </div>
        </div>

        {allNotifications.length === 0 ? (
          <div className="px-3 py-6 text-center">
            <Bell className="size-6 mx-auto mb-1.5 text-muted-foreground/30" />
            <p className="text-xs text-muted-foreground">Нет уведомлений</p>
            <p className="text-[10px] text-muted-foreground/60 mt-0.5">Все бюджеты и платежи в норме</p>
          </div>
        ) : (
          <div className="max-h-80 overflow-y-auto">
            {allNotifications.map((notif) => {
              if (notif.type === 'credit') {
                const credit = notif as CreditNotification
                return (
                  <button
                    key={`credit-${credit.accountId}`}
                    onClick={navigateToAccounts}
                    className="w-full text-left px-3 py-2.5 hover:bg-muted/30 transition-colors border-b border-border/30 last:border-0"
                  >
                    <div className="flex items-center gap-2.5">
                      <span
                        className="size-5 shrink-0 rounded-md flex items-center justify-center"
                        style={{ backgroundColor: `${credit.accountColor}18` }}
                      >
                        <CreditCard className="size-3" style={{ color: credit.accountColor }} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-medium truncate">
                            {credit.accountName}
                          </span>
                          {creditStatusBadge(credit.status)}
                        </div>
                        <div className="mt-0.5 text-[11px] text-muted-foreground">
                          Долг: {formatCurrency(credit.debt)}
                          {credit.minimumPayment && (
                            <> · Мин. платёж: {formatCurrency(credit.minimumPayment)}</>
                          )}
                        </div>
                        <div className="mt-0.5 flex items-center gap-1 text-[11px]">
                          {credit.daysUntilDue < 0 ? (
                            <span className="flex items-center gap-0.5 text-red-500 font-medium">
                              <AlertTriangle className="size-3" />
                              Просрочен на {Math.abs(credit.daysUntilDue)} дн.
                            </span>
                          ) : credit.daysUntilDue === 0 ? (
                            <span className="flex items-center gap-0.5 text-red-500 font-medium">
                              <Clock className="size-3" />
                              Платёж сегодня!
                            </span>
                          ) : (
                            <span className="flex items-center gap-0.5 text-amber-600 dark:text-amber-400 font-medium">
                              <Clock className="size-3" />
                              Через {credit.daysUntilDue} дн. ({credit.paymentDueDay} числа)
                            </span>
                          )}
                        </div>
                        {/* Credit utilization bar */}
                        {credit.creditLimit && credit.creditLimit > 0 && (
                          <div className="mt-1.5 h-1 w-full rounded-full bg-muted/60 overflow-hidden">
                            <div
                              className="h-full rounded-full transition-all"
                              style={{
                                width: `${Math.min(Math.round((credit.debt / credit.creditLimit) * 100), 100)}%`,
                                backgroundColor: credit.status === 'overdue' ? '#ef4444' : credit.status === 'due-soon' ? '#f59e0b' : '#3b82f6',
                              }}
                            />
                          </div>
                        )}
                      </div>
                    </div>
                  </button>
                )
              }

              // Budget notification
              const budget = notif as BudgetNotification
              return (
                <button
                  key={`budget-${budget.categoryId}`}
                  onClick={navigateToBudgets}
                  className="w-full text-left px-3 py-2.5 hover:bg-muted/30 transition-colors border-b border-border/30 last:border-0"
                >
                  <div className="flex items-center gap-2.5">
                    <span
                      className="size-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: budget.categoryColor }}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-medium truncate">
                          {budget.categoryName}
                        </span>
                        {budgetStatusBadge(budget.status)}
                      </div>
                      <div className="mt-0.5 text-[11px] text-muted-foreground">
                        {budget.budget !== null ? (
                          <>
                            Потрачено {formatCurrency(budget.spent)} из {formatCurrency(budget.budget)}
                            <span className="ml-1 font-medium" style={{ color: budget.percentage >= 100 ? '#ef4444' : budget.percentage >= 80 ? '#f59e0b' : undefined }}>
                              ({budget.percentage}%)
                            </span>
                          </>
                        ) : (
                          <>Потрачено {formatCurrency(budget.spent)} · Нет лимита</>
                        )}
                      </div>
                      {budget.budget !== null && budget.percentage >= 80 && (
                        <div className="mt-1 h-1 w-full rounded-full bg-muted/60 overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all"
                            style={{
                              width: `${Math.min(budget.percentage, 100)}%`,
                              backgroundColor: budget.percentage >= 100 ? '#ef4444' : '#f59e0b',
                            }}
                          />
                        </div>
                      )}
                    </div>
                  </div>
                </button>
              )
            })}
          </div>
        )}

        {allNotifications.length > 0 && (
          <div className="px-3 py-1.5 border-t border-border/50 bg-muted/20 flex items-center gap-3">
            {creditNotifications.length > 0 && (
              <button
                onClick={navigateToAccounts}
                className="text-[10px] text-primary hover:text-primary/80 font-medium transition-colors"
              >
                Счета →
              </button>
            )}
            {budgetNotifications.length > 0 && (
              <button
                onClick={navigateToBudgets}
                className="text-[10px] text-primary hover:text-primary/80 font-medium transition-colors"
              >
                Бюджеты →
              </button>
            )}
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}
