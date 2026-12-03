/// <reference types="bun-types" />
import { describe, expect, test } from 'bun:test';
import { format, subMonths } from 'date-fns';
import { ru } from 'date-fns/locale';
import {
  exportToCSV,
  exportToJSON,
  formatCurrency,
  formatTransactionAmount,
  getAccountName,
  getCategoryColor,
  getCategoryIconName,
  getCategoryName,
  getCategoryTotals,
  getCreatedCount,
  getMonthlyData,
  getMonthlyExpenses,
  getMonthlyIncome,
  getRecurringList,
  getTotalBalance,
  getTransactionSign,
} from '../src/lib/finance/utils';
import type { Account, Category, RecurringTransaction, Transaction } from '../src/lib/finance/types';

/* ------------------------------------------------------------------ */
/*  Fixtures                                                           */
/* ------------------------------------------------------------------ */

const account = (overrides: Partial<Account> = {}): Account => ({
  id: 'acc-1',
  name: 'Карта',
  type: 'card',
  balance: 0,
  currency: 'RUB',
  color: '#000000',
  excludeFromBalance: false,
  createdAt: '2026-01-01T00:00:00',
  ...overrides,
});

const food: Category = { id: 'cat-food', name: 'Еда', type: 'expense', icon: 'ShoppingCart', color: '#10b981' };
const transport: Category = { id: 'cat-transport', name: 'Транспорт', type: 'expense', icon: 'Car', color: '#3b82f6' };
const salary: Category = { id: 'cat-salary', name: 'Зарплата', type: 'income', icon: 'Briefcase', color: '#f59e0b' };
const categories = [food, transport, salary];

const transaction = (overrides: Partial<Transaction> = {}): Transaction => ({
  id: 'txn',
  type: 'expense',
  amount: 100,
  description: '',
  categoryId: 'cat-food',
  accountId: 'acc-1',
  date: '2026-03-10T12:00:00',
  createdAt: '2026-03-10T12:00:00',
  ...overrides,
});

const at = (date: Date) => format(date, "yyyy-MM-dd'T'HH:mm:ss");

// Russian number formatting separates groups with non-breaking spaces (U+00A0 or U+202F,
// depending on the ICU build); a minus may be U+2212 or a hyphen for the same reason.
const GROUP = '[\\u00A0\\u202F]';
const MINUS = '[-\\u2212]';

describe('formatCurrency', () => {
  test('groups thousands with non-breaking spaces and appends the rouble sign', () => {
    expect(formatCurrency(1234567)).toMatch(new RegExp(`^1${GROUP}234${GROUP}567 ₽$`, 'u'));
  });

  test('never breaks a number group on a regular space', () => {
    expect(formatCurrency(1234567)).not.toMatch(/\d \d/);
  });

  test('keeps the sign of a negative amount', () => {
    expect(formatCurrency(-2500)).toMatch(new RegExp(`^${MINUS}2${GROUP}500 ₽$`, 'u'));
  });

  test('compact form switches to thousands from 1 000', () => {
    expect(formatCurrency(999, true)).toBe('999 ₽');
    expect(formatCurrency(1500, true)).toBe('2 тыс ₽');
  });

  test('compact form switches to millions from 1 000 000', () => {
    expect(formatCurrency(999_999, true)).toBe('1000 тыс ₽');
    expect(formatCurrency(2_500_000, true)).toBe('2,5 млн ₽');
  });

  test('compact millions use the Russian decimal comma and drop a bare zero', () => {
    expect(formatCurrency(3_000_000, true)).toBe('3 млн ₽');
  });
});

describe('formatTransactionAmount', () => {
  test('income is prefixed with a plus', () => {
    expect(formatTransactionAmount('income', 500).display).toBe('+500 ₽');
  });

  test('expense is prefixed with a minus', () => {
    expect(formatTransactionAmount('expense', 500).display).toBe('−500 ₽');
  });

  test('transfer is prefixed with an arrow', () => {
    expect(formatTransactionAmount('transfer', 500).display).toBe('→500 ₽');
  });

  test('an unknown type has no sign and no colour class', () => {
    expect(formatTransactionAmount('', 500)).toEqual({ display: '500 ₽', colorClass: '' });
  });

  test('getTransactionSign matches the display prefixes', () => {
    expect(getTransactionSign('income')).toBe('+');
    expect(getTransactionSign('expense')).toBe('-');
    expect(getTransactionSign('transfer')).toBe('→');
    expect(getTransactionSign('')).toBe('');
  });
});

describe('getTotalBalance', () => {
  test('sums every account', () => {
    expect(getTotalBalance([account({ balance: 100 }), account({ id: 'acc-2', balance: 50 })])).toBe(150);
  });

  test('skips accounts excluded from the total', () => {
    const accounts = [
      account({ balance: 100 }),
      account({ id: 'acc-2', balance: 999, excludeFromBalance: true }),
    ];
    expect(getTotalBalance(accounts)).toBe(100);
  });

  test('an empty list gives zero', () => {
    expect(getTotalBalance([])).toBe(0);
  });
});

