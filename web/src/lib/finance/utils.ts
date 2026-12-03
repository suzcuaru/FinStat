import { Transaction, Account, Category, Budget, MonthlyData, CategoryTotal, AccountType, RecurringTransaction } from './types';
import { format, parseISO, startOfMonth, endOfMonth, eachMonthOfInterval, subMonths } from 'date-fns';
import { ru } from 'date-fns/locale';

/** Разбор полей ответов действий (`docs/04-api-contract.md`) */

/**
 * Число созданных операций из ответа действия `generateRecurring` —
 * сервер отвечает `{ createdCount }` (не `count`).
 */
export function getCreatedCount(response: unknown): number {
  if (typeof response !== 'object' || response === null) return 0;
  const createdCount = (response as { createdCount?: unknown }).createdCount;
  return typeof createdCount === 'number' && Number.isFinite(createdCount) && createdCount > 0
    ? createdCount
    : 0;
}

/** Регулярные платежи из ответа сервера — поле `recurring` (форма `GET /api/data`) */
export function getRecurringList(response: unknown): RecurringTransaction[] {
  if (typeof response !== 'object' || response === null) return [];
  const recurring = (response as { recurring?: unknown }).recurring;
  return Array.isArray(recurring) ? (recurring as RecurringTransaction[]) : [];
}

export function formatCurrency(amount: number, compact = false): string {
  if (compact && Math.abs(amount) >= 1000000) {
    // toFixed() always yields a dot; keep the Russian decimal comma used everywhere else
    const millions = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 }).format(amount / 1000000);
    return `${millions} млн ₽`;
  }
  if (compact && Math.abs(amount) >= 1000) {
    return `${(amount / 1000).toFixed(0)} тыс ₽`;
  }
  const formatted = new Intl.NumberFormat('ru-RU', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount);
  return `${formatted} ₽`;
}

export function formatNumber(amount: number): string {
  return new Intl.NumberFormat('ru-RU', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount);
}

export function getTotalBalance(accounts: Account[]): number {
  return accounts
    .filter((acc) => !acc.excludeFromBalance)
    .reduce((sum, acc) => sum + acc.balance, 0);
}

export function getMonthlyIncome(transactions: Transaction[], date?: Date): number {
  const now = date || new Date();
  const start = startOfMonth(now);
  const end = endOfMonth(now);
  return transactions
    .filter((t) => {
      const d = parseISO(t.date);
      return t.type === 'income' && d >= start && d <= end;
    })
    .reduce((sum, t) => sum + t.amount, 0);
}

export function getMonthlyExpenses(transactions: Transaction[], date?: Date): number {
  const now = date || new Date();
  const start = startOfMonth(now);
  const end = endOfMonth(now);
  return transactions
    .filter((t) => {
      const d = parseISO(t.date);
      return t.type === 'expense' && d >= start && d <= end;
    })
    .reduce((sum, t) => sum + t.amount, 0);
}

export function getMonthlyData(transactions: Transaction[], months: number = 6, accounts?: Account[]): MonthlyData[] {
  const now = new Date();
  const interval = {
    start: startOfMonth(subMonths(now, months - 1)),
    end: endOfMonth(now),
  };

  const monthStarts = eachMonthOfInterval(interval);

  // Calculate current total balance (sum of all accounts, excluding those with excludeFromBalance)
  const currentTotalBalance = accounts ? getTotalBalance(accounts) : 0;

  return monthStarts.map((monthStart) => {
    const monthEnd = endOfMonth(monthStart);
    const monthTxns = transactions.filter((t) => {
      const d = parseISO(t.date);
      return d >= monthStart && d <= monthEnd;
    });

    const income = monthTxns
      .filter((t) => t.type === 'income')
      .reduce((sum, t) => sum + t.amount, 0);
    const expense = monthTxns
      .filter((t) => t.type === 'expense')
      .reduce((sum, t) => sum + t.amount, 0);

    // Calculate total balance at end of this month by subtracting
    // the effect of all transactions that occurred AFTER this month
    let balanceAtMonthEnd = income - expense;
    if (accounts && accounts.length > 0) {
      // Start from current total balance, subtract future transactions' net effect
      const afterMonthEnd = transactions.filter((t) => {
        const d = parseISO(t.date);
        return d > monthEnd;
      });
      const futureIncome = afterMonthEnd
        .filter((t) => t.type === 'income')
        .reduce((sum, t) => sum + t.amount, 0);
      const futureExpense = afterMonthEnd
        .filter((t) => t.type === 'expense')
        .reduce((sum, t) => sum + t.amount, 0);
      balanceAtMonthEnd = currentTotalBalance - futureIncome + futureExpense;
    }

    return {
      month: format(monthStart, 'LLL', { locale: ru }),
      income,
      expense,
      balance: balanceAtMonthEnd,
    };
  });
}

