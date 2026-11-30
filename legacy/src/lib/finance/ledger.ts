/**
 * Ledger: the journal of postings that is the source of truth for account balances.
 *
 * Every write to a transaction goes through `recordOperation` / `reverseOperation`
 * inside a single database transaction, and `refreshAccountBalances` then derives
 * `Account.balance` from the journal. The stored balance is therefore a cache of the
 * journal, never updated on its own.
 *
 * Every entry and every non-system ledger account belongs to one user. Bulk operations
 * that replace a user's data set (import, restore, demo data) call `rebuildLedger` for
 * that user only: it recreates their journal from their current rows and keeps every
 * account balance exactly where it was by writing an opening entry per account. Other
 * users' journals are never touched. The three system plan-of-accounts rows
 * (equity-opening, uncategorized-*) are shared and carry userId = NULL.
 */
import { db } from '@/lib/db';
import type { Prisma } from '@prisma/client';
import { generateId } from './db-utils';
import {
  buildPostings,
  LedgerRuleError,
  negatePostings,
  postingsBalance,
  toMajor,
  toMinor,
  type PostingInput,
} from './ledger-postings';

type Tx = Prisma.TransactionClient;

/** Setting key that marks the journal as built for the current data set. */
export const LEDGER_BUILT_FLAG = 'ledger-built';
export const EQUITY_ACCOUNT_ID = 'equity-opening';
export const UNCATEGORIZED_EXPENSE_ID = 'uncategorized-expense';
export const UNCATEGORIZED_INCOME_ID = 'uncategorized-income';

const SYSTEM_ACCOUNTS = [
  { id: EQUITY_ACCOUNT_ID, kind: 'equity' },
  { id: UNCATEGORIZED_EXPENSE_ID, kind: 'expense' },
  { id: UNCATEGORIZED_INCOME_ID, kind: 'income' },
] as const;

/** A long-running transaction: the journal is rebuilt inside one. */
const LONG_TRANSACTION = { maxWait: 10_000, timeout: 60_000 } as const;

export class LedgerError extends Error {}

export interface OperationRecord {
  id?: string | null;
  userId: string;
  type: string;
  amount: number;
  accountId: string;
  toAccountId?: string | null;
  categoryId: string;
  date: Date;
  description?: string | null;
  source?: string | null;
}

interface EntryInput {
  kind: 'transaction' | 'reversal' | 'opening' | 'adjustment';
  date: Date;
  description?: string;
  source?: string;
  transactionId?: string | null;
  relatedEntryId?: string | null;
  userId: string;
  postings: PostingInput[];
}

export async function writeLedgerEntry(tx: Tx, input: EntryInput): Promise<string> {
  if (input.postings.length === 0) {
    throw new LedgerError('Проводка не может быть пустой');
  }
  const balance = postingsBalance(input.postings);
  if (balance !== 0) {
    throw new LedgerError(
      `Сумма проводок записи не равна нулю (расхождение ${balance} коп.)`
    );
  }
  const entry = await tx.entry.create({
    data: {
      id: generateId('ent'),
      kind: input.kind,
      date: input.date,
      description: input.description ?? '',
      source: input.source ?? 'manual',
      transactionId: input.transactionId ?? null,
      relatedEntryId: input.relatedEntryId ?? null,
      userId: input.userId,
      postings: {
        create: input.postings.map((posting) => ({
          ledgerAccountId: posting.ledgerAccountId,
          amountMinor: posting.amountMinor,
        })),
      },
    },
    select: { id: true },
  });
  return entry.id;
}

/** Ledger account of a category, or the fallback for a category that no longer exists. */
async function resolveCategoryAccount(tx: Tx, operation: OperationRecord): Promise<string | null> {
  if (operation.type === 'transfer') {
    return null;
  }
  const category = await tx.category.findUnique({
    where: { id: operation.categoryId },
    select: { id: true, type: true },
  });
  if (category) {
    return category.id;
  }
  return operation.type === 'income' ? UNCATEGORIZED_INCOME_ID : UNCATEGORIZED_EXPENSE_ID;
}

async function postingsFor(tx: Tx, operation: OperationRecord): Promise<PostingInput[]> {
  return buildPostings(
    {
      type: operation.type,
      amountMinor: toMinor(operation.amount),
      accountId: operation.accountId,
      toAccountId: operation.toAccountId,
    },
    await resolveCategoryAccount(tx, operation)
  );
}

/** Record an operation in the journal. The journal entry carries the operation's id. */
export async function recordOperation(tx: Tx, operation: OperationRecord): Promise<string> {
  return writeLedgerEntry(tx, {
    kind: 'transaction',
    date: operation.date,
    description: operation.description ?? '',
    source: operation.source ?? 'manual',
    transactionId: operation.id ?? null,
    userId: operation.userId,
    postings: await postingsFor(tx, operation),
  });
}