describe('getMonthlyIncome / getMonthlyExpenses', () => {
  const march = new Date(2026, 2, 15);
  const transactions = [
    transaction({ type: 'income', categoryId: 'cat-salary', amount: 1000, date: '2026-03-01T00:00:00' }),
    transaction({ id: 'txn-2', amount: 200, date: '2026-03-31T23:59:59' }),
    transaction({ id: 'txn-3', amount: 5, date: '2026-04-01T00:00:00' }),
    transaction({ id: 'txn-4', type: 'income', categoryId: 'cat-salary', amount: 7, date: '2026-02-28T23:59:59' }),
  ];

  test('income counts only income transactions inside the month, edges included', () => {
    expect(getMonthlyIncome(transactions, march)).toBe(1000);
  });

  test('expenses count only expense transactions inside the month, edges included', () => {
    expect(getMonthlyExpenses(transactions, march)).toBe(200);
  });

  test('a month without matching transactions gives zero', () => {
    expect(getMonthlyIncome(transactions, new Date(2027, 0, 1))).toBe(0);
    expect(getMonthlyExpenses(transactions, new Date(2027, 0, 1))).toBe(0);
  });
});

describe('getCategoryTotals', () => {
  const march = new Date(2026, 2, 15);
  const transactions = [
    transaction({ amount: 300 }),
    transaction({ id: 'txn-2', amount: 100 }),
    transaction({ id: 'txn-3', categoryId: 'cat-transport', amount: 600, date: '2026-03-20T12:00:00' }),
    transaction({ id: 'txn-4', type: 'income', categoryId: 'cat-salary', amount: 5000 }),
    transaction({ id: 'txn-5', amount: 999, date: '2026-04-05T12:00:00' }),
    transaction({ id: 'txn-6', categoryId: 'cat-deleted', amount: 50 }),
  ];

  test('sums expenses per category and sorts from the largest', () => {
    const totals = getCategoryTotals(transactions, categories, 'expense', march);
    expect(totals.map((t) => [t.categoryId, t.amount])).toEqual([
      ['cat-transport', 600],
      ['cat-food', 400],
    ]);
  });

  test('percentages are rounded and based on the total of the period', () => {
    // 300 + 100 + 600 + 50 = 1050: the transaction whose category no longer exists
    // still counts towards the total, so the slices add up to 95, not 100
    const totals = getCategoryTotals(transactions, categories, 'expense', march);
    expect(totals.map((t) => t.percentage)).toEqual([57, 38]);
  });

  test('percentages add up to 100 when every transaction has a category', () => {
    const known = transactions.filter((t) => t.categoryId !== 'cat-deleted');
    const totals = getCategoryTotals(known, categories, 'expense', march);
    expect(totals.map((t) => t.percentage)).toEqual([60, 40]);
  });

  test('carries the category name, colour and icon', () => {
    const [first] = getCategoryTotals(transactions, categories, 'expense', march);
    expect(first).toMatchObject({ categoryName: 'Транспорт', color: '#3b82f6', icon: 'Car' });
  });

  test('works for income categories', () => {
    const totals = getCategoryTotals(transactions, categories, 'income', march);
    expect(totals).toHaveLength(1);
    expect(totals[0]).toMatchObject({ categoryId: 'cat-salary', amount: 5000, percentage: 100 });
  });

  test('without a date the whole history is used', () => {
    const totals = getCategoryTotals(transactions, categories, 'expense');
    expect(totals.find((t) => t.categoryId === 'cat-food')?.amount).toBe(1399);
  });
});

describe('getMonthlyData', () => {
  test('returns one entry per month, ending with the current month', () => {
    const data = getMonthlyData([], 4);
    expect(data).toHaveLength(4);
    expect(data[3].month).toBe(format(new Date(), 'LLL', { locale: ru }));
  });

  test('splits income and expenses by month', () => {
    const data = getMonthlyData(
      [
        transaction({ amount: 100, date: at(new Date()) }),
        transaction({ id: 'txn-2', type: 'income', categoryId: 'cat-salary', amount: 500, date: at(new Date()) }),
        transaction({ id: 'txn-3', amount: 70, date: at(subMonths(new Date(), 1)) }),
      ],
      2,
    );
    expect(data[1]).toMatchObject({ income: 500, expense: 100 });
    expect(data[0]).toMatchObject({ income: 0, expense: 70 });
  });

  test('the current month ends at the current total balance', () => {
    const accounts = [account({ balance: 1234 })];
    const data = getMonthlyData([transaction({ amount: 100, date: at(new Date()) })], 3, accounts);
    expect(data[2].balance).toBe(1234);
  });

  test('earlier months are rolled back by the transactions that came after them', () => {
    const accounts = [account({ balance: 1000 })];
    const data = getMonthlyData(
      [
        transaction({ amount: 100, date: at(subMonths(new Date(), 2)) }),
        transaction({ id: 'txn-2', type: 'income', categoryId: 'cat-salary', amount: 300, date: at(subMonths(new Date(), 1)) }),
      ],
      3,
      accounts,
    );
    // The balance is 1000 today. Only the 300 earned last month lies after the first
    // month ends, so the first month ends at 700; the last two months are already 1000.
    // The 100 expense lies inside the first month and is part of both figures.
    expect(data.map((m) => m.balance)).toEqual([700, 1000, 1000]);
  });

  test('a transaction after the first month shifts that month back by its full amount', () => {
    const accounts = [account({ balance: 1000 })];
    const data = getMonthlyData(
      [transaction({ amount: 250, date: at(subMonths(new Date(), 1)) })],
      3,
      accounts,
    );
    // The 250 was spent last month: the first month ended before it, at 1000 + 250
    expect(data.map((m) => m.balance)).toEqual([1250, 1000, 1000]);
  });

  test('without accounts the balance column is the net flow of the month', () => {
    const data = getMonthlyData(
      [
        transaction({ amount: 100, date: at(new Date()) }),
        transaction({ id: 'txn-2', type: 'income', categoryId: 'cat-salary', amount: 250, date: at(new Date()) }),
      ],
      1,
    );
    expect(data[0].balance).toBe(150);
  });
});

