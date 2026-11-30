import { create } from 'zustand';
import { Account, Transaction, Category, Budget, Goal, RecurringTransaction, FinanceState, TransactionPeriod } from './types';
import { apiGet, apiPost } from './api';

/** Форма ответа /api/data для действий, возвращающих данные или сущности */
interface DataResponse {
  accounts?: Account[];
  transactions?: Transaction[];
  categories?: Category[];
  budgets?: Budget[];
  goals?: Goal[];
  recurring?: RecurringTransaction[];
  recurringTransactions?: RecurringTransaction[];
  account?: Account;
  transaction?: Transaction;
  budget?: Budget;
  goal?: Goal;
  category?: Category;
  count?: number;
}

function pickRecurring(data: DataResponse): RecurringTransaction[] {
  return data.recurring || data.recurringTransactions || [];
}

interface FinanceStore extends FinanceState {
  isInitialized: boolean;
  isLoading: boolean;
  initializeFromDB: () => Promise<void>;
  initializeDemoData: () => Promise<void>;
}

export const useFinanceStore = create<FinanceStore>()((set, get) => ({
  accounts: [],
  transactions: [],
  categories: [],
  budgets: [],
  goals: [],
  recurringTransactions: [],
  transactionPeriod: 'this-month' as TransactionPeriod,
  isInitialized: false,
  isLoading: true,

  initializeFromDB: async () => {
    try {
      const data = await apiGet<DataResponse>();
      set({
        accounts: data.accounts || [],
        transactions: data.transactions || [],
        categories: data.categories || [],
        budgets: data.budgets || [],
        goals: data.goals || [],
        recurringTransactions: pickRecurring(data),
        isInitialized: true,
        isLoading: false,
      });
    } catch {
      set({ isLoading: false });
    }
  },

  initializeDemoData: async () => {
    const state = get();
    if (state.accounts.length === 0 && state.transactions.length === 0) {
      try {
        const data = await apiPost<DataResponse>('initializeDemo');
        set({
          accounts: data.accounts || [],
          transactions: data.transactions || [],
          categories: data.categories || [],
          budgets: data.budgets || [],
          goals: data.goals || [],
          recurringTransactions: pickRecurring(data),
          isInitialized: true,
          isLoading: false,
        });
        return;
      } catch {
        // Fall through to set loading false
      }
    }
    set({ isLoading: false });
  },

  addAccount: async (accountData) => {
    try {
      const data = await apiPost<DataResponse>('addAccount', { ...accountData });
      if (data.account) {
        set((state) => ({ accounts: [...state.accounts, data.account as Account] }));
      }
    } catch {
      // Optimistic: add locally
      const newAccount: Account = {
        ...accountData,
        id: `acc-${Date.now().toString(36)}`,
        createdAt: new Date().toISOString(),
      };
      set((state) => ({ accounts: [...state.accounts, newAccount] }));
    }
  },

  updateAccount: async (id, data) => {
    // Optimistic update
    set((state) => ({
      accounts: state.accounts.map((acc) =>
        acc.id === id ? { ...acc, ...data } : acc
      ),
    }));
    try {
      await apiPost('updateAccount', { id, ...data });
    } catch {
      // Optimistic update already applied
    }
  },

  deleteAccount: async (id) => {
    set((state) => ({
      accounts: state.accounts.filter((acc) => acc.id !== id),
      transactions: state.transactions.filter((txn) => txn.accountId !== id && txn.toAccountId !== id),
    }));
    try {
      await apiPost('deleteAccount', { id });
    } catch {
      // Optimistic update already applied
    }
  },

  addTransaction: async (transactionData) => {
    try {
      const data = await apiPost<DataResponse>('addTransaction', { ...transactionData });
      // Refresh all data to get updated account balances
      await get().initializeFromDB();
      // Make sure the new transaction is in the list
      set((state) => {
        const exists = state.transactions.some((t) => t.id === data.transaction?.id);
        if (!exists && data.transaction) {
          return {
            transactions: [data.transaction, ...state.transactions].sort(
              (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
            ),
          };
        }
        return {};
      });
    } catch {
      // Optimistic local update
      const newTransaction: Transaction = {
        ...transactionData,
        id: `txn-${Date.now().toString(36)}`,
        createdAt: new Date().toISOString(),
      };
      const newAccounts = [...get().accounts];
      const accountIndex = newAccounts.findIndex((a) => a.id === transactionData.accountId);
      if (accountIndex !== -1) {
        if (transactionData.type === 'income') {
          newAccounts[accountIndex].balance += transactionData.amount;
        } else if (transactionData.type === 'expense') {
          newAccounts[accountIndex].balance -= transactionData.amount;
        } else if (transactionData.type === 'transfer' && transactionData.toAccountId) {
          newAccounts[accountIndex].balance -= transactionData.amount;
          const toIndex = newAccounts.findIndex((a) => a.id === transactionData.toAccountId);
          if (toIndex !== -1) {
            newAccounts[toIndex].balance += transactionData.amount;
          }
        }
      }
      set({
        transactions: [newTransaction, ...get().transactions].sort(
          (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
        ),
        accounts: newAccounts,
      });
    }
  },

  updateTransaction: async (id, data) => {
    // For updates, we need server to handle balance adjustments
    // Optimistic: refresh from server after update
    try {
      const result = await apiPost<DataResponse>('updateTransaction', { id, ...data });
      set((state) => ({
        transactions: state.transactions.map((t) => (t.id === id && result.transaction ? { ...t, ...result.transaction } : t)),
        accounts: result.accounts || state.accounts,
      }));
    } catch {
      // Optimistic local update (without balance adjustment for simplicity)
      set((state) => ({
        transactions: state.transactions.map((t) => (t.id === id ? { ...t, ...data } : t)),
      }));
    }
  },

  deleteTransaction: async (id) => {
    const txn = get().transactions.find((t) => t.id === id);
    if (!txn) return;

    // Optimistic update
    const newAccounts = [...get().accounts];
    const accIndex = newAccounts.findIndex((a) => a.id === txn.accountId);
    if (accIndex !== -1) {
      if (txn.type === 'income') {
        newAccounts[accIndex].balance -= txn.amount;
      } else if (txn.type === 'expense') {
        newAccounts[accIndex].balance += txn.amount;
      } else if (txn.type === 'transfer' && txn.toAccountId) {
        newAccounts[accIndex].balance += txn.amount;
        const toIndex = newAccounts.findIndex((a) => a.id === txn.toAccountId);
        if (toIndex !== -1) {
          newAccounts[toIndex].balance -= txn.amount;
        }
      }
    }
    set((state) => ({
      transactions: state.transactions.filter((t) => t.id !== id),
      accounts: newAccounts,
    }));

    try {
      const result = await apiPost<DataResponse>('deleteTransaction', { id });
      // Use server's account balances for accuracy
      if (result.accounts) {
        set({ accounts: result.accounts });
      }
    } catch {
      // Optimistic update already applied
    }
  },

  addBudget: async (budgetData) => {
    try {
      const data = await apiPost<DataResponse>('addBudget', { ...budgetData });
      if (data.budget) {
        set((state) => ({ budgets: [...state.budgets, data.budget as Budget] }));
      }
    } catch {
      const newBudget: Budget = {
        ...budgetData,
        id: `bgt-${Date.now().toString(36)}`,
      };
      set((state) => ({ budgets: [...state.budgets, newBudget] }));
    }
  },

  updateBudget: async (id, data) => {
    set((state) => ({
      budgets: state.budgets.map((b) =>
        b.id === id ? { ...b, ...data } : b
      ),
    }));
    try {
      await apiPost('updateBudget', { id, ...data });
    } catch {
      // Optimistic update already applied
    }
  },

  deleteBudget: async (id) => {
    set((state) => ({
      budgets: state.budgets.filter((b) => b.id !== id),
    }));
    try {
      await apiPost('deleteBudget', { id });
    } catch {
      // Optimistic update already applied
    }
  },

  addGoal: async (goalData) => {
    try {
      const data = await apiPost<DataResponse>('addGoal', { ...goalData });
      if (data.goal) {
        set((state) => ({ goals: [...state.goals, data.goal as Goal] }));
      }
    } catch {
      const newGoal: Goal = {
        ...goalData,
        id: `goal-${Date.now().toString(36)}`,
        createdAt: new Date().toISOString(),
      };
      set((state) => ({ goals: [...state.goals, newGoal] }));
    }
  },

  updateGoal: async (id, data) => {
    set((state) => ({
      goals: state.goals.map((g) =>
        g.id === id ? { ...g, ...data } : g
      ),
    }));
    try {
      await apiPost('updateGoal', { id, ...data });
    } catch {
      // Optimistic update already applied
    }
  },

  deleteGoal: async (id) => {
    set((state) => ({
      goals: state.goals.filter((g) => g.id !== id),
    }));
    try {
      await apiPost('deleteGoal', { id });
    } catch {
      // Optimistic update already applied
    }
  },

  addToGoal: async (id, amount) => {
    set((state) => ({
      goals: state.goals.map((g) =>
        g.id === id
          ? { ...g, currentAmount: Math.min(g.targetAmount, g.currentAmount + amount) }
          : g
      ),
    }));
    try {
      await apiPost('addToGoal', { id, amount });
    } catch {
      // Optimistic update already applied
    }
  },

  addRecurringTransaction: async (rtData) => {
    try {
      const data = await apiPost<{ recurring?: RecurringTransaction }>('addRecurring', { ...rtData });
      const created = data.recurring;
      if (created) {
        set((state) => ({ recurringTransactions: [...state.recurringTransactions, created] }));
      }
    } catch {
      const newRt: RecurringTransaction = {
        ...rtData,
        id: `rt-${Date.now().toString(36)}`,
        createdAt: new Date().toISOString(),
      };
      set((state) => ({ recurringTransactions: [...state.recurringTransactions, newRt] }));
    }
  },

  updateRecurringTransaction: async (id, data) => {
    set((state) => ({
      recurringTransactions: state.recurringTransactions.map((rt) =>
        rt.id === id ? { ...rt, ...data } : rt
      ),
    }));
    try {
      await apiPost('updateRecurring', { id, ...data });
    } catch {
      // Optimistic update already applied
    }
  },

  deleteRecurringTransaction: async (id) => {
    set((state) => ({
      recurringTransactions: state.recurringTransactions.filter((rt) => rt.id !== id),
    }));
    try {
      await apiPost('deleteRecurring', { id });
    } catch {
      // Optimistic update already applied
    }
  },

  toggleRecurringTransaction: async (id) => {
    set((state) => ({
      recurringTransactions: state.recurringTransactions.map((rt) =>
        rt.id === id ? { ...rt, isActive: !rt.isActive } : rt
      ),
    }));
    try {
      await apiPost('toggleRecurring', { id });
    } catch {
      // Optimistic update already applied
    }
  },

  generateRecurringTransactions: async (): Promise<number> => {
    try {
      const data = await apiPost<DataResponse>('generateRecurring');
      if (data.count && data.count > 0) {
        // Refresh all data to get the new transactions and updated accounts
        await get().initializeFromDB();
      }
      return data.count || 0;
    } catch {
      // Return 0 on failure
    }
    return 0;
  },

  importData: async (data) => {
    try {
      const result = await apiPost<DataResponse>('importData', { ...data });
      set({
        accounts: result.accounts ?? get().accounts,
        transactions: result.transactions ?? get().transactions,
        categories: result.categories ?? get().categories,
        budgets: result.budgets ?? get().budgets,
        goals: result.goals ?? get().goals,
        recurringTransactions: result.recurringTransactions ?? get().recurringTransactions,
      });
    } catch {
      // Fallback: local update
      set((state) => ({
        accounts: data.accounts ?? state.accounts,
        transactions: data.transactions ?? state.transactions,
        categories: data.categories ?? state.categories,
        budgets: data.budgets ?? state.budgets,
        goals: data.goals ?? state.goals,
        recurringTransactions: data.recurringTransactions ?? state.recurringTransactions,
      }));
    }
  },

  resetData: async () => {
    try {
      const data = await apiPost<DataResponse>('resetData');
      set({
        accounts: data.accounts || [],
        transactions: data.transactions || [],
        categories: data.categories || [],
        budgets: data.budgets || [],
        goals: data.goals || [],
        recurringTransactions: data.recurringTransactions || [],
      });
    } catch {
      // Cannot reset offline
    }
  },

  clearAllData: async () => {
    try {
      const data = await apiPost<DataResponse>('clearAllData');
      set({
        accounts: [],
        transactions: [],
        categories: data.categories || [],
        budgets: [],
        goals: [],
        recurringTransactions: [],
      });
    } catch {
      // Cannot clear offline
    }
  },

  addCategory: async (categoryData) => {
    try {
      const data = await apiPost<DataResponse>('addCategory', { ...categoryData });
      if (data.category) {
        set((state) => ({ categories: [...state.categories, data.category as Category] }));
      }
    } catch {
      const newCategory: Category = {
        ...categoryData,
        id: `cat-custom-${Date.now().toString(36)}`,
      };
      set((state) => ({ categories: [...state.categories, newCategory] }));
    }
  },

  updateCategory: async (id, data) => {
    // Optimistic update
    set((state) => ({
      categories: state.categories.map((c) =>
        c.id === id ? { ...c, ...data } : c
      ),
    }));
    try {
      await apiPost('updateCategory', { id, ...data });
    } catch {
      // Optimistic update already applied
    }
  },

  deleteCategory: async (id) => {
    set((state) => ({
      categories: state.categories.filter((c) => c.id !== id),
    }));
    try {
      await apiPost('deleteCategory', { id });
    } catch {
      // Optimistic update already applied
    }
  },

  setTransactionPeriod: async (period: TransactionPeriod) => {
    set({ transactionPeriod: period });
    // Also update auth store's transaction period on the server
    try {
      await apiPost('setTransactionPeriod', { period });
    } catch {
      // Optimistic update already applied
    }
  },
}));
