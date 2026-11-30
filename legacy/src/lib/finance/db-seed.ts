import { db } from '@/lib/db';
import type { Prisma } from '@prisma/client';
import { DEFAULT_CATEGORIES, DEFAULT_ACCOUNTS, generateMockTransactions } from './constants';
import { generateId, userCategoryId } from './db-utils';
import { format } from 'date-fns';

type Client = Prisma.TransactionClient | typeof db;

/**
 * Seed the default categories of one user using upsert (their ids are derived through
 * `userCategoryId`). Safe to call multiple times — will not duplicate categories.
 */
export async function seedDefaultCategories(userId: string, client: Client = db): Promise<void> {
  for (const cat of DEFAULT_CATEGORIES) {
    const id = userCategoryId(userId, cat.id);
    await client.category.upsert({
      where: { id },
      update: { name: cat.name, type: cat.type, icon: cat.icon, color: cat.color },
      create: { id, name: cat.name, type: cat.type, icon: cat.icon, color: cat.color, userId },
    });
  }
}

/** Ids of the default categories that belong to this user. */
export function defaultCategoryIds(userId: string): string[] {
  return DEFAULT_CATEGORIES.map((c) => userCategoryId(userId, c.id));
}

/**
 * Get current month in "yyyy-MM" format for budgets.
 */
function getCurrentMonth(): string {
  return format(new Date(), 'yyyy-MM');
}

/**
 * Seed demo data for one user: accounts, transactions, budgets, goals, and recurring
 * transactions. Account and operation ids are always freshly generated, so different
 * users never share rows. Only seeds if this user has no data yet.
 */
export async function seedDemoData(userId: string): Promise<void> {
  // Check if this user already has data
  const [accountCount, transactionCount] = await Promise.all([
    db.account.count({ where: { userId } }),
    db.transaction.count({ where: { userId } }),
  ]);

  if (accountCount > 0 || transactionCount > 0) {
    return; // Already has data, skip seeding
  }

  // Ensure the user's default categories exist first
  await seedDefaultCategories(userId);

  const categoryId = (defaultId: string) => userCategoryId(userId, defaultId);

  // Seed accounts with freshly generated ids, mapped from the historical demo ids
  const accountIdByDemoId = new Map<string, string>();
  for (const acc of DEFAULT_ACCOUNTS) {
    const id = generateId('acc');
    accountIdByDemoId.set(acc.id, id);
    await db.account.create({
      data: {
        id,
        name: acc.name,
        type: acc.type,
        balance: acc.balance,
        currency: acc.currency,
        color: acc.color,
        createdAt: new Date(acc.createdAt),
        userId,
      },
    });
  }
  const accountId = (demoId: string) => accountIdByDemoId.get(demoId) ?? generateId('acc');

  // Seed transactions (generated mock data, ids generated anew)
  const mockTransactions = generateMockTransactions({ categoryId, accountId });
  for (const txn of mockTransactions) {
    await db.transaction.create({
      data: {
        id: generateId('txn'),
        type: txn.type,
        amount: txn.amount,
        description: txn.description,
        categoryId: txn.categoryId,
        accountId: txn.accountId,
        toAccountId: txn.toAccountId ?? null,
        date: new Date(txn.date),
        createdAt: new Date(txn.createdAt),
        userId,
      },
    });
  }

  // Seed budgets
  const currentMonth = getCurrentMonth();
  const defaultBudgets = [
    { categoryId: 'cat-food', amount: 30000 },
    { categoryId: 'cat-transport', amount: 10000 },
    { categoryId: 'cat-housing', amount: 50000 },
    { categoryId: 'cat-entertainment', amount: 15000 },
    { categoryId: 'cat-cafe', amount: 15000 },
  ];

  for (const bgt of defaultBudgets) {
    await db.budget.create({
      data: { id: generateId('bgt'), categoryId: categoryId(bgt.categoryId), amount: bgt.amount, month: currentMonth, userId },
    });
  }

  // Seed goals
  const defaultGoals = [
    { name: 'Отпуск', targetAmount: 150000, currentAmount: 45000, color: '#3b82f6' },
    { name: 'Резервный фонд', targetAmount: 500000, currentAmount: 280000, color: '#f59e0b' },
  ];

  for (const goal of defaultGoals) {
    await db.goal.create({ data: { id: generateId('goal'), ...goal, userId } });
  }

  // Seed recurring transactions
  const today = new Date();
  const todayStr = format(today, 'yyyy-MM-dd');

  const defaultRecurring = [
    {
      type: 'expense',
      amount: 50000,
      description: 'Аренда квартиры',
      categoryId: 'cat-housing',
      accountId: 'acc-main',
      frequency: 'monthly',
      dayOfMonth: 1,
    },
    {
      type: 'expense',
      amount: 299,
      description: 'Подписка Яндекс Плюс',
      categoryId: 'cat-subscriptions',
      accountId: 'acc-main',
      frequency: 'monthly',
      dayOfMonth: 15,
    },
    {
      type: 'income',
      amount: 180000,
      description: 'Зарплата',
      categoryId: 'cat-salary',
      accountId: 'acc-main',
      frequency: 'monthly',
      dayOfMonth: 5,
    },
  ];

  for (const rt of defaultRecurring) {
    await db.recurringTransaction.create({
      data: {
        id: generateId('rt'),
        type: rt.type,
        amount: rt.amount,
        description: rt.description,
        categoryId: categoryId(rt.categoryId),
        accountId: accountId(rt.accountId),
        frequency: rt.frequency,
        dayOfMonth: rt.dayOfMonth,
        startDate: new Date(todayStr),
        isActive: true,
        userId,
      },
    });
  }
}

/**
 * Force reset and re-seed demo data of one user.
 * Clears this user's data and seeds fresh demo data; other users keep theirs.
 */
export async function resetAndSeedDemoData(userId: string): Promise<void> {
  // Delete this user's data in correct order (respecting foreign keys)
  await db.transaction.deleteMany({ where: { userId } });
  await db.budget.deleteMany({ where: { userId } });
  await db.goal.deleteMany({ where: { userId } });
  await db.recurringTransaction.deleteMany({ where: { userId } });
  await db.account.deleteMany({ where: { userId } });
  await db.category.deleteMany({ where: { userId } });

  // Re-seed
  await seedDemoData(userId);
}

/**
 * Clear all data of one user but keep their default categories.
 */
export async function clearAllUserData(userId: string): Promise<void> {
  await db.transaction.deleteMany({ where: { userId } });
  await db.budget.deleteMany({ where: { userId } });
  await db.goal.deleteMany({ where: { userId } });
  await db.recurringTransaction.deleteMany({ where: { userId } });
  await db.account.deleteMany({ where: { userId } });

  // Delete only custom categories (not the user's default ones)
  const keepIds = defaultCategoryIds(userId);
  await db.category.deleteMany({
    where: { userId, id: { notIn: keepIds } },
  });
}