describe('lookups', () => {
  const accounts = [account()];
  const transactions = [transaction({ description: 'Хлеб, молоко;' })];

  test('find an account by id', () => {
    expect(getAccountName(accounts, 'acc-1')).toBe('Карта');
  });

  test('fall back to a placeholder for an unknown account', () => {
    expect(getAccountName(accounts, 'acc-missing')).toBe('Неизвестный счёт');
  });

  test('fall back to a placeholder for an unknown category', () => {
    expect(getCategoryName(categories, 'cat-missing')).toBe('Без категории');
    expect(getCategoryColor(categories, 'cat-missing')).toBe('#64748b');
    expect(getCategoryIconName(categories, 'cat-missing')).toBe('MoreHorizontal');
  });

  test('tolerate a missing list', () => {
    expect(getAccountName(undefined as unknown as Account[], 'acc-1')).toBe('Неизвестный счёт');
    expect(getCategoryColor(undefined as unknown as Category[], 'cat-food')).toBe('#64748b');
  });
});

describe('export', () => {
  const accounts = [account({ balance: 10 })];
  const transactions = [
    transaction({ date: '2026-03-05T10:00:00' }),
    transaction({ id: 'txn-2', type: 'transfer', description: 'Себе', date: '2026-03-06T10:00:00' }),
  ];

  test('JSON contains all three lists and an export timestamp', () => {
    const parsed = JSON.parse(exportToJSON(accounts, transactions, categories));
    expect(parsed.accounts).toHaveLength(1);
    expect(parsed.transactions).toHaveLength(2);
    expect(parsed.categories).toHaveLength(3);
    expect(typeof parsed.exportedAt).toBe('string');
  });

  test('CSV has a header and one semicolon-separated row per transaction', () => {
    const lines = exportToCSV(transactions, categories, accounts).split('\n');
    expect(lines[0]).toBe('Дата;Тип;Категория;Счёт;Описание;Сумма');
    expect(lines[1]).toBe('05.03.2026;Расход;Еда;Карта;;100');
    expect(lines[2]).toBe('06.03.2026;Перевод;Еда;Карта;Себе;100');
  });
});

describe('action response fields', () => {
  // W1 (agent-ctx/D0-DOCS-CONTRACT.md, раздел 11): разбор полей ответов действий
  // по docs/04-api-contract.md, а не по тому, что клиент читал по недосмотру.

  test('getCreatedCount reads createdCount from the generateRecurring response', () => {
    expect(getCreatedCount({ createdCount: 3 })).toBe(3);
  });

  test('getCreatedCount ignores the count field that the server never sends', () => {
    // Регрессия W1: раньше клиент читал count и тост «Повторяющиеся транзакции» не показывался
    expect(getCreatedCount({ count: 5 })).toBe(0);
  });

  test('getCreatedCount falls back to 0 for missing or invalid values', () => {
    expect(getCreatedCount({})).toBe(0);
    expect(getCreatedCount({ createdCount: 0 })).toBe(0);
    expect(getCreatedCount({ createdCount: -1 })).toBe(0);
    expect(getCreatedCount({ createdCount: '2' })).toBe(0);
    expect(getCreatedCount(null)).toBe(0);
    expect(getCreatedCount(undefined)).toBe(0);
    expect(getCreatedCount('3')).toBe(0);
  });

  test('getRecurringList reads the recurring field of the data payload', () => {
    const recurring = [{ id: 'rt-1' } as RecurringTransaction];
    expect(getRecurringList({ recurring })).toEqual(recurring);
  });

  test('getRecurringList falls back to an empty list for missing or invalid values', () => {
    expect(getRecurringList({})).toEqual([]);
    expect(getRecurringList({ recurring: 'nope' })).toEqual([]);
    // recurringTransactions в ответах сервера нет — это поле тела запроса importData
    expect(getRecurringList({ recurringTransactions: [{ id: 'rt-1' }] })).toEqual([]);
    expect(getRecurringList(null)).toEqual([]);
    expect(getRecurringList(undefined)).toEqual([]);
  });
});
