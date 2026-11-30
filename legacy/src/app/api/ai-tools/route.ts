import { NextRequest, NextResponse } from 'next/server'
import { format, startOfMonth, endOfMonth, parseISO } from 'date-fns'
import { db } from '@/lib/db'
import { getSessionUser } from '@/lib/finance/auth'
import { maintenanceGuard } from '@/lib/finance/backups/maintenance'
import type { Account, Transaction, Category, Budget, Goal } from '@/lib/finance/types'

interface StoreData {
  accounts: Account[]
  transactions: Transaction[]
  categories: Category[]
  budgets: Budget[]
  goals: Goal[]
}

interface ToolRequest {
  tool: string
  params: Record<string, unknown>
  storeData?: StoreData
}

// Fetch the signed-in user's data from SQLite database
async function getStoreDataFromDB(userId: string): Promise<StoreData> {
  const [accounts, transactions, categories, budgets, goals] = await Promise.all([
    db.account.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } }),
    db.transaction.findMany({ where: { userId }, orderBy: { date: 'desc' } }),
    db.category.findMany({ where: { userId } }),
    db.budget.findMany({ where: { userId } }),
    db.goal.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } }),
  ])

  return {
    accounts: accounts.map(a => ({ ...a, balance: a.balance, type: a.type as Account['type'], createdAt: a.createdAt.toISOString(), updatedAt: a.updatedAt.toISOString() } as Account)),
    transactions: transactions.map(t => ({ ...t, type: t.type as Transaction['type'], date: t.date.toISOString(), createdAt: t.createdAt.toISOString(), updatedAt: t.updatedAt.toISOString() } as Transaction)),
    categories: categories.map(c => ({ ...c, type: c.type as Category['type'] })),
    budgets: budgets.map(b => ({ ...b })),
    goals: goals.map(g => ({ ...g, deadline: g.deadline?.toISOString() ?? undefined, createdAt: g.createdAt.toISOString(), updatedAt: g.updatedAt.toISOString() })),
  }
}

function getAccounts(data: StoreData) {
  const totalBalance = data.accounts.reduce((sum, acc) => sum + acc.balance, 0)

  return {
    accounts: data.accounts.map((acc) => ({
      id: acc.id,
      name: acc.name,
      type: acc.type,
      balance: acc.balance,
      currency: acc.currency,
      color: acc.color,
    })),
    totalBalance,
    accountCount: data.accounts.length,
  }
}

function getTransactions(data: StoreData, params: Record<string, unknown>) {
  const limit = typeof params.limit === 'number' ? params.limit : 20
  const type = typeof params.type === 'string' ? params.type : 'all'

  let filtered = [...data.transactions]

  if (type !== 'all') {
    filtered = filtered.filter((t) => t.type === type)
  }

  // Sort by date descending
  filtered.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())

  const limited = filtered.slice(0, limit)

  return {
    transactions: limited.map((t) => {
      const category = data.categories.find((c) => c.id === t.categoryId)
      const account = data.accounts.find((a) => a.id === t.accountId)
      return {
        id: t.id,
        type: t.type,
        amount: t.amount,
        description: t.description,
        category: category?.name ?? 'Без категории',
        account: account?.name ?? 'Неизвестный счёт',
        date: t.date,
      }
    }),
    totalFiltered: filtered.length,
    returned: limited.length,
  }
}

function getBudgets(data: StoreData) {
  const currentMonth = format(new Date(), 'yyyy-MM')
  const monthBudgets = data.budgets.filter((b) => b.month === currentMonth)

  // Calculate expenses by category for current month
  const now = new Date()
  const monthStart = startOfMonth(now)
  const monthEnd = endOfMonth(now)

  const expensesByCategory = new Map<string, number>()
  data.transactions
    .filter((t) => {
      const d = parseISO(t.date)
      return t.type === 'expense' && d >= monthStart && d <= monthEnd
    })
    .forEach((t) => {
      expensesByCategory.set(t.categoryId, (expensesByCategory.get(t.categoryId) || 0) + t.amount)
    })

  const budgetStatuses = monthBudgets.map((b) => {
    const category = data.categories.find((c) => c.id === b.categoryId)
    const spent = expensesByCategory.get(b.categoryId) || 0
    const remaining = b.amount - spent
    const percentage = b.amount > 0 ? Math.round((spent / b.amount) * 100) : 0

    return {
      id: b.id,
      category: category?.name ?? 'Без категории',
      budgetAmount: b.amount,
      spent,
      remaining,
      percentage,
      status: percentage >= 100 ? 'over' : percentage >= 90 ? 'warning' : 'normal',
    }
  })

  const totalBudget = monthBudgets.reduce((sum, b) => sum + b.amount, 0)
  const totalSpent = budgetStatuses.reduce((sum, b) => sum + b.spent, 0)

  return {
    month: currentMonth,
    budgets: budgetStatuses,
    totalBudget,
    totalSpent,
    totalRemaining: totalBudget - totalSpent,
    overallPercentage: totalBudget > 0 ? Math.round((totalSpent / totalBudget) * 100) : 0,
  }
}

