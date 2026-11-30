export type TransactionType = 'income' | 'expense' | 'transfer';

export type AccountType = 'cash' | 'bank' | 'card' | 'savings' | 'investment' | 'credit';

export type TransactionPeriod = 'this-month' | 'this-year' | 'all-time';

export interface Account {
  id: string;
  name: string;
  type: AccountType;
  balance: number;
  currency: string;
  color: string;
  excludeFromBalance: boolean;
  // Credit card / loan specific fields
  creditLimit?: number;
  interestRate?: number;
  gracePeriodDays?: number;
  paymentDueDay?: number;
  minimumPayment?: number;
  createdAt: string;
}

export interface Transaction {
  id: string;
  type: TransactionType;
  amount: number;
  description: string;
  categoryId: string;
  accountId: string;
  toAccountId?: string;
  date: string;
  createdAt: string;
}

export interface Category {
  id: string;
  name: string;
  type: 'income' | 'expense';
  icon: string;
  color: string;
}

export interface FinanceState {
  accounts: Account[];
  transactions: Transaction[];
  categories: Category[];
  budgets: Budget[];
  goals: Goal[];
  recurringTransactions: RecurringTransaction[];
  transactionPeriod: TransactionPeriod;
  
  addAccount: (account: Omit<Account, 'id' | 'createdAt'>) => void;
  updateAccount: (id: string, data: Partial<Account>) => void;
  deleteAccount: (id: string) => void;
  
  addTransaction: (transaction: Omit<Transaction, 'id' | 'createdAt'>) => void;
  updateTransaction: (id: string, data: Partial<Transaction>) => void;
  deleteTransaction: (id: string) => void;
  
  addBudget: (budget: Omit<Budget, 'id'>) => void;
  updateBudget: (id: string, data: Partial<Budget>) => void;
  deleteBudget: (id: string) => void;
  
  addGoal: (goal: Omit<Goal, 'id' | 'createdAt'>) => void;
  updateGoal: (id: string, data: Partial<Goal>) => void;
  deleteGoal: (id: string) => void;
  addToGoal: (id: string, amount: number) => void;
  
  addRecurringTransaction: (rt: Omit<RecurringTransaction, 'id' | 'createdAt' | 'lastGenerated'>) => void;
  updateRecurringTransaction: (id: string, data: Partial<RecurringTransaction>) => void;
  deleteRecurringTransaction: (id: string) => void;
  toggleRecurringTransaction: (id: string) => void;
  generateRecurringTransactions: () => Promise<number>;
  
  importData: (data: { accounts?: Account[]; transactions?: Transaction[]; categories?: Category[]; budgets?: Budget[]; goals?: Goal[]; recurringTransactions?: RecurringTransaction[] }) => void;
  resetData: () => void;
  clearAllData: () => void;
  addCategory: (category: Omit<Category, 'id'>) => void;
  updateCategory: (id: string, data: Partial<Pick<Category, 'name' | 'color' | 'icon'>>) => void;
  deleteCategory: (id: string) => void;
  setTransactionPeriod: (period: TransactionPeriod) => void;
}

export interface MonthlyData {
  month: string;
  income: number;
  expense: number;
  balance: number;
}

export interface Budget {
  id: string;
  categoryId: string;
  amount: number;
  month: string; // Format: "2025-01"
}

export interface Goal {
  id: string;
  name: string;
  targetAmount: number;
  currentAmount: number;
  deadline?: string; // ISO date, optional
  color: string;
  createdAt: string;
}

export interface RecurringTransaction {
  id: string;
  type: TransactionType;
  amount: number;
  description: string;
  categoryId: string;
  accountId: string;
  frequency: 'daily' | 'weekly' | 'monthly' | 'yearly';
  dayOfWeek?: number; // 0-6 for weekly (0=Sunday)
  dayOfMonth?: number; // 1-31 for monthly/yearly
  startDate: string; // ISO date
  endDate?: string; // ISO date, optional
  lastGenerated?: string; // ISO date of last auto-creation
  isActive: boolean;
  createdAt: string;
}

export interface CategoryTotal {
  categoryId: string;
  categoryName: string;
  amount: number;
  percentage: number;
  color: string;
  icon: string;
}
