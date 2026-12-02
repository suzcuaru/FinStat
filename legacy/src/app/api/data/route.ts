import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { generateId, transactionDateToISO, userCategoryId } from '@/lib/finance/db-utils';
import {
  getSessionUser,
  hashPassword,
  HttpError,
  isLegacyHash,
  requireAdmin,
  requireSession,
  toSessionUser,
  validateName,
  validatePassword,
  verifyPassword,
  type SessionUser,
} from '@/lib/finance/auth';
import { toMinor } from '@/lib/finance/ledger-postings';
import {
  EQUITY_ACCOUNT_ID,
  ensureAccountLedgerAccount,
  ensureCategoryLedgerAccount,
  ensureLedger,
  ledgerIntegrity,
  rebuildLedgerNow,
  recordOperation,
  refreshAccountBalances,
  reverseOperation,
  touchesMoney,
  writeLedgerEntry,
} from '@/lib/finance/ledger';
import { seedDefaultCategories, seedDemoData, resetAndSeedDemoData, clearAllUserData } from '@/lib/finance/db-seed';
import { DEFAULT_CATEGORIES } from '@/lib/finance/constants';
import { isLastAdmin, isValidRole } from '@/lib/finance/admin-rules';
import { differenceInDays, differenceInWeeks, differenceInMonths, differenceInYears } from 'date-fns';
import { isMaintenanceActive, maintenanceGuard } from '@/lib/finance/backups/maintenance';
import {
  handleCreateBackupNow,
  handleDeleteBackup,
  handleGetBackupSettings,
  handleListBackups,
  handleRestoreBackup,
  handleRetryBackupUpload,
  handleSetBackupSettings,
  handleTestFtpConnection,
} from '@/lib/finance/backups/actions';

// ─── Ensure a user's default categories are seeded on their first call ─────────
const usersWithCategories = new Set<string>();
async function ensureCategories(userId: string) {
  if (!usersWithCategories.has(userId)) {
    await seedDefaultCategories(userId);
    usersWithCategories.add(userId);
  }
}


// ─── Helper: serialize a transaction row for the frontend ───────────
function serializeTransaction(txn: Record<string, unknown>) {
  return {
    id: txn.id,
    type: txn.type,
    amount: txn.amount,
    description: txn.description,
    categoryId: txn.categoryId,
    accountId: txn.accountId,
    toAccountId: txn.toAccountId ?? null,
    date: transactionDateToISO(txn.date as Date | string),
    createdAt: transactionDateToISO(txn.createdAt as Date | string),
    updatedAt: transactionDateToISO(txn.updatedAt as Date | string),
    category: txn.category
      ? {
          id: (txn.category as Record<string, unknown>).id,
          name: (txn.category as Record<string, unknown>).name,
          type: (txn.category as Record<string, unknown>).type,
          icon: (txn.category as Record<string, unknown>).icon,
          color: (txn.category as Record<string, unknown>).color,
        }
      : undefined,
    account: txn.account
      ? {
          id: (txn.account as Record<string, unknown>).id,
          name: (txn.account as Record<string, unknown>).name,
          type: (txn.account as Record<string, unknown>).type,
        }
      : undefined,
    toAccount: txn.toAccount
      ? {
          id: (txn.toAccount as Record<string, unknown>).id,
          name: (txn.toAccount as Record<string, unknown>).name,
          type: (txn.toAccount as Record<string, unknown>).type,
        }
      : undefined,
  };
}

// ─── Helper: serialize a budget row with category ───────────────────
function serializeBudget(bgt: Record<string, unknown>) {
  return {
    id: bgt.id,
    categoryId: bgt.categoryId,
    amount: bgt.amount,
    month: bgt.month,
    category: bgt.category
      ? {
          id: (bgt.category as Record<string, unknown>).id,
          name: (bgt.category as Record<string, unknown>).name,
          type: (bgt.category as Record<string, unknown>).type,
          icon: (bgt.category as Record<string, unknown>).icon,
          color: (bgt.category as Record<string, unknown>).color,
        }
      : undefined,
  };
}

// ─── Helper: serialize a recurring transaction ──────────────────────
function serializeRecurring(rt: Record<string, unknown>) {
  return {
    id: rt.id,
    type: rt.type,
    amount: rt.amount,
    description: rt.description,
    categoryId: rt.categoryId,
    accountId: rt.accountId,
    frequency: rt.frequency,
    dayOfWeek: rt.dayOfWeek ?? null,
    dayOfMonth: rt.dayOfMonth ?? null,
    startDate: transactionDateToISO(rt.startDate as Date | string),
    endDate: rt.endDate ? transactionDateToISO(rt.endDate as Date | string) : null,
    lastGenerated: rt.lastGenerated ? transactionDateToISO(rt.lastGenerated as Date | string) : null,
    isActive: rt.isActive,
    createdAt: transactionDateToISO(rt.createdAt as Date | string),
    updatedAt: transactionDateToISO(rt.updatedAt as Date | string),
    category: rt.category
      ? {
          id: (rt.category as Record<string, unknown>).id,
          name: (rt.category as Record<string, unknown>).name,
          type: (rt.category as Record<string, unknown>).type,
          icon: (rt.category as Record<string, unknown>).icon,
          color: (rt.category as Record<string, unknown>).color,
        }
      : undefined,
    account: rt.account
      ? {
          id: (rt.account as Record<string, unknown>).id,
          name: (rt.account as Record<string, unknown>).name,
        }
      : undefined,
  };
}

// ─── Helper: serialize a goal ───────────────────────────────────────
function serializeGoal(goal: Record<string, unknown>) {
  return {
    id: goal.id,
    name: goal.name,
    targetAmount: goal.targetAmount,
    currentAmount: goal.currentAmount,
    deadline: goal.deadline ? transactionDateToISO(goal.deadline as Date | string) : null,
    color: goal.color,
    createdAt: transactionDateToISO(goal.createdAt as Date | string),
    updatedAt: transactionDateToISO(goal.updatedAt as Date | string),
  };
}

