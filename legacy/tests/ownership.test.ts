/// <reference types="bun-types" />
import { describe, expect, test } from 'bun:test';
import { LEGACY_OWNER_ID, userCategoryId } from '../src/lib/finance/db-utils';
import { DEFAULT_CATEGORIES } from '../src/lib/finance/constants';
import { isLastAdmin, isValidRole } from '../src/lib/finance/admin-rules';

describe('userCategoryId', () => {
  test('a new user gets their own namespaced id: cat-<userId>-<ключ>', () => {
    expect(userCategoryId('user-abc12345', 'cat-food')).toBe('cat-user-abc12345-food');
    expect(userCategoryId('user-abc12345', 'cat-salary')).toBe('cat-user-abc12345-salary');
  });

  test('the migrated owner keeps the historical ids (cat-food, ...)', () => {
    for (const cat of DEFAULT_CATEGORIES) {
      expect(userCategoryId(LEGACY_OWNER_ID, cat.id)).toBe(cat.id);
    }
  });

  test('ids of different users never collide (uniqueness of defaults)', () => {
    const ids = DEFAULT_CATEGORIES.map((c) => userCategoryId('user-abc12345', c.id));
    const otherIds = DEFAULT_CATEGORIES.map((c) => userCategoryId('user-def67890', c.id));
    expect(new Set(ids).size).toBe(DEFAULT_CATEGORIES.length);
    expect(ids.filter((id) => otherIds.includes(id))).toHaveLength(0);
  });

  test('a user id never yields the legacy ids', () => {
    for (const cat of DEFAULT_CATEGORIES) {
      expect(userCategoryId('user-abc12345', cat.id)).not.toBe(cat.id);
    }
  });
});

describe('isLastAdmin', () => {
  test('a sole administrator is the last one', () => {
    expect(isLastAdmin('admin', 1)).toBe(true);
    expect(isLastAdmin('admin', 0)).toBe(true);
  });

  test('one administrator among several is not the last', () => {
    expect(isLastAdmin('admin', 2)).toBe(false);
    expect(isLastAdmin('admin', 5)).toBe(false);
  });

  test('a regular user is never the last administrator', () => {
    expect(isLastAdmin('user', 1)).toBe(false);
    expect(isLastAdmin('user', 3)).toBe(false);
  });
});

describe('isValidRole', () => {
  test('accepts only admin and user', () => {
    expect(isValidRole('admin')).toBe(true);
    expect(isValidRole('user')).toBe(true);
    expect(isValidRole('superuser')).toBe(false);
    expect(isValidRole('')).toBe(false);
    expect(isValidRole(42)).toBe(false);
    expect(isValidRole(null)).toBe(false);
    expect(isValidRole(undefined)).toBe(false);
  });
});
