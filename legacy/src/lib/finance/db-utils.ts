import { randomBytes } from 'crypto';

/**
 * Generate a prefixed ID like "acc-a1b2c3d4"
 */
export function generateId(prefix: string): string {
  const hex = randomBytes(4).toString('hex');
  return `${prefix}-${hex}`;
}

/**
 * Ensure a date value is returned as an ISO string.
 * Prisma returns Date objects, but the frontend expects ISO strings.
 */
export function transactionDateToISO(date: Date | string): string {
  if (date instanceof Date) {
    return date.toISOString();
  }
  return new Date(date).toISOString();
}

/**
 * Id of the migrated first account (admin). Its categories keep the historical ids
 * ("cat-food", ...) so that its existing operations and budgets stay valid.
 */
export const LEGACY_OWNER_ID = 'user-admin';

/**
 * Per-user id of a default category: every user gets their own copy of the defaults
 * ("cat-<userId>-food"), the migrated owner keeps the shared legacy ids. Since userId
 * is unique, the derived ids of different users never collide.
 */
export function userCategoryId(userId: string, defaultId: string): string {
  if (userId === LEGACY_OWNER_ID) {
    return defaultId;
  }
  return `cat-${userId}-${defaultId.replace(/^cat-/, '')}`;
}