// ═══════════════════════════════════════════════════════════════════════
//  GET handler — returns all data for initial load (signed-in users only)
// ═══════════════════════════════════════════════════════════════════════
export async function GET(request: NextRequest) {
  // Режим обслуживания на время восстановления из копии
  const maintenance = maintenanceGuard();
  if (maintenance) {
    return maintenance;
  }
  try {
    const sessionUser = await requireSession(request);
    const user = await db.user.findUnique({ where: { id: sessionUser.id } });
    if (!user) {
      return NextResponse.json({ error: 'Требуется вход' }, { status: 401 });
    }

    await ensureCategories(user.id);
    await ensureLedger(user.id);

    const [accounts, transactions, categories, budgets, goals, recurring] = await Promise.all([
      db.account.findMany({ where: { userId: user.id }, orderBy: { createdAt: 'asc' } }),
      db.transaction.findMany({
        where: { userId: user.id },
        include: { category: true, account: true, toAccount: true },
        orderBy: { date: 'desc' },
      }),
      db.category.findMany({ where: { userId: user.id }, orderBy: { name: 'asc' } }),
      db.budget.findMany({ where: { userId: user.id }, include: { category: true } }),
      db.goal.findMany({ where: { userId: user.id }, orderBy: { createdAt: 'asc' } }),
      db.recurringTransaction.findMany({ where: { userId: user.id }, include: { category: true, account: true }, orderBy: { createdAt: 'asc' } }),
    ]);

    return NextResponse.json({
      accounts: accounts.map((a) => ({
        id: a.id,
        name: a.name,
        type: a.type,
        balance: a.balance,
        currency: a.currency,
        color: a.color,
        excludeFromBalance: a.excludeFromBalance ?? false,
        creditLimit: a.creditLimit ?? null,
        interestRate: a.interestRate ?? null,
        gracePeriodDays: a.gracePeriodDays ?? null,
        paymentDueDay: a.paymentDueDay ?? null,
        minimumPayment: a.minimumPayment ?? null,
        createdAt: transactionDateToISO(a.createdAt),
        updatedAt: transactionDateToISO(a.updatedAt),
      })),
      transactions: transactions.map(serializeTransaction),
      categories: categories.map((c) => ({
        id: c.id,
        name: c.name,
        type: c.type,
        icon: c.icon,
        color: c.color,
      })),
      budgets: budgets.map(serializeBudget),
      goals: goals.map(serializeGoal),
      recurring: recurring.map(serializeRecurring),
      auth: userAuthPayload(user),
    });
  } catch (error) {
    if (error instanceof HttpError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error('GET /api/data error:', error);
    return NextResponse.json(
      { error: 'Ошибка при загрузке данных' },
      { status: 500 }
    );
  }
}

// ═══════════════════════════════════════════════════════════════════════
//  POST handler — unified action dispatcher
// ═══════════════════════════════════════════════════════════════════════
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { action, ...data } = body as { action: string; [key: string]: unknown };

    // Actions the splash screen needs before signing in
    if (action === 'getAuth') {
      return await handleGetAuth(request);
    }
    // Режим обслуживания: всё, кроме getAuth и самого восстановления, получает 503
    if (action !== 'restoreBackup') {
      const maintenance = maintenanceGuard();
      if (maintenance) {
        return maintenance;
      }
    }
    if (action === 'healthCheck') {
      return await handleHealthCheck();
    }
    if (action === 'checkIntegrity') {
      return await handleCheckIntegrity(request);
    }

    // Everything else requires a session; data is scoped to the signed-in user
    const sessionUser = await requireSession(request);
    await ensureCategories(sessionUser.id);
    await ensureLedger(sessionUser.id);

    switch (action) {
      // ─── Auth actions ───────────────────────────────────────────────
      case 'changePassword':
        return await handleChangePassword(sessionUser, data as { currentPassword: string; newPassword: string });
      case 'completeOnboarding':
        return await handleCompleteOnboarding(sessionUser);
      case 'setAiEnabled':
        return await handleSetAiEnabled(sessionUser, data as { enabled: boolean });
      case 'setTransactionPeriod':
        return await handleSetTransactionPeriod(sessionUser, data as { period: string });
      case 'setAiProviders':
        return await handleSetAiProviders(sessionUser, data as { providers: string; activeProvider: string });
      case 'setUserName':
        return await handleSetUserName(sessionUser, data as { name: string });
      case 'updateCategory':
        return await handleUpdateCategory(sessionUser, data as { id: string; name?: string; color?: string; icon?: string });
      case 'deleteCategoryWithAction':
        return await handleDeleteCategoryWithAction(sessionUser, data as { id: string; deleteMode: 'delete' | 'move'; targetCategoryId?: string });

      // ─── Account actions ────────────────────────────────────────────
      case 'getAccounts':
        return await handleGetAccounts(sessionUser);
      case 'addAccount':
        return await handleAddAccount(sessionUser, data as { name: string; type: string; balance: number; currency: string; color: string });
      case 'updateAccount':
        return await handleUpdateAccount(sessionUser, data as { id: string; [key: string]: unknown });
      case 'deleteAccount':
        return await handleDeleteAccount(sessionUser, data as { id: string });

      // ─── Transaction actions ────────────────────────────────────────
      case 'getTransactions':
        return await handleGetTransactions(sessionUser);
      case 'addTransaction':
        return await handleAddTransaction(sessionUser, data as {
          type: string; amount: number; description: string; categoryId: string;
          accountId: string; toAccountId?: string; date: string;
        });
      case 'updateTransaction':
        return await handleUpdateTransaction(sessionUser, data as { id: string; [key: string]: unknown });
      case 'deleteTransaction':
        return await handleDeleteTransaction(sessionUser, data as { id: string });

      // ─── Category actions ───────────────────────────────────────────
      case 'getCategories':
        return await handleGetCategories(sessionUser);
      case 'addCategory':
        return await handleAddCategory(sessionUser, data as { name: string; type: string; icon: string; color: string });
      case 'deleteCategory':
        return await handleDeleteCategory(sessionUser, data as { id: string });

      // ─── Budget actions ─────────────────────────────────────────────
      case 'getBudgets':
        return await handleGetBudgets(sessionUser);
      case 'addBudget':
        return await handleAddBudget(sessionUser, data as { categoryId: string; amount: number; month: string });
      case 'updateBudget':
        return await handleUpdateBudget(sessionUser, data as { id: string; [key: string]: unknown });
      case 'deleteBudget':
        return await handleDeleteBudget(sessionUser, data as { id: string });

      // ─── Goal actions ───────────────────────────────────────────────
      case 'getGoals':
        return await handleGetGoals(sessionUser);
      case 'addGoal':
        return await handleAddGoal(sessionUser, data as { name: string; targetAmount: number; currentAmount: number; deadline?: string; color: string });
      case 'updateGoal':
        return await handleUpdateGoal(sessionUser, data as { id: string; [key: string]: unknown });
      case 'deleteGoal':
        return await handleDeleteGoal(sessionUser, data as { id: string });
      case 'addToGoal':
        return await handleAddToGoal(sessionUser, data as { id: string; amount: number });

      // ─── Recurring transaction actions ──────────────────────────────
      case 'getRecurring':
        return await handleGetRecurring(sessionUser);
      case 'addRecurring':
        return await handleAddRecurring(sessionUser, data as {
          type: string; amount: number; description: string; categoryId: string;
          accountId: string; frequency: string; dayOfWeek?: number; dayOfMonth?: number;
          startDate: string; endDate?: string; isActive: boolean;
        });
      case 'updateRecurring':
        return await handleUpdateRecurring(sessionUser, data as { id: string; [key: string]: unknown });
      case 'deleteRecurring':
        return await handleDeleteRecurring(sessionUser, data as { id: string });
      case 'toggleRecurring':
        return await handleToggleRecurring(sessionUser, data as { id: string });
      case 'generateRecurring':
        return await handleGenerateRecurring(sessionUser);

      // ─── Data management actions ────────────────────────────────────
      case 'getAllData':
        return await handleGetAllData(sessionUser);
      case 'importData':
        return await handleImportData(sessionUser, data as {
          accounts?: Array<Record<string, unknown>>; transactions?: Array<Record<string, unknown>>;
          categories?: Array<Record<string, unknown>>; budgets?: Array<Record<string, unknown>>;
          goals?: Array<Record<string, unknown>>; recurringTransactions?: Array<Record<string, unknown>>;
        });
      case 'resetData':
        return await handleResetData(sessionUser);
      case 'clearAllData':
        return await handleClearAllData(sessionUser);
      case 'initializeDemo':
        return await handleInitializeDemo(sessionUser);

      // ─── Settings & backup actions ─────────────────────────────────
      case 'getSettings':
        return await handleGetSettings(sessionUser);
      case 'setSetting':
        return await handleSetSetting(sessionUser, data as { key: string; value: string });
      case 'getAllSettings':
        return await handleGetSettings(sessionUser);

      // ─── Server-wide backups (admin only) ─────────────────────────
      case 'getBackupSettings':
        requireAdmin(sessionUser);
        return await handleGetBackupSettings();
      case 'setBackupSettings':
        return await handleSetBackupSettings(requireAdmin(sessionUser), data as { settings: unknown });
      case 'testFtpConnection':
        requireAdmin(sessionUser);
        return await handleTestFtpConnection();
      case 'listBackups':
        requireAdmin(sessionUser);
        return await handleListBackups();
      case 'createBackupNow':
        requireAdmin(sessionUser);
        return await handleCreateBackupNow();
      case 'retryBackupUpload':
        return await handleRetryBackupUpload(requireAdmin(sessionUser), data as { backupId: string });
      case 'deleteBackup':
        return await handleDeleteBackup(requireAdmin(sessionUser), data as { backupId: string });
      case 'restoreBackup':
        return await handleRestoreBackup(request, requireAdmin(sessionUser), data as { backupId: string; password: string });

      // ─── Administration (admin only) ───────────────────────────────
      case 'listUsers':
        requireAdmin(sessionUser);
        return await handleListUsers();
      case 'setUserRole':
        return await handleSetUserRole(requireAdmin(sessionUser), data as { userId: string; role: string });
      case 'setUserPassword':
        return await handleSetUserPassword(requireAdmin(sessionUser), data as { userId: string; newPassword: string });
      case 'deleteUser':
        return await handleDeleteUser(requireAdmin(sessionUser), data as { userId: string });

      default:
        return NextResponse.json(
          { error: `Неизвестное действие: ${action}` },
          { status: 400 }
        );
    }
  } catch (error) {
    if (error instanceof HttpError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error('POST /api/data error:', error);
    const message = error instanceof Error ? error.message : 'Произошла внутренняя ошибка сервера';
    return NextResponse.json(
      { error: message },
      { status: 500 }
    );
  }
}

