/// <reference types="bun-types" />
import { describe, expect, test } from 'bun:test';
import { generateId, transactionDateToISO } from '../src/lib/finance/db-utils';

/** Records every balance change the effect asks for, in order. */
function recorder() {
  const calls: Array<{ accountId: string; delta: number }> = [];
  const updateBalance = async (accountId: string, delta: number) => {
    calls.push({ accountId, delta });
  };
  return { calls, updateBalance };
}

describe('generateId', () => {
  test('has the expected shape: prefix, dash, 8 hex characters', () => {
    expect(generateId('txn')).toMatch(/^txn-[0-9a-f]{8}$/);
  });

  test('generates different ids on consecutive calls', () => {
    const ids = new Set(Array.from({ length: 200 }, () => generateId('acc')));
    expect(ids.size).toBe(200);
  });
});

describe('transactionDateToISO', () => {
  test('converts a Date to an ISO string', () => {
    expect(transactionDateToISO(new Date('2026-03-05T10:00:00Z'))).toBe('2026-03-05T10:00:00.000Z');
  });

  test('normalises a date string to an ISO string', () => {
    expect(transactionDateToISO('2026-03-05T10:00:00Z')).toBe('2026-03-05T10:00:00.000Z');
  });
});
