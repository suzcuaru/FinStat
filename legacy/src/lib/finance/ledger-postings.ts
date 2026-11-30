/**
 * Pure posting rules for the ledger. No database access, so they are unit-tested directly.
 *
 * Conventions:
 * - money is an integer amount of minor units (kopecks);
 * - a posting's sign is the change it causes on its ledger account;
 * - every operation produces postings that add up to zero.
 */

export const MINOR_UNITS_PER_MAJOR = 100;

/** Convert a decimal amount to minor units, rounding half away from float noise. */
export function toMinor(amount: number): number {
  if (!Number.isFinite(amount)) {
    throw new LedgerRuleError('Сумма должна быть числом');
  }
  return Math.round(amount * MINOR_UNITS_PER_MAJOR);
}

/** Convert minor units back to a decimal amount. */
export function toMajor(minor: number): number {
  return minor / MINOR_UNITS_PER_MAJOR;
}

export class LedgerRuleError extends Error {}

export interface Operation {
  type: string;
  amountMinor: number;
  accountId: string;
  toAccountId?: string | null;
}

export interface PostingInput {
  ledgerAccountId: string;
  amountMinor: number;
}

/**
 * Postings for one operation.
 *
 * @param categoryLedgerAccountId ledger account of the category; ignored for transfers
 */
export function buildPostings(
  operation: Operation,
  categoryLedgerAccountId: string | null
): PostingInput[] {
  const { type, amountMinor, accountId, toAccountId } = operation;

  if (!Number.isInteger(amountMinor)) {
    throw new LedgerRuleError('Сумма в копейках должна быть целым числом');
  }
  if (amountMinor <= 0) {
    throw new LedgerRuleError('Сумма операции должна быть больше нуля');
  }
  if (!accountId) {
    throw new LedgerRuleError('Не указан счёт операции');
  }

  switch (type) {
    case 'expense':
      if (!categoryLedgerAccountId) {
        throw new LedgerRuleError('Не указана категория расхода');
      }
      return [
        { ledgerAccountId: accountId, amountMinor: -amountMinor },
        { ledgerAccountId: categoryLedgerAccountId, amountMinor: amountMinor },
      ];
    case 'income':
      if (!categoryLedgerAccountId) {
        throw new LedgerRuleError('Не указана категория дохода');
      }
      return [
        { ledgerAccountId: accountId, amountMinor: amountMinor },
        { ledgerAccountId: categoryLedgerAccountId, amountMinor: -amountMinor },
      ];
    case 'transfer':
      if (!toAccountId) {
        throw new LedgerRuleError('Перевод требует счёта получателя');
      }
      return [
        { ledgerAccountId: accountId, amountMinor: -amountMinor },
        { ledgerAccountId: toAccountId, amountMinor: amountMinor },
      ];
    default:
      throw new LedgerRuleError(`Неизвестный тип операции: ${type}`);
  }
}

/** Postings that exactly undo the given ones. */
export function negatePostings(postings: PostingInput[]): PostingInput[] {
  return postings.map((posting) => ({ ...posting, amountMinor: -posting.amountMinor }));
}

/** Net effect of postings; zero for any valid entry. */
export function postingsBalance(postings: PostingInput[]): number {
  return postings.reduce((sum, posting) => sum + posting.amountMinor, 0);
}

/** Net change the postings cause on one ledger account. */
export function effectOn(postings: PostingInput[], ledgerAccountId: string): number {
  return postings
    .filter((posting) => posting.ledgerAccountId === ledgerAccountId)
    .reduce((sum, posting) => sum + posting.amountMinor, 0);
}

/** Ledger accounts a set of postings touches. */
export function touchedAccounts(postings: PostingInput[]): string[] {
  return [...new Set(postings.map((posting) => posting.ledgerAccountId))];
}