// ═══════════════════════════════════════════════════════════════════════
//  AUTH HANDLERS
// ═══════════════════════════════════════════════════════════════════════

/** The auth payload for a signed-in user (contract section 6). */
function userAuthPayload(user: {
  id: string;
  name: string;
  role: string;
  onboardingCompleted: boolean;
  aiEnabled: boolean;
  transactionPeriod: string;
  aiProviders: string;
  activeAiProvider: string;
  createdAt: Date;
}) {
  return {
    isFirstLaunch: false,
    onboardingCompleted: user.onboardingCompleted,
    aiEnabled: user.aiEnabled,
    transactionPeriod: user.transactionPeriod,
    aiProviders: user.aiProviders,
    activeAiProvider: user.activeAiProvider,
    userName: user.name,
    user: toSessionUser(user),
  };
}

/**
 * getAuth: without a session — only { isFirstLaunch } (TRUE when there are no
 * users yet); with a session — the full payload of the signed-in user.
 * Во время восстановления из копии отвечает как обычно и добавляет maintenance.
 */
async function handleGetAuth(request: NextRequest) {
  const sessionUser = await getSessionUser(request);
  if (sessionUser) {
    const user = await db.user.findUnique({ where: { id: sessionUser.id } });
    if (user) {
      return NextResponse.json({ ...userAuthPayload(user), maintenance: isMaintenanceActive() });
    }
  }
  const userCount = await db.user.count();
  return NextResponse.json({ isFirstLaunch: userCount === 0, maintenance: isMaintenanceActive() });
}

/** changePassword { currentPassword, newPassword } — to yourself; 400 on a wrong current one. */
async function handleChangePassword(user: SessionUser, data: { currentPassword: unknown; newPassword: unknown }) {
  if (typeof data.currentPassword !== 'string' || typeof data.newPassword !== 'string') {
    return NextResponse.json({ error: 'Укажите текущий и новый пароль' }, { status: 400 });
  }
  const passwordError = validatePassword(data.newPassword);
  if (passwordError) {
    return NextResponse.json({ error: passwordError }, { status: 400 });
  }
  const dbUser = await db.user.findUnique({ where: { id: user.id } });
  const ok = dbUser ? await verifyPassword(data.currentPassword, dbUser.passwordHash) : false;
  if (!dbUser || !ok) {
    return NextResponse.json({ error: 'Неверный текущий пароль' }, { status: 400 });
  }
  // Hashing the new password also upgrades a still-legacy hash
  await db.user.update({
    where: { id: user.id },
    data: { passwordHash: await hashPassword(data.newPassword) },
  });
  return NextResponse.json({ success: true });
}

async function handleSetUserName(user: SessionUser, data: { name: unknown }) {
  const nameError = validateName(data.name);
  if (nameError) {
    return NextResponse.json({ error: nameError }, { status: 400 });
  }
  const name = (data.name as string).trim();
  const taken = await db.user.findFirst({ where: { name, id: { not: user.id } } });
  if (taken) {
    return NextResponse.json({ error: 'Это имя уже занято' }, { status: 409 });
  }
  await db.user.update({ where: { id: user.id }, data: { name } });
  return NextResponse.json({ success: true });
}

async function handleCompleteOnboarding(user: SessionUser) {
  await db.user.update({
    where: { id: user.id },
    data: { onboardingCompleted: true },
  });
  return NextResponse.json({ success: true });
}

async function handleSetAiEnabled(user: SessionUser, data: { enabled: boolean }) {
  await db.user.update({
    where: { id: user.id },
    data: { aiEnabled: data.enabled },
  });
  return NextResponse.json({ success: true });
}

async function handleSetTransactionPeriod(user: SessionUser, data: { period: string }) {
  await db.user.update({
    where: { id: user.id },
    data: { transactionPeriod: data.period },
  });
  return NextResponse.json({ success: true });
}

async function handleSetAiProviders(user: SessionUser, data: { providers: string; activeProvider: string }) {
  await db.user.update({
    where: { id: user.id },
    data: { aiProviders: data.providers, activeAiProvider: data.activeProvider },
  });
  return NextResponse.json({ success: true });
}

// ═══════════════════════════════════════════════════════════════════════
//  ACCOUNT HANDLERS
// ═══════════════════════════════════════════════════════════════════════

function serializeAccount(a: Record<string, unknown>) {
  return {
    id: a.id, name: a.name, type: a.type, balance: a.balance,
    currency: a.currency, color: a.color,
    excludeFromBalance: a.excludeFromBalance ?? false,
    creditLimit: a.creditLimit ?? null,
    interestRate: a.interestRate ?? null,
    gracePeriodDays: a.gracePeriodDays ?? null,
    paymentDueDay: a.paymentDueDay ?? null,
    minimumPayment: a.minimumPayment ?? null,
    createdAt: transactionDateToISO(a.createdAt as Date | string),
    updatedAt: transactionDateToISO(a.updatedAt as Date | string),
  };
}

async function handleGetAccounts(user: SessionUser) {
  const accounts = await db.account.findMany({ where: { userId: user.id }, orderBy: { createdAt: 'asc' } });
  return NextResponse.json({
    accounts: accounts.map((a) => serializeAccount(a as unknown as Record<string, unknown>)),
  });
}

async function handleAddAccount(user: SessionUser, data: { name: string; type: string; balance: number; currency: string; color: string; excludeFromBalance?: boolean; creditLimit?: number; interestRate?: number; gracePeriodDays?: number; paymentDueDay?: number; minimumPayment?: number }) {
  const id = generateId('acc');
  const account = await db.$transaction(async (tx) => {
    const created = await tx.account.create({
      data: {
        id,
        name: data.name,
        type: data.type,
        balance: data.balance,
        currency: data.currency,
        color: data.color,
        excludeFromBalance: data.excludeFromBalance ?? false,
        creditLimit: data.creditLimit ?? null,
        interestRate: data.interestRate ?? null,
        gracePeriodDays: data.gracePeriodDays ?? null,
        paymentDueDay: data.paymentDueDay ?? null,
        minimumPayment: data.minimumPayment ?? null,
        userId: user.id,
      },
    });

    // The starting balance is an opening entry in the journal, not a bare number
    await ensureAccountLedgerAccount(tx, created, user.id);
    const opening = toMinor(Number(data.balance ?? 0));
    if (opening !== 0) {
      await writeLedgerEntry(tx, {
        kind: 'opening',
        date: new Date(),
        description: 'Начальный остаток',
        userId: user.id,
        postings: [
          { ledgerAccountId: created.id, amountMinor: opening },
          { ledgerAccountId: EQUITY_ACCOUNT_ID, amountMinor: -opening },
        ],
      });
    }

    return created;
  });
  return NextResponse.json({
    account: serializeAccount(account as unknown as Record<string, unknown>),
  });
}