/** Write the entry that exactly undoes an operation. The original entry is kept. */
export async function reverseOperation(tx: Tx, operation: OperationRecord, when = new Date()): Promise<string> {
  // An edited operation has several entries over time; the one being reversed is the newest
  const original = operation.id
    ? await tx.entry.findFirst({
        where: { transactionId: operation.id, kind: 'transaction' },
        orderBy: { createdAt: 'desc' },
        select: { id: true },
      })
    : null;
  return writeLedgerEntry(tx, {
    kind: 'reversal',
    date: when,
    description: operation.description ?? '',
    source: operation.source ?? 'manual',
    relatedEntryId: original?.id ?? null,
    userId: operation.userId,
    postings: negatePostings(await postingsFor(tx, operation)),
  });
}

/** Whether a change to an operation moves money (and so needs a reversal and a new entry). */
export function touchesMoney(
  before: { type: string; amount: number; accountId: string; toAccountId?: string | null; categoryId: string },
  after: typeof before
): boolean {
  return (
    before.type !== after.type ||
    before.amount !== after.amount ||
    before.accountId !== after.accountId ||
    (before.toAccountId ?? null) !== (after.toAccountId ?? null) ||
    before.categoryId !== after.categoryId
  );
}

/** Net amount on a ledger account according to the journal, in minor units. */
export async function ledgerSum(tx: Tx, ledgerAccountId: string): Promise<number> {
  const result = await tx.posting.aggregate({
    where: { ledgerAccountId },
    _sum: { amountMinor: true },
  });
  return result._sum.amountMinor ?? 0;
}

/** Make sure the shared system plan-of-accounts rows exist. */
export async function ensureSystemLedgerAccounts(client: Tx | typeof db): Promise<void> {
  for (const system of SYSTEM_ACCOUNTS) {
    await client.ledgerAccount.upsert({
      where: { id: system.id },
      update: {},
      create: { id: system.id, kind: system.kind, ownerType: 'system' },
    });
  }
}

/** Make sure the ledger account for a user account exists. */
export async function ensureAccountLedgerAccount(
  tx: Tx,
  account: { id: string; currency: string },
  userId: string
): Promise<void> {
  await tx.ledgerAccount.upsert({
    where: { id: account.id },
    update: {},
    create: { id: account.id, kind: 'asset', ownerType: 'account', currency: account.currency, userId },
  });
}

/** Make sure the ledger account for a category exists. */
export async function ensureCategoryLedgerAccount(
  tx: Tx,
  category: { id: string; type: string },
  userId: string
): Promise<void> {
  await tx.ledgerAccount.upsert({
    where: { id: category.id },
    update: {},
    create: {
      id: category.id,
      kind: category.type === 'income' ? 'income' : 'expense',
      ownerType: 'category',
      userId,
    },
  });
}

/**
 * Derive `Account.balance` for the given accounts (all of the user's when only a userId
 * is given, every account when neither is given) from the journal. Must run inside the
 * same database transaction as the write that changed the journal.
 */
export async function refreshAccountBalances(tx: Tx, accountIds?: string[], userId?: string): Promise<void> {
  const where: Prisma.AccountWhereInput = {};
  if (accountIds && accountIds.length > 0) {
    where.id = { in: accountIds };
  }
  if (userId) {
    where.userId = userId;
  }
  const accounts = await tx.account.findMany({ where, select: { id: true } });
  for (const account of accounts) {
    const minor = await ledgerSum(tx, account.id);
    await tx.account.update({ where: { id: account.id }, data: { balance: toMajor(minor) } });
  }
}

/**
 * Recreate one user's journal from their current accounts, categories and transactions.
 * Balances are preserved: whatever the listed transactions do not explain becomes an
 * opening entry against the equity account. Other users' entries are never touched;
 * the system plan-of-accounts rows are shared and stay in place.
 */
