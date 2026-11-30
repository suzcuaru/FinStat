/// <reference types="bun-types" />
import { describe, expect, test } from 'bun:test';
import {
  buildPostings,
  effectOn,
  LedgerRuleError,
  negatePostings,
  postingsBalance,
  toMajor,
  toMinor,
  touchedAccounts,
} from '../src/lib/finance/ledger-postings';

const expense = (amountMinor: number) =>
  buildPostings({ type: 'expense', amountMinor, accountId: 'acc-card' }, 'cat-food');

describe('toMinor / toMajor', () => {
  test('converts rubles to kopecks', () => {
    expect(toMinor(1234.56)).toBe(123456);
    expect(toMinor(0)).toBe(0);
    expect(toMinor(-10.5)).toBe(-1050);
  });

  test('absorbs floating point noise', () => {
    expect(toMinor(0.07)).toBe(7);
    expect(toMinor(1.005)).toBe(100);
    expect(toMinor(19.99)).toBe(1999);
  });

  test('rounds a third decimal digit half away from zero', () => {
    expect(toMinor(1.005)).toBe(100);
    expect(toMinor(1.015)).toBe(101);
  });

  test('refuses amounts that are not numbers', () => {
    expect(() => toMinor(Number.NaN)).toThrow(LedgerRuleError);
    expect(() => toMinor(Number.POSITIVE_INFINITY)).toThrow(LedgerRuleError);
  });

  test('toMinor and toMajor are inverse for whole kopecks', () => {
    for (const minor of [0, 1, 99, 12345, -5000]) {
      expect(toMinor(toMajor(minor))).toBe(minor);
    }
  });
});

describe('buildPostings', () => {
  test('expense takes from the account and adds to the category', () => {
    expect(expense(50000)).toEqual([
      { ledgerAccountId: 'acc-card', amountMinor: -50000 },
      { ledgerAccountId: 'cat-food', amountMinor: 50000 },
    ]);
  });

  test('income adds to the account and takes from the category', () => {
    const postings = buildPostings({ type: 'income', amountMinor: 70000, accountId: 'acc-card' }, 'cat-salary');
    expect(postings).toEqual([
      { ledgerAccountId: 'acc-card', amountMinor: 70000 },
      { ledgerAccountId: 'cat-salary', amountMinor: -70000 },
    ]);
  });

  test('transfer takes from one account and adds the same to the other', () => {
    const postings = buildPostings(
      { type: 'transfer', amountMinor: 25000, accountId: 'acc-card', toAccountId: 'acc-cash' },
      null,
    );
    expect(postings).toEqual([
      { ledgerAccountId: 'acc-card', amountMinor: -25000 },
      { ledgerAccountId: 'acc-cash', amountMinor: 25000 },
    ]);
    expect(effectOn(postings, 'acc-card')).toBe(-25000);
    expect(effectOn(postings, 'acc-cash')).toBe(25000);
  });

  test('every kind of operation adds up to zero', () => {
    const operations = [
      expense(12345),
      buildPostings({ type: 'income', amountMinor: 1, accountId: 'a' }, 'c'),
      buildPostings({ type: 'transfer', amountMinor: 99999999, accountId: 'a', toAccountId: 'b' }, null),
    ];
    for (const postings of operations) {
      expect(postingsBalance(postings)).toBe(0);
      expect(postings).toHaveLength(2);
    }
  });

  test('refuses a transfer without a target account', () => {
    expect(() => buildPostings({ type: 'transfer', amountMinor: 100, accountId: 'a' }, null)).toThrow(/счёта получателя/);
  });

  test('refuses an expense or income without a category account', () => {
    expect(() => buildPostings({ type: 'expense', amountMinor: 100, accountId: 'a' }, null)).toThrow(LedgerRuleError);
    expect(() => buildPostings({ type: 'expense', amountMinor: 100, accountId: 'a' }, null)).toThrow(/расхода$/);
    expect(() => buildPostings({ type: 'income', amountMinor: 100, accountId: 'a' }, null)).toThrow(/дохода$/);
  });

  test('refuses a non-positive amount', () => {
    expect(() => expense(0)).toThrow(/больше нуля/);
    expect(() => expense(-100)).toThrow(/больше нуля/);
  });

  test('refuses fractional kopecks', () => {
    expect(() => expense(10.5)).toThrow(/целым числом/);
  });

  test('refuses an unknown operation type', () => {
    expect(() => buildPostings({ type: 'refund', amountMinor: 100, accountId: 'a' }, 'c')).toThrow(/Неизвестный тип/);
  });

  test('refuses an operation without an account', () => {
    expect(() => buildPostings({ type: 'expense', amountMinor: 100, accountId: '' }, 'c')).toThrow(/счёт операции/);
  });
});

describe('negatePostings', () => {
  test('flips every amount and keeps the accounts', () => {
    const reversed = negatePostings([
      { ledgerAccountId: 'acc-card', amountMinor: -50000 },
      { ledgerAccountId: 'cat-food', amountMinor: 50000 },
    ]);
    expect(reversed).toEqual([
      { ledgerAccountId: 'acc-card', amountMinor: 50000 },
      { ledgerAccountId: 'cat-food', amountMinor: -50000 },
    ]);
  });

  test('does not modify the original postings', () => {
    const original = expense(100);
    negatePostings(original);
    expect(original[0].amountMinor).toBe(-100);
  });

  test('an operation followed by its reversal leaves every account untouched', () => {
    const kinds = [
      expense(4321),
      buildPostings({ type: 'income', amountMinor: 87654, accountId: 'acc-card' }, 'cat-salary'),
      buildPostings({ type: 'transfer', amountMinor: 1500, accountId: 'acc-card', toAccountId: 'acc-cash' }, null),
    ];
    for (const postings of kinds) {
      for (const account of touchedAccounts(postings)) {
        expect(effectOn(postings, account) + effectOn(negatePostings(postings), account)).toBe(0);
      }
    }
  });
});

describe('touchedAccounts', () => {
  test('lists each account once', () => {
    expect(touchedAccounts(expense(100))).toEqual(['acc-card', 'cat-food']);
    expect(touchedAccounts(expense(100))).toHaveLength(2);
  });

  test('is empty for no postings', () => {
    expect(touchedAccounts([])).toEqual([]);
    expect(postingsBalance([])).toBe(0);
  });
});