async function handleUpdateAccount(user: SessionUser, data: { id: string; [key: string]: unknown }) {
  const { id, ...updateData } = data;

  // The row must belong to the signed-in user: someone else's id is simply not found
  const owned = await db.account.findFirst({ where: { id: id as string, userId: user.id }, select: { id: true } });
  if (!owned) {
    return NextResponse.json({ error: 'Счёт не найден' }, { status: 404 });
  }

  // Only allow updating specific fields
  const allowedFields = ['name', 'type', 'balance', 'currency', 'color', 'excludeFromBalance', 'creditLimit', 'interestRate', 'gracePeriodDays', 'paymentDueDay', 'minimumPayment'] as const;
  const filteredData: Record<string, unknown> = {};
  for (const field of allowedFields) {
    if (field in updateData) {
      filteredData[field] = updateData[field];
    }
  }

  // The balance belongs to the journal: a requested change becomes an adjustment entry
  const requestedBalance = 'balance' in filteredData ? toMinor(Number(filteredData.balance)) : null;
  delete filteredData.balance;

  const account = await db.$transaction(async (tx) => {
    if (requestedBalance !== null) {
      const ledgerAccount = await tx.ledgerAccount.findFirst({ where: { id: id as string, userId: user.id } });
      if (!ledgerAccount) {
        throw new Error('Журнал проводок не содержит этот счёт');
      }
      const summed = await tx.posting.aggregate({
        where: { ledgerAccountId: id as string, entry: { userId: user.id } },
        _sum: { amountMinor: true },
      });
      const delta = requestedBalance - (summed._sum.amountMinor ?? 0);
      if (delta !== 0) {
        await writeLedgerEntry(tx, {
          kind: 'adjustment',
          date: new Date(),
          description: 'Корректировка остатка',
          userId: user.id,
          postings: [
            { ledgerAccountId: id as string, amountMinor: delta },
            { ledgerAccountId: EQUITY_ACCOUNT_ID, amountMinor: -delta },
          ],
        });
      }
    }

    await tx.account.update({
      where: { id: id as string },
      data: filteredData,
    });
    await refreshAccountBalances(tx, [id as string], user.id);
    return tx.account.findUnique({ where: { id: id as string } });
  });
  return NextResponse.json({
    account: serializeAccount(account as unknown as Record<string, unknown>),
  });
}

async function handleDeleteAccount(user: SessionUser, data: { id: string }) {
  // The journal keeps the account's history: its ledger account is retired, not deleted
  await db.ledgerAccount.updateMany({ where: { id: data.id, userId: user.id }, data: { archived: true } });

  // Cascade delete will remove related transactions; only the owner's row matches
  const deleted = await db.account.deleteMany({ where: { id: data.id, userId: user.id } });
  if (deleted.count === 0) {
    return NextResponse.json({ error: 'Счёт не найден' }, { status: 404 });
  }
  return NextResponse.json({ success: true });
}

// ═══════════════════════════════════════════════════════════════════════
//  TRANSACTION HANDLERS
// ═══════════════════════════════════════════════════════════════════════

/** The account of the signed-in user, or null when it does not exist or belongs to someone else. */
async function findOwnedAccount(userId: string, accountId: unknown) {
  if (typeof accountId !== 'string') {
    return null;
  }
  return db.account.findFirst({ where: { id: accountId, userId }, select: { id: true } });
}

/** The category of the signed-in user, or null when it does not exist or belongs to someone else. */
async function findOwnedCategory(userId: string, categoryId: unknown) {
  if (typeof categoryId !== 'string') {
    return null;
  }
  return db.category.findFirst({ where: { id: categoryId, userId }, select: { id: true } });
}

async function handleGetTransactions(user: SessionUser) {
  const transactions = await db.transaction.findMany({
    where: { userId: user.id },
    include: { category: true, account: true, toAccount: true },
    orderBy: { date: 'desc' },
  });
  return NextResponse.json({ transactions: transactions.map(serializeTransaction) });
}

async function handleAddTransaction(user: SessionUser, data: {
  type: string; amount: number; description: string; categoryId: string;
  accountId: string; toAccountId?: string; date: string;
}) {
  // Referenced rows must belong to the signed-in user: a guessed foreign id is rejected
  if (!await findOwnedAccount(user.id, data.accountId)) {
    return NextResponse.json({ error: 'Указанный счёт не найден' }, { status: 400 });
  }
  if (data.toAccountId && !await findOwnedAccount(user.id, data.toAccountId)) {
    return NextResponse.json({ error: 'Указанный счёт получателя не найден' }, { status: 400 });
  }
  if (!await findOwnedCategory(user.id, data.categoryId)) {
    return NextResponse.json({ error: 'Указанная категория не найдена' }, { status: 400 });
  }

  const txn = await db.$transaction(async (tx) => {
    const created = await tx.transaction.create({
      data: {
        id: generateId('txn'),
        type: data.type,
        amount: data.amount,
        description: data.description ?? '',
        categoryId: data.categoryId,
        accountId: data.accountId,
        toAccountId: data.toAccountId ?? null,
        date: new Date(data.date),
        userId: user.id,
      },
      include: { category: true, account: true, toAccount: true },
    });

    // The journal is written first; the balance is then derived from it, in the same transaction
    await recordOperation(tx, created);
    await refreshAccountBalances(tx, [created.accountId, ...(created.toAccountId ? [created.toAccountId] : [])], user.id);
    return created;
  });

  return NextResponse.json({ transaction: serializeTransaction(txn) });
}

async function handleUpdateTransaction(user: SessionUser, data: { id: string; [key: string]: unknown }) {
  const { id, ...updateData } = data;

  // Build the update payload (only allow specific fields)
  const allowedFields = ['type', 'amount', 'description', 'categoryId', 'accountId', 'toAccountId', 'date'] as const;
  const filteredData: Record<string, unknown> = {};
  for (const field of allowedFields) {
    if (field in updateData) {
      if (field === 'date') {
        filteredData[field] = new Date(updateData[field] as string);
      } else if (field === 'toAccountId' && updateData[field] === null) {
        filteredData[field] = null;
      } else {
        filteredData[field] = updateData[field];
      }
    }
  }

  const updatedTxn = await db.$transaction(async (tx) => {
    const oldTxn = await tx.transaction.findFirst({ where: { id: id as string, userId: user.id } });
    if (!oldTxn) {
      return null;
    }

    const nextAccountId = (filteredData.accountId as string) ?? oldTxn.accountId;
    const nextToAccountId = 'toAccountId' in filteredData ? ((filteredData.toAccountId as string | null) ?? null) : oldTxn.toAccountId;
    const nextCategoryId = (filteredData.categoryId as string) ?? oldTxn.categoryId;
    if (!await findOwnedAccount(user.id, nextAccountId)) {
      throw new HttpError(400, 'Указанный счёт не найден');
    }
    if (nextToAccountId && !await findOwnedAccount(user.id, nextToAccountId)) {
      throw new HttpError(400, 'Указанный счёт получателя не найден');
    }
    if (!await findOwnedCategory(user.id, nextCategoryId)) {
      throw new HttpError(400, 'Указанная категория не найдена');
    }

    const next = {
      userId: user.id,
      type: (filteredData.type as string) ?? oldTxn.type,
      amount: (filteredData.amount as number) ?? oldTxn.amount,
      accountId: nextAccountId,
      toAccountId: nextToAccountId,
      categoryId: nextCategoryId,
      date: (filteredData.date as Date) ?? oldTxn.date,
    };

    // Journal entries are never edited: a change that moves money reverses the old
    // entry and records a new one
    const moneyMoves = touchesMoney(oldTxn, next);
    if (moneyMoves) {
      await reverseOperation(tx, oldTxn);
    }

    const updated = await tx.transaction.update({
      where: { id: id as string },
      data: filteredData,
      include: { category: true, account: true, toAccount: true },
    });

    if (moneyMoves) {
      await recordOperation(tx, { ...next, id: updated.id, description: updated.description });
      await refreshAccountBalances(tx, [
        oldTxn.accountId,
        updated.accountId,
        ...(oldTxn.toAccountId ? [oldTxn.toAccountId] : []),
        ...(updated.toAccountId ? [updated.toAccountId] : []),
      ], user.id);
    }
    return updated;
  });

  if (!updatedTxn) {
    return NextResponse.json({ error: 'Транзакция не найдена' }, { status: 404 });
  }
  return NextResponse.json({ transaction: serializeTransaction(updatedTxn) });
}

async function handleDeleteTransaction(user: SessionUser, data: { id: string }) {
  const txn = await db.$transaction(async (tx) => {
    const existing = await tx.transaction.findFirst({ where: { id: data.id, userId: user.id } });
    if (!existing) {
      return null;
    }

    // Deleting an operation writes its reversal; the original entry stays in the journal
    await reverseOperation(tx, existing);
    await tx.transaction.delete({ where: { id: data.id } });
    await refreshAccountBalances(tx, [existing.accountId, ...(existing.toAccountId ? [existing.toAccountId] : [])], user.id);
    return existing;
  });

  if (!txn) {
    return NextResponse.json({ error: 'Транзакция не найдена' }, { status: 404 });
  }
  return NextResponse.json({ success: true });
}

// ═══════════════════════════════════════════════════════════════════════
//  CATEGORY HANDLERS
// ═══════════════════════════════════════════════════════════════════════