export function getCategoryTotals(
  transactions: Transaction[],
  categories: Category[],
  type: 'income' | 'expense',
  date?: Date
): CategoryTotal[] {
  let filtered = transactions.filter((t) => t.type === type);
  
  if (date) {
    const start = startOfMonth(date);
    const end = endOfMonth(date);
    filtered = filtered.filter((t) => {
      const d = parseISO(t.date);
      return d >= start && d <= end;
    });
  }

  const total = filtered.reduce((sum, t) => sum + t.amount, 0);
  const categoryMap = new Map<string, { amount: number; category: Category }>();

  filtered.forEach((t) => {
    const existing = categoryMap.get(t.categoryId);
    const category = categories.find((c) => c.id === t.categoryId);
    if (category) {
      categoryMap.set(t.categoryId, {
        amount: (existing?.amount || 0) + t.amount,
        category,
      });
    }
  });

  return Array.from(categoryMap.entries())
    .map(([categoryId, { amount, category }]) => ({
      categoryId,
      categoryName: category.name,
      amount,
      percentage: total > 0 ? Math.round((amount / total) * 100) : 0,
      color: category.color,
      icon: category.icon,
    }))
    .sort((a, b) => b.amount - a.amount);
}

export function getAccountName(accounts: Account[], accountId: string): string {
  if (!Array.isArray(accounts)) return 'Неизвестный счёт';
  return accounts.find((a) => a.id === accountId)?.name || 'Неизвестный счёт';
}

export function getCategoryName(categories: Category[], categoryId: string): string {
  if (!Array.isArray(categories)) return 'Без категории';
  return categories.find((c) => c.id === categoryId)?.name || 'Без категории';
}

export function getCategoryColor(categories: Category[], categoryId: string): string {
  if (!Array.isArray(categories)) return '#64748b';
  return categories.find((c) => c.id === categoryId)?.color || '#64748b';
}

export function getCategoryIconName(categories: Category[], categoryId: string): string {
  if (!Array.isArray(categories)) return 'MoreHorizontal';
  return categories.find((c) => c.id === categoryId)?.icon || 'MoreHorizontal';
}

export function getTransactionSign(type: string): string {
  switch (type) {
    case 'income': return '+';
    case 'expense': return '-';
    case 'transfer': return '→';
    default: return '';
  }
}

export function getTransactionColor(type: string): string {
  switch (type) {
    case 'income': return 'text-emerald-600';
    case 'expense': return 'text-red-500';
    case 'transfer': return 'text-blue-500';
    default: return '';
  }
}

export function formatTransactionAmount(type: string, amount: number): { display: string; colorClass: string } {
  switch (type) {
    case 'income':
      return { display: '+' + formatCurrency(amount), colorClass: 'text-emerald-600 dark:text-emerald-400' }
    case 'expense':
      return { display: '−' + formatCurrency(amount), colorClass: 'text-red-500 dark:text-red-400' }
    case 'transfer':
      return { display: '→' + formatCurrency(amount), colorClass: 'text-blue-500 dark:text-blue-400' }
    default:
      return { display: formatCurrency(amount), colorClass: '' }
  }
}

export function formatDate(dateStr: string): string {
  return format(parseISO(dateStr), 'd MMM', { locale: ru });
}

export function exportToJSON(accounts: Account[], transactions: Transaction[], categories: Category[]): string {
  return JSON.stringify({ accounts, transactions, categories, exportedAt: new Date().toISOString() }, null, 2);
}

export function exportToCSV(transactions: Transaction[], categories: Category[], accounts: Account[]): string {
  const headers = ['Дата', 'Тип', 'Категория', 'Счёт', 'Описание', 'Сумма'];
  const rows = transactions.map((t) => [
    format(parseISO(t.date), 'dd.MM.yyyy'),
    t.type === 'income' ? 'Доход' : t.type === 'expense' ? 'Расход' : 'Перевод',
    getCategoryName(categories, t.categoryId),
    getAccountName(accounts, t.accountId),
    t.description,
    t.amount,
  ]);

  return [headers.join(';'), ...rows.map((r) => r.join(';'))].join('\n');
}