function getGoals(data: StoreData) {
  return {
    goals: data.goals.map((g) => {
      const percentage = g.targetAmount > 0 ? Math.round((g.currentAmount / g.targetAmount) * 100) : 0
      const remaining = g.targetAmount - g.currentAmount
      let daysRemaining: number | null = null
      if (g.deadline) {
        const deadlineDate = parseISO(g.deadline)
        const now = new Date()
        daysRemaining = Math.max(0, Math.ceil((deadlineDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)))
      }

      return {
        id: g.id,
        name: g.name,
        targetAmount: g.targetAmount,
        currentAmount: g.currentAmount,
        remaining,
        percentage,
        deadline: g.deadline ?? null,
        daysRemaining,
        color: g.color,
      }
    }),
    totalGoals: data.goals.length,
    completedGoals: data.goals.filter((g) => g.currentAmount >= g.targetAmount).length,
  }
}

function getSummary(data: StoreData) {
  const now = new Date()
  const monthStart = startOfMonth(now)
  const monthEnd = endOfMonth(now)

  const totalBalance = data.accounts.reduce((sum, acc) => sum + acc.balance, 0)

  const monthTransactions = data.transactions.filter((t) => {
    const d = parseISO(t.date)
    return d >= monthStart && d <= monthEnd
  })

  const monthlyIncome = monthTransactions
    .filter((t) => t.type === 'income')
    .reduce((sum, t) => sum + t.amount, 0)

  const monthlyExpenses = monthTransactions
    .filter((t) => t.type === 'expense')
    .reduce((sum, t) => sum + t.amount, 0)

  const savingsRate = monthlyIncome > 0
    ? Math.round(((monthlyIncome - monthlyExpenses) / monthlyIncome) * 100)
    : 0

  const netIncome = monthlyIncome - monthlyExpenses

  return {
    totalBalance,
    monthlyIncome,
    monthlyExpenses,
    netIncome,
    savingsRate,
    accountCount: data.accounts.length,
    transactionCount: monthTransactions.length,
    month: format(now, 'yyyy-MM'),
  }
}

function getCategoryBreakdown(data: StoreData) {
  const now = new Date()
  const monthStart = startOfMonth(now)
  const monthEnd = endOfMonth(now)

  const expenseTransactions = data.transactions.filter((t) => {
    const d = parseISO(t.date)
    return t.type === 'expense' && d >= monthStart && d <= monthEnd
  })

  const totalExpenses = expenseTransactions.reduce((sum, t) => sum + t.amount, 0)

  const categoryMap = new Map<string, { amount: number; category: Category }>()
  expenseTransactions.forEach((t) => {
    const category = data.categories.find((c) => c.id === t.categoryId)
    if (category) {
      const existing = categoryMap.get(t.categoryId)
      categoryMap.set(t.categoryId, {
        amount: (existing?.amount || 0) + t.amount,
        category,
      })
    }
  })

  const categories = Array.from(categoryMap.entries())
    .map(([, { amount, category }]) => ({
      categoryId: category.id,
      categoryName: category.name,
      amount,
      percentage: totalExpenses > 0 ? Math.round((amount / totalExpenses) * 100) : 0,
      color: category.color,
    }))
    .sort((a, b) => b.amount - a.amount)

  return {
    month: format(now, 'yyyy-MM'),
    totalExpenses,
    categories,
    categoryCount: categories.length,
  }
}

function createChartData(data: StoreData, params: Record<string, unknown>) {
  return {
    type: 'chart',
    chartType: params.chartType as string,
    title: params.title as string,
    labels: params.labels as string[],
    datasets: params.datasets as Array<{
      label: string
      data: number[]
      color: string
    }>,
  }
}

function createReport(data: StoreData, params: Record<string, unknown>) {
  const title = params.title as string
  const sections = params.sections as Array<{
    heading: string
    content: string
  }>

  // Format the report as markdown
  const content = `# ${title}\n\n${sections.map((s) => `## ${s.heading}\n\n${s.content}`).join('\n\n')}`

  return {
    type: 'report',
    title,
    sections,
    content,
  }
}

const TOOL_HANDLERS: Record<string, (data: StoreData, params: Record<string, unknown>) => unknown> = {
  get_accounts: getAccounts,
  get_transactions: getTransactions,
  get_budgets: getBudgets,
  get_goals: getGoals,
  get_summary: getSummary,
  get_category_breakdown: getCategoryBreakdown,
  create_chart_data: createChartData,
  create_report: createReport,
}

export async function POST(request: NextRequest) {
  // Во время восстановления из копии маршрут отвечает 503
  const maintenance = maintenanceGuard()
  if (maintenance) {
    return maintenance
  }
  try {
    const sessionUser = await getSessionUser(request)
    if (!sessionUser) {
      return NextResponse.json({ error: 'Требуется вход' }, { status: 401 })
    }

    const body = await request.json() as ToolRequest
    const { tool, params = {} } = body

    if (!tool || typeof tool !== 'string') {
      return NextResponse.json(
        { error: 'Поле tool обязательно и должно быть строкой' },
        { status: 400 }
      )
    }

    const handler = TOOL_HANDLERS[tool]
    if (!handler) {
      return NextResponse.json(
        { error: `Неизвестный инструмент: ${tool}. Доступные: ${Object.keys(TOOL_HANDLERS).join(', ')}` },
        { status: 400 }
      )
    }

    // Read the signed-in user's data from SQLite database (primary source)
    const safeData = await getStoreDataFromDB(sessionUser.id)

    const result = handler(safeData, params)

    return NextResponse.json({
      tool,
      result,
    })
  } catch (error) {
    console.error('AI Tools error:', error)
    const message = error instanceof Error ? error.message : 'Произошла ошибка при выполнении инструмента'
    return NextResponse.json(
      { error: message },
      { status: 500 }
    )
  }
}