async function handleGetCategories(user: SessionUser) {
  const categories = await db.category.findMany({ where: { userId: user.id }, orderBy: { name: 'asc' } });
  return NextResponse.json({
    categories: categories.map((c) => ({
      id: c.id, name: c.name, type: c.type, icon: c.icon, color: c.color,
    })),
  });
}

async function handleAddCategory(user: SessionUser, data: { name: string; type: string; icon: string; color: string }) {
  const category = await db.$transaction(async (tx) => {
    // The id carries the owner, so ids of different users can never collide
    const created = await tx.category.create({
      data: { id: generateId(`cat-${user.id}`), name: data.name, type: data.type, icon: data.icon, color: data.color, userId: user.id },
    });
    // Every category has its own ledger account in the plan of accounts
    await ensureCategoryLedgerAccount(tx, created, user.id);
    return created;
  });
  return NextResponse.json({
    category: { id: category.id, name: category.name, type: category.type, icon: category.icon, color: category.color },
  });
}

async function handleDeleteCategory(user: SessionUser, data: { id: string }) {
  // Prevent deletion of the user's default categories
  const isDefault = DEFAULT_CATEGORIES.some((c) => userCategoryId(user.id, c.id) === data.id);
  if (isDefault) {
    return NextResponse.json({ error: 'Нельзя удалить стандартную категорию' }, { status: 400 });
  }
  // The ledger account goes only if the journal never used it
  await db.ledgerAccount.deleteMany({ where: { id: data.id, userId: user.id, postings: { none: {} } } });
  const deleted = await db.category.deleteMany({ where: { id: data.id, userId: user.id } });
  if (deleted.count === 0) {
    return NextResponse.json({ error: 'Категория не найдена' }, { status: 404 });
  }
  return NextResponse.json({ success: true });
}

async function handleUpdateCategory(user: SessionUser, data: { id: string; name?: string; color?: string; icon?: string }) {
  const { id, ...updateData } = data;
  const allowedFields = ['name', 'color', 'icon'] as const;
  const filteredData: Record<string, unknown> = {};
  for (const field of allowedFields) {
    if (field in updateData) {
      filteredData[field] = updateData[field];
    }
  }
  const updated = await db.category.updateMany({
    where: { id: id as string, userId: user.id },
    data: filteredData,
  });
  if (updated.count === 0) {
    return NextResponse.json({ error: 'Категория не найдена' }, { status: 404 });
  }
  const category = await db.category.findUnique({ where: { id: id as string } });
  return NextResponse.json({
    category: category
      ? { id: category.id, name: category.name, type: category.type, icon: category.icon, color: category.color }
      : { id, ...filteredData },
  });
}

async function handleDeleteCategoryWithAction(user: SessionUser, data: { id: string; deleteMode: 'delete' | 'move'; targetCategoryId?: string }) {
  if (data.deleteMode === 'move' && !data.targetCategoryId) {
    return NextResponse.json({ error: 'Не указана целевая категория для переноса' }, { status: 400 });
  }

  // Operated on through the journal like any other change: every affected operation is
  // reversed, and a moved one is recorded again under the new category
  await db.$transaction(async (tx) => {
    // Only the signed-in user's category matches; a guessed foreign id does nothing
    const category = await tx.category.findFirst({ where: { id: data.id, userId: user.id }, select: { id: true } });
    if (!category) {
      throw new HttpError(404, 'Категория не найдена');
    }
    if (data.deleteMode === 'move' && !await findOwnedCategory(user.id, data.targetCategoryId)) {
      throw new HttpError(400, 'Целевая категория не найдена');
    }

    const operations = await tx.transaction.findMany({ where: { categoryId: data.id, userId: user.id } });

    const touched = new Set<string>();
    for (const operation of operations) {
      await reverseOperation(tx, operation);
      touched.add(operation.accountId);
      if (operation.toAccountId) {
        touched.add(operation.toAccountId);
      }
    }

    if (data.deleteMode === 'move') {
      await tx.transaction.updateMany({
        where: { categoryId: data.id, userId: user.id },
        data: { categoryId: data.targetCategoryId },
      });
      await tx.budget.updateMany({
        where: { categoryId: data.id, userId: user.id },
        data: { categoryId: data.targetCategoryId },
      });
      await tx.recurringTransaction.updateMany({
        where: { categoryId: data.id, userId: user.id },
        data: { categoryId: data.targetCategoryId },
      });
      for (const operation of operations) {
        await recordOperation(tx, { ...operation, categoryId: data.targetCategoryId as string });
      }
    } else {
      await tx.transaction.deleteMany({ where: { categoryId: data.id, userId: user.id } });
      // Delete budgets in this category
      await tx.budget.deleteMany({ where: { categoryId: data.id, userId: user.id } });
      // Delete recurring transactions in this category
      await tx.recurringTransaction.deleteMany({ where: { categoryId: data.id, userId: user.id } });
    }

    // The journal keeps the spending history: the category's ledger account is retired
    await tx.ledgerAccount.updateMany({ where: { id: data.id, userId: user.id }, data: { archived: true } });
    await tx.category.delete({ where: { id: data.id } });

    await refreshAccountBalances(tx, [...touched], user.id);
  });

  // Return updated data counts
  const [txnCount, budgetCount] = await Promise.all([
    db.transaction.count({ where: { userId: user.id } }),
    db.budget.count({ where: { userId: user.id } }),
  ]);

  return NextResponse.json({ success: true, transactionCount: txnCount, budgetCount });
}

// ═══════════════════════════════════════════════════════════════════════
//  BUDGET HANDLERS
// ═══════════════════════════════════════════════════════════════════════

async function handleGetBudgets(user: SessionUser) {
  const budgets = await db.budget.findMany({ where: { userId: user.id }, include: { category: true } });
  return NextResponse.json({ budgets: budgets.map(serializeBudget) });
}

async function handleAddBudget(user: SessionUser, data: { categoryId: string; amount: number; month: string }) {
  if (!await findOwnedCategory(user.id, data.categoryId)) {
    return NextResponse.json({ error: 'Указанная категория не найдена' }, { status: 400 });
  }
  const id = generateId('bgt');
  const budget = await db.budget.create({
    data: { id, categoryId: data.categoryId, amount: data.amount, month: data.month, userId: user.id },
    include: { category: true },
  });
  return NextResponse.json({ budget: serializeBudget(budget) });
}

async function handleUpdateBudget(user: SessionUser, data: { id: string; [key: string]: unknown }) {
  const { id, ...updateData } = data;

  const owned = await db.budget.findFirst({ where: { id: id as string, userId: user.id }, select: { id: true } });
  if (!owned) {
    return NextResponse.json({ error: 'Бюджет не найден' }, { status: 404 });
  }

  const allowedFields = ['categoryId', 'amount', 'month'] as const;
  const filteredData: Record<string, unknown> = {};
  for (const field of allowedFields) {
    if (field in updateData) {
      filteredData[field] = updateData[field];
    }
  }
  if ('categoryId' in filteredData && !await findOwnedCategory(user.id, filteredData.categoryId)) {
    return NextResponse.json({ error: 'Указанная категория не найдена' }, { status: 400 });
  }

  const budget = await db.budget.update({
    where: { id: id as string },
    data: filteredData,
    include: { category: true },
  });
  return NextResponse.json({ budget: serializeBudget(budget) });
}

async function handleDeleteBudget(user: SessionUser, data: { id: string }) {
  const deleted = await db.budget.deleteMany({ where: { id: data.id, userId: user.id } });
  if (deleted.count === 0) {
    return NextResponse.json({ error: 'Бюджет не найден' }, { status: 404 });
  }
  return NextResponse.json({ success: true });
}

// ═══════════════════════════════════════════════════════════════════════
//  GOAL HANDLERS
// ═══════════════════════════════════════════════════════════════════════

async function handleGetGoals(user: SessionUser) {
  const goals = await db.goal.findMany({ where: { userId: user.id }, orderBy: { createdAt: 'asc' } });
  return NextResponse.json({ goals: goals.map(serializeGoal) });
}