export function downloadFile(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function getExpensesByCategoryForMonth(
  transactions: Transaction[],
  categories: Category[],
  month: string // Format: "2025-01"
): Map<string, number> {
  const [year, mon] = month.split('-').map(Number);
  const start = new Date(year, mon - 1, 1);
  const end = new Date(year, mon, 0, 23, 59, 59, 999);

  const categoryMap = new Map<string, number>();
  
  transactions
    .filter((t) => {
      const d = parseISO(t.date);
      return t.type === 'expense' && d >= start && d <= end;
    })
    .forEach((t) => {
      categoryMap.set(t.categoryId, (categoryMap.get(t.categoryId) || 0) + t.amount);
    });

  return categoryMap;
}

/** Get the top spending category for a given month */
export function getTopSpendingCategory(
  transactions: Transaction[],
  categories: Category[],
  date?: Date
): { categoryId: string; categoryName: string; amount: number; color: string } | null {
  const totals = getCategoryTotals(transactions, categories, 'expense', date);
  if (totals.length === 0) return null;
  return {
    categoryId: totals[0].categoryId,
    categoryName: totals[0].categoryName,
    amount: totals[0].amount,
    color: totals[0].color,
  };
}

/** Calculate daily average spend for the current month */
export function getDailyAverageSpend(transactions: Transaction[], date?: Date): number {
  const now = date || new Date();
  const start = startOfMonth(now);
  const end = endOfMonth(now);

  const monthExpenses = transactions.filter((t) => {
    const d = parseISO(t.date);
    return t.type === 'expense' && d >= start && d <= end;
  });

  if (monthExpenses.length === 0) return 0;

  const totalExpenses = monthExpenses.reduce((sum, t) => sum + t.amount, 0);
  const uniqueDays = new Set(monthExpenses.map((t) => t.date.slice(0, 10)));
  const days = uniqueDays.size || 1;

  return Math.round(totalExpenses / days);
}

/** Get budget status: how many categories are over/under budget */
export function getBudgetStatus(
  budgets: Budget[],
  transactions: Transaction[],
  categories: Category[],
  month: string
): { overBudget: number; underBudget: number; total: number } {
  const expensesByCategory = getExpensesByCategoryForMonth(transactions, categories, month);
  const monthBudgets = budgets.filter((b) => b.month === month);

  let overBudget = 0;
  let underBudget = 0;

  monthBudgets.forEach((b) => {
    const spent = expensesByCategory.get(b.categoryId) || 0;
    if (spent > b.amount) {
      overBudget++;
    } else {
      underBudget++;
    }
  });

  return { overBudget, underBudget, total: monthBudgets.length };
}

/** Calculate days since last large expense (above threshold) */
export function getDaysSinceLastLargeExpense(
  transactions: Transaction[],
  threshold: number = 5000
): number | null {
  const now = new Date();
  const largeExpenses = transactions
    .filter((t) => t.type === 'expense' && t.amount > threshold)
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  if (largeExpenses.length === 0) return null;

  const lastLargeDate = parseISO(largeExpenses[0].date);
  const diffMs = now.getTime() - lastLargeDate.getTime();
  return Math.floor(diffMs / (1000 * 60 * 60 * 24));
}

/** Get total balance change compared to a month ago */
export function getBalanceChange(
  accounts: Account[],
  transactions: Transaction[]
): { currentBalance: number; previousBalance: number; change: number; changePercent: number } {
  const currentBalance = getTotalBalance(accounts);

  // Approximate previous month's balance by subtracting net income/expenses from this month
  const now = new Date();
  const start = startOfMonth(now);
  const end = endOfMonth(now);

  const thisMonthIncome = transactions
    .filter((t) => {
      const d = parseISO(t.date);
      return t.type === 'income' && d >= start && d <= end;
    })
    .reduce((sum, t) => sum + t.amount, 0);

  const thisMonthExpenses = transactions
    .filter((t) => {
      const d = parseISO(t.date);
      return t.type === 'expense' && d >= start && d <= end;
    })
    .reduce((sum, t) => sum + t.amount, 0);

  const previousBalance = currentBalance - (thisMonthIncome - thisMonthExpenses);
  const change = currentBalance - previousBalance;
  const changePercent = previousBalance !== 0
    ? Math.round((change / Math.abs(previousBalance)) * 100)
    : currentBalance > 0 ? 100 : 0;

  return { currentBalance, previousBalance, change, changePercent };
}

/** Get account type counts summary */
export function getAccountTypeSummary(accounts: Account[]): { type: AccountType; count: number; label: string }[] {
  const singularLabels: Record<AccountType, string> = {
    cash: 'наличные',
    bank: 'банковский счёт',
    card: 'карта',
    savings: 'накопление',
    investment: 'инвестиция',
    credit: 'кредитная карта',
  };

  const pluralLabels: Record<AccountType, string> = {
    cash: 'наличные',
    bank: 'банковских счетов',
    card: 'карты',
    savings: 'накопления',
    investment: 'инвестиции',
    credit: 'кредитные карты',
  };

  const typeCounts = new Map<AccountType, number>();
  accounts.forEach((a) => {
    typeCounts.set(a.type, (typeCounts.get(a.type) || 0) + 1);
  });

  return Array.from(typeCounts.entries())
    .map(([type, count]) => ({
      type,
      count,
      label: count === 1 ? singularLabels[type] : pluralLabels[type],
    }))
    .filter((item) => item.count > 0);
}