export async function rebuildLedger(tx: Tx, userId: string): Promise<{ accounts: number; transactions: number; openingEntries: number }> {
  await tx.posting.deleteMany({ where: { entry: { userId } } });
  await tx.entry.deleteMany({ where: { userId } });
  await tx.ledgerAccount.deleteMany({ where: { userId } });

  await ensureSystemLedgerAccounts(tx);

  const [accounts, categories, transactions] = await Promise.all([
    tx.account.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } }),
    tx.category.findMany({ where: { userId } }),
    tx.transaction.findMany({ where: { userId }, orderBy: [{ date: 'asc' }, { createdAt: 'asc' }] }),
  ]);

  for (const account of accounts) {
    await tx.ledgerAccount.create({
      data: { id: account.id, kind: 'asset', ownerType: 'account', currency: account.currency, userId },
    });
  }
  for (const category of categories) {
    await tx.ledgerAccount.create({
      data: {
        id: category.id,
        kind: category.type === 'income' ? 'income' : 'expense',
        ownerType: 'category',
        userId,
      },
    });
  }

  // Transactions written before the ledger existed may point at a category that is gone.
  const categoryIds = new Set(categories.map((category) => category.id));
  const sums = new Map<string, number>();

  for (const txn of transactions) {
    const fallback = txn.type === 'income' ? UNCATEGORIZED_INCOME_ID : UNCATEGORIZED_EXPENSE_ID;
    const postings = buildPostings(
      { type: txn.type, amountMinor: toMinor(txn.amount), accountId: txn.accountId, toAccountId: txn.toAccountId },
      txn.type === 'transfer' ? null : categoryIds.has(txn.categoryId) ? txn.categoryId : fallback
    );
    await writeLedgerEntry(tx, {
      kind: 'transaction',
      date: txn.date,
      description: txn.description,
      source: 'legacy',
      transactionId: txn.id,
      userId,
      postings,
    });
    for (const posting of postings) {
      sums.set(posting.ledgerAccountId, (sums.get(posting.ledgerAccountId) ?? 0) + posting.amountMinor);
    }
  }

  let openingEntries = 0;
  for (const account of accounts) {
    const opening = toMinor(account.balance) - (sums.get(account.id) ?? 0);
    if (opening === 0) {
      continue;
    }
    await writeLedgerEntry(tx, {
      kind: 'opening',
      date: account.createdAt,
      description: 'Начальный остаток',
      userId,
      postings: [
        { ledgerAccountId: account.id, amountMinor: opening },
        { ledgerAccountId: EQUITY_ACCOUNT_ID, amountMinor: -opening },
      ],
    });
    openingEntries += 1;
  }

  await refreshAccountBalances(tx, undefined, userId);
  // The shared system flag: kept for compatibility, no longer used to decide a rebuild
  await markLedgerBuilt(tx);

  return { accounts: accounts.length, transactions: transactions.length, openingEntries };
}

/** Update the shared system flag that marks the journal as built. */
async function markLedgerBuilt(client: Tx | typeof db): Promise<void> {
  const existing = await client.setting.findFirst({ where: { userId: null, key: LEDGER_BUILT_FLAG } });
  const value = new Date().toISOString();
  if (existing) {
    await client.setting.update({ where: { id: existing.id }, data: { value } });
  } else {
    await client.setting.create({ data: { key: LEDGER_BUILT_FLAG, value, userId: null } });
  }
}

/**
 * Build the journal for a user on first use: their accounts and categories must each
 * have a ledger account. Returns true when a rebuild happened.
 */
export async function ensureLedger(userId: string): Promise<boolean> {
  await ensureSystemLedgerAccounts(db);
  const [accountCount, categoryCount, ledgerCount] = await Promise.all([
    db.account.count({ where: { userId } }),
    db.category.count({ where: { userId } }),
    db.ledgerAccount.count({ where: { userId, ownerType: { not: 'system' } } }),
  ]);
  if (accountCount + categoryCount === 0 || ledgerCount >= accountCount + categoryCount) {
    return false;
  }
  await db.$transaction((tx) => rebuildLedger(tx, userId), LONG_TRANSACTION);
  return true;
}

/** Recreate one user's journal after an operation replaced their data set as a whole. */
export async function rebuildLedgerNow(userId: string): Promise<void> {
  await db.$transaction((tx) => rebuildLedger(tx, userId), LONG_TRANSACTION);
}

export interface LedgerIntegrity {
  /** Journal entries whose postings do not add up to zero. */
  unbalancedEntries: number;
  /** Accounts whose stored balance differs from the journal, in minor units. */
  mismatches: Array<{ accountId: string; storedMinor: number; ledgerMinor: number }>;
}

/** Compare the stored balances with the journal and check that every entry balances. */
export async function ledgerIntegrity(userId?: string): Promise<LedgerIntegrity> {
  const userWhere = userId ? { userId } : {};
  const [unbalanced, accounts] = await Promise.all([
    db.posting.groupBy({
      by: ['entryId'],
      _sum: { amountMinor: true },
      having: { amountMinor: { _sum: { not: 0 } } },
      where: { entry: userWhere },
    }),
    db.account.findMany({ where: userWhere, select: { id: true, balance: true } }),
  ]);

  const sums = await db.posting.groupBy({
    by: ['ledgerAccountId'],
    where: { ledgerAccount: { ownerType: 'account', ...userWhere } },
    _sum: { amountMinor: true },
  });
  const sumByAccount = new Map(sums.map((row) => [row.ledgerAccountId, row._sum.amountMinor ?? 0]));

  return {
    unbalancedEntries: unbalanced.length,
    mismatches: accounts
      .map((account) => ({
        accountId: account.id,
        storedMinor: toMinor(account.balance),
        ledgerMinor: sumByAccount.get(account.id) ?? 0,
      }))
      .filter((row) => row.storedMinor !== row.ledgerMinor),
  };
}

export { LedgerRuleError };