async function handleAddGoal(user: SessionUser, data: { name: string; targetAmount: number; currentAmount: number; deadline?: string; color: string }) {
  const id = generateId('goal');
  const goal = await db.goal.create({
    data: {
      id,
      name: data.name,
      targetAmount: data.targetAmount,
      currentAmount: data.currentAmount ?? 0,
      deadline: data.deadline ? new Date(data.deadline) : null,
      color: data.color ?? '#3b82f6',
      userId: user.id,
    },
  });
  return NextResponse.json({ goal: serializeGoal(goal) });
}

async function handleUpdateGoal(user: SessionUser, data: { id: string; [key: string]: unknown }) {
  const { id, ...updateData } = data;

  const owned = await db.goal.findFirst({ where: { id: id as string, userId: user.id }, select: { id: true } });
  if (!owned) {
    return NextResponse.json({ error: 'Цель не найдена' }, { status: 404 });
  }

  const allowedFields = ['name', 'targetAmount', 'currentAmount', 'deadline', 'color'] as const;
  const filteredData: Record<string, unknown> = {};
  for (const field of allowedFields) {
    if (field in updateData) {
      if (field === 'deadline') {
        filteredData[field] = updateData[field] ? new Date(updateData[field] as string) : null;
      } else {
        filteredData[field] = updateData[field];
      }
    }
  }

  const goal = await db.goal.update({
    where: { id: id as string },
    data: filteredData,
  });
  return NextResponse.json({ goal: serializeGoal(goal) });
}

async function handleDeleteGoal(user: SessionUser, data: { id: string }) {
  const deleted = await db.goal.deleteMany({ where: { id: data.id, userId: user.id } });
  if (deleted.count === 0) {
    return NextResponse.json({ error: 'Цель не найдена' }, { status: 404 });
  }
  return NextResponse.json({ success: true });
}

async function handleAddToGoal(user: SessionUser, data: { id: string; amount: number }) {
  const goal = await db.goal.findFirst({ where: { id: data.id, userId: user.id } });
  if (!goal) {
    return NextResponse.json({ error: 'Цель не найдена' }, { status: 404 });
  }
  const newAmount = Math.min(goal.targetAmount, goal.currentAmount + data.amount);
  const updatedGoal = await db.goal.update({
    where: { id: data.id },
    data: { currentAmount: newAmount },
  });
  return NextResponse.json({ goal: serializeGoal(updatedGoal) });
}

// ═══════════════════════════════════════════════════════════════════════
//  RECURRING TRANSACTION HANDLERS
// ═══════════════════════════════════════════════════════════════════════

async function handleGetRecurring(user: SessionUser) {
  const recurring = await db.recurringTransaction.findMany({
    where: { userId: user.id },
    include: { category: true, account: true },
    orderBy: { createdAt: 'asc' },
  });
  return NextResponse.json({ recurring: recurring.map(serializeRecurring) });
}

async function handleAddRecurring(user: SessionUser, data: {
  type: string; amount: number; description: string; categoryId: string;
  accountId: string; frequency: string; dayOfWeek?: number; dayOfMonth?: number;
  startDate: string; endDate?: string; isActive: boolean;
}) {
  if (!await findOwnedCategory(user.id, data.categoryId)) {
    return NextResponse.json({ error: 'Указанная категория не найдена' }, { status: 400 });
  }
  if (!await findOwnedAccount(user.id, data.accountId)) {
    return NextResponse.json({ error: 'Указанный счёт не найден' }, { status: 400 });
  }
  const id = generateId('rt');
  const rt = await db.recurringTransaction.create({
    data: {
      id,
      type: data.type,
      amount: data.amount,
      description: data.description ?? '',
      categoryId: data.categoryId,
      accountId: data.accountId,
      frequency: data.frequency,
      dayOfWeek: data.dayOfWeek ?? null,
      dayOfMonth: data.dayOfMonth ?? null,
      startDate: new Date(data.startDate),
      endDate: data.endDate ? new Date(data.endDate) : null,
      isActive: data.isActive ?? true,
      userId: user.id,
    },
    include: { category: true, account: true },
  });
  return NextResponse.json({ recurring: serializeRecurring(rt) });
}

async function handleUpdateRecurring(user: SessionUser, data: { id: string; [key: string]: unknown }) {
  const { id, ...updateData } = data;

  const owned = await db.recurringTransaction.findFirst({ where: { id: id as string, userId: user.id }, select: { id: true } });
  if (!owned) {
    return NextResponse.json({ error: 'Повторяющаяся транзакция не найдена' }, { status: 404 });
  }

  const allowedFields = ['type', 'amount', 'description', 'categoryId', 'accountId', 'frequency', 'dayOfWeek', 'dayOfMonth', 'startDate', 'endDate', 'isActive'] as const;
  const filteredData: Record<string, unknown> = {};
  for (const field of allowedFields) {
    if (field in updateData) {
      if (field === 'startDate' || field === 'endDate') {
        filteredData[field] = updateData[field] ? new Date(updateData[field] as string) : null;
      } else {
        filteredData[field] = updateData[field];
      }
    }
  }
  if ('categoryId' in filteredData && !await findOwnedCategory(user.id, filteredData.categoryId)) {
    return NextResponse.json({ error: 'Указанная категория не найдена' }, { status: 400 });
  }
  if ('accountId' in filteredData && !await findOwnedAccount(user.id, filteredData.accountId)) {
    return NextResponse.json({ error: 'Указанный счёт не найден' }, { status: 400 });
  }

  const rt = await db.recurringTransaction.update({
    where: { id: id as string },
    data: filteredData,
    include: { category: true, account: true },
  });
  return NextResponse.json({ recurring: serializeRecurring(rt) });
}

async function handleDeleteRecurring(user: SessionUser, data: { id: string }) {
  const deleted = await db.recurringTransaction.deleteMany({ where: { id: data.id, userId: user.id } });
  if (deleted.count === 0) {
    return NextResponse.json({ error: 'Повторяющаяся транзакция не найдена' }, { status: 404 });
  }
  return NextResponse.json({ success: true });
}

async function handleToggleRecurring(user: SessionUser, data: { id: string }) {
  const rt = await db.recurringTransaction.findFirst({ where: { id: data.id, userId: user.id } });
  if (!rt) {
    return NextResponse.json({ error: 'Повторяющаяся транзакция не найдена' }, { status: 404 });
  }
  const updatedRt = await db.recurringTransaction.update({
    where: { id: data.id },
    data: { isActive: !rt.isActive },
    include: { category: true, account: true },
  });
  return NextResponse.json({ recurring: serializeRecurring(updatedRt) });
}

async function handleGenerateRecurring(user: SessionUser) {
  const today = new Date();

  // Only the signed-in user's templates are generated
  const activeRecurring = await db.recurringTransaction.findMany({
    where: { isActive: true, userId: user.id },
  });

  const due = activeRecurring.filter((rt) => {
    // Check if end date has passed
    if (rt.endDate && new Date(rt.endDate) < today) {
      return false;
    }

    // Check if start date is in the future
    if (new Date(rt.startDate) > today) {
      return false;
    }

    const lastGen = rt.lastGenerated ? new Date(rt.lastGenerated) : new Date(rt.startDate);
    switch (rt.frequency) {
      case 'daily':
        return differenceInDays(today, lastGen) >= 1;
      case 'weekly':
        return differenceInWeeks(today, lastGen) >= 1;
      case 'monthly':
        return differenceInMonths(today, lastGen) >= 1;
      case 'yearly':
        return differenceInYears(today, lastGen) >= 1;
      default:
        return false;
    }
  });

  // Every generated operation and the balances it causes are written in one transaction
  await db.$transaction(async (tx) => {
    const touched: string[] = [];
    for (const rt of due) {
      const txn = await tx.transaction.create({
        data: {
          id: generateId('txn'),
          type: rt.type,
          amount: rt.amount,
          description: rt.description,
          categoryId: rt.categoryId,
          accountId: rt.accountId,
          date: today,
          userId: user.id,
        },
      });
      // A recurring template has no target account, so a transfer has nowhere to go
      // and moves no money (as before the ledger)
      if (rt.type !== 'transfer') {
        await recordOperation(tx, txn);
      }
      await tx.recurringTransaction.update({
        where: { id: rt.id },
        data: { lastGenerated: today },
      });
      touched.push(txn.accountId);
    }
    await refreshAccountBalances(tx, touched, user.id);
  });

  return NextResponse.json({ createdCount: due.length });
}

// ═══════════════════════════════════════════════════════════════════════
//  DATA MANAGEMENT HANDLERS
// ═══════════════════════════════════════════════════════════════════════

/** The full data payload of one user (the shape of GET /api/data without `auth`). */
async function userDataPayload(userId: string) {
  const [accounts, transactions, categories, budgets, goals, recurring] = await Promise.all([
    db.account.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } }),
    db.transaction.findMany({ where: { userId }, include: { category: true, account: true, toAccount: true }, orderBy: { date: 'desc' } }),
    db.category.findMany({ where: { userId }, orderBy: { name: 'asc' } }),
    db.budget.findMany({ where: { userId }, include: { category: true } }),
    db.goal.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } }),
    db.recurringTransaction.findMany({ where: { userId }, include: { category: true, account: true }, orderBy: { createdAt: 'asc' } }),
  ]);

  return {
    accounts: accounts.map((a) => serializeAccount(a as unknown as Record<string, unknown>)),
    transactions: transactions.map(serializeTransaction),
    categories: categories.map((c) => ({
      id: c.id, name: c.name, type: c.type, icon: c.icon, color: c.color,
    })),
    budgets: budgets.map(serializeBudget),
    goals: goals.map(serializeGoal),
    recurring: recurring.map(serializeRecurring),
  };
}

async function handleGetAllData(user: SessionUser) {
  return NextResponse.json(await userDataPayload(user.id));
}

async function handleImportData(user: SessionUser, data: {
  accounts?: Array<Record<string, unknown>>; transactions?: Array<Record<string, unknown>>;
  categories?: Array<Record<string, unknown>>; budgets?: Array<Record<string, unknown>>;
  goals?: Array<Record<string, unknown>>; recurringTransactions?: Array<Record<string, unknown>>;
}) {
  let skipped = 0;

  // Import categories: own rows are updated, new ids are created for this user,
  // ids that belong to another user are skipped
  if (data.categories && Array.isArray(data.categories)) {
    for (const cat of data.categories) {
      const existing = await db.category.findFirst({ where: { id: cat.id as string, userId: user.id } });
      if (existing) {
        await db.category.update({
          where: { id: cat.id as string },
          data: {
            name: cat.name as string,
            type: cat.type as string,
            icon: cat.icon as string,
            color: cat.color as string,
          },
        });
      } else if (!await db.category.findUnique({ where: { id: cat.id as string } })) {
        await db.category.create({
          data: {
            id: cat.id as string,
            name: cat.name as string,
            type: cat.type as string,
            icon: cat.icon as string,
            color: cat.color as string,
            userId: user.id,
          },
        });
      } else {
        skipped += 1;
      }
    }
  }

  // Import accounts using the same own-or-create rule
  if (data.accounts && Array.isArray(data.accounts)) {
    for (const acc of data.accounts) {
      const existing = await db.account.findFirst({ where: { id: acc.id as string, userId: user.id } });
      if (existing) {
        await db.account.update({
          where: { id: acc.id as string },
          data: {
            name: acc.name as string,
            type: acc.type as string,
            balance: acc.balance as number,
            currency: acc.currency as string,
            color: acc.color as string,
          },
        });
      } else if (!await db.account.findUnique({ where: { id: acc.id as string } })) {
        await db.account.create({
          data: {
            id: acc.id as string,
            name: acc.name as string,
            type: acc.type as string,
            balance: acc.balance as number,
            currency: acc.currency as string,
            color: acc.color as string,
            createdAt: acc.createdAt ? new Date(acc.createdAt as string) : new Date(),
            userId: user.id,
          },
        });
      } else {
        skipped += 1;
      }
    }
  }

  // Import transactions: only those that reference this user's rows
  if (data.transactions && Array.isArray(data.transactions)) {
    for (const txn of data.transactions) {
      const refsOwned =
        !!(await findOwnedAccount(user.id, txn.accountId)) &&
        (!txn.toAccountId || !!(await findOwnedAccount(user.id, txn.toAccountId))) &&
        !!(await findOwnedCategory(user.id, txn.categoryId));
      const existing = refsOwned
        ? await db.transaction.findFirst({ where: { id: txn.id as string, userId: user.id } })
        : null;
      if (existing) {
        await db.transaction.update({
          where: { id: txn.id as string },
          data: {
            type: txn.type as string,
            amount: txn.amount as number,
            description: txn.description as string,
            categoryId: txn.categoryId as string,
            accountId: txn.accountId as string,
            toAccountId: (txn.toAccountId as string) ?? null,
            date: new Date(txn.date as string),
          },
        });
      } else if (refsOwned && !await db.transaction.findUnique({ where: { id: txn.id as string } })) {
        await db.transaction.create({
          data: {
            id: txn.id as string,
            type: txn.type as string,
            amount: txn.amount as number,
            description: txn.description as string,
            categoryId: txn.categoryId as string,
            accountId: txn.accountId as string,
            toAccountId: (txn.toAccountId as string) ?? null,
            date: new Date(txn.date as string),
            createdAt: txn.createdAt ? new Date(txn.createdAt as string) : new Date(),
            userId: user.id,
          },
        });
      } else {
        skipped += 1;
      }
    }
  }

  // Import budgets
  if (data.budgets && Array.isArray(data.budgets)) {
    for (const bgt of data.budgets) {
      const refsOwned = !!(await findOwnedCategory(user.id, bgt.categoryId));
      const existing = refsOwned
        ? await db.budget.findFirst({ where: { id: bgt.id as string, userId: user.id } })
        : null;
      if (existing) {
        await db.budget.update({
          where: { id: bgt.id as string },
          data: {
            categoryId: bgt.categoryId as string,
            amount: bgt.amount as number,
            month: bgt.month as string,
          },
        });
      } else if (refsOwned && !await db.budget.findUnique({ where: { id: bgt.id as string } })) {
        await db.budget.create({
          data: {
            id: bgt.id as string,
            categoryId: bgt.categoryId as string,
            amount: bgt.amount as number,
            month: bgt.month as string,
            userId: user.id,
          },
        });
      } else {
        skipped += 1;
      }
    }
  }

  // Import goals
  if (data.goals && Array.isArray(data.goals)) {
    for (const goal of data.goals) {
      const existing = await db.goal.findFirst({ where: { id: goal.id as string, userId: user.id } });
      if (existing) {
        await db.goal.update({
          where: { id: goal.id as string },
          data: {
            name: goal.name as string,
            targetAmount: goal.targetAmount as number,
            currentAmount: goal.currentAmount as number,
            deadline: goal.deadline ? new Date(goal.deadline as string) : null,
            color: goal.color as string,
          },
        });
      } else if (!await db.goal.findUnique({ where: { id: goal.id as string } })) {
        await db.goal.create({
          data: {
            id: goal.id as string,
            name: goal.name as string,
            targetAmount: goal.targetAmount as number,
            currentAmount: goal.currentAmount as number,
            deadline: goal.deadline ? new Date(goal.deadline as string) : null,
            color: goal.color as string,
            userId: user.id,
          },
        });
      } else {
        skipped += 1;
      }
    }
  }

  // Import recurring transactions
  if (data.recurringTransactions && Array.isArray(data.recurringTransactions)) {
    for (const rt of data.recurringTransactions) {
      const refsOwned =
        !!(await findOwnedAccount(user.id, rt.accountId)) &&
        !!(await findOwnedCategory(user.id, rt.categoryId));
      const existing = refsOwned
        ? await db.recurringTransaction.findFirst({ where: { id: rt.id as string, userId: user.id } })
        : null;
      if (existing) {
        await db.recurringTransaction.update({
          where: { id: rt.id as string },
          data: {
            type: rt.type as string,
            amount: rt.amount as number,
            description: rt.description as string,
            categoryId: rt.categoryId as string,
            accountId: rt.accountId as string,
            frequency: rt.frequency as string,
            dayOfWeek: (rt.dayOfWeek as number) ?? null,
            dayOfMonth: (rt.dayOfMonth as number) ?? null,
            startDate: new Date(rt.startDate as string),
            endDate: rt.endDate ? new Date(rt.endDate as string) : null,
            lastGenerated: rt.lastGenerated ? new Date(rt.lastGenerated as string) : null,
            isActive: (rt.isActive as boolean) ?? true,
          },
        });
      } else if (refsOwned && !await db.recurringTransaction.findUnique({ where: { id: rt.id as string } })) {
        await db.recurringTransaction.create({
          data: {
            id: rt.id as string,
            type: rt.type as string,
            amount: rt.amount as number,
            description: rt.description as string,
            categoryId: rt.categoryId as string,
            accountId: rt.accountId as string,
            frequency: rt.frequency as string,
            dayOfWeek: (rt.dayOfWeek as number) ?? null,
            dayOfMonth: (rt.dayOfMonth as number) ?? null,
            startDate: new Date(rt.startDate as string),
            endDate: rt.endDate ? new Date(rt.endDate as string) : null,
            lastGenerated: rt.lastGenerated ? new Date(rt.lastGenerated as string) : null,
            isActive: (rt.isActive as boolean) ?? true,
            userId: user.id,
          },
        });
      } else {
        skipped += 1;
      }
    }
  }

  if (skipped > 0) {
    console.warn(`importData: ${skipped} row(s) skipped (foreign or dangling references)`);
  }

  // The user's data set was replaced: rebuild their journal from the new rows
  await rebuildLedgerNow(user.id);
  return NextResponse.json({ success: true, skipped });
}

async function handleResetData(user: SessionUser) {
  await resetAndSeedDemoData(user.id);
  // The user's data set was replaced: rebuild their journal from the new rows
  await rebuildLedgerNow(user.id);
  return NextResponse.json({ success: true, ...(await userDataPayload(user.id)) });
}

async function handleClearAllData(user: SessionUser) {
  await clearAllUserData(user.id);
  // The user's data set was replaced: rebuild their journal from the new rows
  await rebuildLedgerNow(user.id);
  return NextResponse.json({ success: true, ...(await userDataPayload(user.id)) });
}

async function handleInitializeDemo(user: SessionUser) {
  await seedDemoData(user.id);
  // The user's data set was replaced: rebuild their journal from the new rows
  await rebuildLedgerNow(user.id);
  return NextResponse.json({ success: true, ...(await userDataPayload(user.id)) });
}

// ─── Health check handler ──────────────────────────────────────────
async function handleHealthCheck() {
  try {
    await db.user.count();
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: false, error: 'Ошибка подключения к базе данных' }, { status: 500 });
  }
}

// ═══════════════════════════════════════════════════════════════════════
//  SETTINGS & BACKUP HANDLERS
// ═══════════════════════════════════════════════════════════════════════

async function handleGetSettings(user: SessionUser) {
  const settings = await db.setting.findMany({ where: { userId: user.id } });
  const settingsObj: Record<string, string> = {};
  for (const s of settings) {
    settingsObj[s.key] = s.value;
  }
  return NextResponse.json({ settings: settingsObj });
}

async function handleSetSetting(user: SessionUser, data: { key: string; value: string }) {
  if (typeof data.key !== 'string' || typeof data.value !== 'string') {
    return NextResponse.json({ error: 'Нужны ключ и значение' }, { status: 400 });
  }
  const existing = await db.setting.findFirst({ where: { userId: user.id, key: data.key } });
  if (existing) {
    await db.setting.update({ where: { id: existing.id }, data: { value: data.value } });
  } else {
    await db.setting.create({ data: { key: data.key, value: data.value, userId: user.id } });
  }
  return NextResponse.json({ success: true });
}

async function handleCheckIntegrity(request: NextRequest) {
  try {
    // Without a session every user is checked (splash screen); with one — only that
    // user's balances are compared and corrected, other users are not touched
    const sessionUser = await getSessionUser(request);
    const userId = sessionUser?.id;

    const report = await ledgerIntegrity(userId);
    if (report.mismatches.length > 0) {
      console.error('Ledger: balances differ from the journal, correcting', report.mismatches);
      await db.$transaction((tx) => refreshAccountBalances(tx, undefined, userId));
    }
    if (report.unbalancedEntries > 0) {
      console.error(`Ledger: ${report.unbalancedEntries} journal entr(y/ies) do not add up to zero`);
    }

    return NextResponse.json({
      ok: true,
      ledger: { correctedBalances: report.mismatches.length, unbalancedEntries: report.unbalancedEntries },
    });
  } catch {
    return NextResponse.json({ ok: false, error: 'Ошибка подключения к базе данных' }, { status: 500 });
  }
}

// ═══════════════════════════════════════════════════════════════════════
//  ADMINISTRATION HANDLERS (admin only, enforced by the dispatcher)
// ═══════════════════════════════════════════════════════════════════════

/** listUsers — all accounts without password hashes. */
async function handleListUsers() {
  const users = await db.user.findMany({
    orderBy: { createdAt: 'asc' },
    select: { id: true, name: true, role: true, createdAt: true },
  });
  return NextResponse.json({
    users: users.map((u) => ({
      id: u.id,
      name: u.name,
      role: u.role,
      createdAt: transactionDateToISO(u.createdAt),
    })),
  });
}

/** setUserRole { userId, role } — never for yourself and never for the last admin. */
async function handleSetUserRole(actor: SessionUser, data: { userId: unknown; role: unknown }) {
  if (!isValidRole(data.role)) {
    return NextResponse.json({ error: 'Роль может быть только admin или user' }, { status: 400 });
  }
  if (typeof data.userId !== 'string') {
    return NextResponse.json({ error: 'Укажите пользователя' }, { status: 400 });
  }
  if (data.userId === actor.id) {
    return NextResponse.json({ error: 'Нельзя изменить собственную роль' }, { status: 400 });
  }
  const target = await db.user.findUnique({ where: { id: data.userId } });
  if (!target) {
    return NextResponse.json({ error: 'Пользователь не найден' }, { status: 404 });
  }
  if (isLastAdmin(target.role, await db.user.count({ where: { role: 'admin' } }))) {
    return NextResponse.json({ error: 'Нельзя лишить роли последнего администратора' }, { status: 400 });
  }
  await db.user.update({ where: { id: target.id }, data: { role: data.role } });
  return NextResponse.json({ success: true });
}

/** setUserPassword { userId, newPassword } — an administrator resets another user's password. */
async function handleSetUserPassword(actor: SessionUser, data: { userId: unknown; newPassword: unknown }) {
  const passwordError = validatePassword(data.newPassword);
  if (passwordError) {
    return NextResponse.json({ error: passwordError }, { status: 400 });
  }
  if (typeof data.userId !== 'string') {
    return NextResponse.json({ error: 'Укажите пользователя' }, { status: 400 });
  }
  const target = await db.user.findUnique({ where: { id: data.userId } });
  if (!target) {
    return NextResponse.json({ error: 'Пользователь не найден' }, { status: 404 });
  }
  await db.user.update({
    where: { id: target.id },
    data: { passwordHash: await hashPassword(data.newPassword as string) },
  });
  return NextResponse.json({ success: true });
}

/** deleteUser { userId } — removes the account with all of its data and sessions. */
async function handleDeleteUser(actor: SessionUser, data: { userId: unknown }) {
  if (typeof data.userId !== 'string') {
    return NextResponse.json({ error: 'Укажите пользователя' }, { status: 400 });
  }
  if (data.userId === actor.id) {
    return NextResponse.json({ error: 'Нельзя удалить собственную учётную запись' }, { status: 400 });
  }
  const target = await db.user.findUnique({ where: { id: data.userId } });
  if (!target) {
    return NextResponse.json({ error: 'Пользователь не найден' }, { status: 404 });
  }
  if (isLastAdmin(target.role, await db.user.count({ where: { role: 'admin' } }))) {
    return NextResponse.json({ error: 'Нельзя удалить последнего администратора' }, { status: 400 });
  }

  await db.$transaction(async (tx) => {
    // Postings must go first: their foreign keys point at ledger accounts that the
    // user cascade would remove, and deleting entries already removes them
    await tx.posting.deleteMany({ where: { entry: { userId: target.id } } });
    // Everything else (data, journal, settings, backups, sessions) cascades from User
    await tx.user.delete({ where: { id: target.id } });
  });
  return NextResponse.json({ success: true });
}
