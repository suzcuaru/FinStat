/// <reference types="bun-types" />
import { describe, expect, test } from 'bun:test';
import { RateLimiter, validateName, validatePassword } from '../src/lib/finance/auth';

describe('validateName', () => {
  test('accepts letters (including Cyrillic), digits, dash and underscore', () => {
    expect(validateName('Анна')).toBeNull();
    expect(validateName('Anna_Mama-1')).toBeNull();
    expect(validateName('  Иван ')).toBeNull(); // surrounding spaces are trimmed away
  });

  test('rejects a single character', () => {
    expect(validateName('A')).not.toBeNull();
    expect(validateName('Ю')).not.toBeNull();
  });

  test('rejects names longer than 40 characters', () => {
    expect(validateName('a'.repeat(40))).toBeNull();
    expect(validateName('a'.repeat(41))).not.toBeNull();
  });

  test('rejects spaces, punctuation and other symbols', () => {
    expect(validateName('bad name')).not.toBeNull();
    expect(validateName('bad.name')).not.toBeNull();
    expect(validateName('плохой!')).not.toBeNull();
  });

  test('rejects non-string values', () => {
    expect(validateName(undefined)).not.toBeNull();
    expect(validateName(42)).not.toBeNull();
    expect(validateName(null)).not.toBeNull();
  });
});

describe('validatePassword', () => {
  test('accepts a password of 8 characters and longer', () => {
    expect(validatePassword('12345678')).toBeNull();
    expect(validatePassword('пароль-надёжный')).toBeNull();
  });

  test('rejects a password shorter than 8 characters', () => {
    expect(validatePassword('1234567')).not.toBeNull();
    expect(validatePassword('')).not.toBeNull();
  });

  test('rejects passwords longer than 128 characters', () => {
    expect(validatePassword('x'.repeat(128))).toBeNull();
    expect(validatePassword('x'.repeat(129))).not.toBeNull();
  });

  test('rejects non-string values', () => {
    expect(validatePassword(undefined)).not.toBeNull();
    expect(validatePassword(12345678)).not.toBeNull();
  });
});

describe('RateLimiter', () => {
  const MINUTE = 60 * 1000;

  test('allows attempts up to the limit and then blocks', () => {
    const limiter = new RateLimiter(10, 15 * MINUTE);
    const t0 = 1_000_000;
    for (let i = 0; i < 9; i++) {
      limiter.record('ip-a', t0 + i * MINUTE);
    }
    expect(limiter.isBlocked('ip-a', t0 + 9 * MINUTE)).toBe(false);
    limiter.record('ip-a', t0 + 9 * MINUTE); // the 10th failure
    expect(limiter.isBlocked('ip-a', t0 + 10 * MINUTE)).toBe(true);
  });

  test('registration limit: the 21st attempt within an hour is blocked', () => {
    const limiter = new RateLimiter(20, 60 * MINUTE);
    const t0 = 2_000_000;
    for (let i = 0; i < 20; i++) {
      expect(limiter.isBlocked('ip-b', t0 + i * 3 * MINUTE)).toBe(false);
      limiter.record('ip-b', t0 + i * 3 * MINUTE);
    }
    expect(limiter.isBlocked('ip-b', t0 + 60 * MINUTE - 1)).toBe(true);
  });

  test('attempts leave the window as it slides', () => {
    const limiter = new RateLimiter(10, 15 * MINUTE);
    const t0 = 3_000_000;
    for (let i = 0; i < 10; i++) {
      limiter.record('ip-c', t0);
    }
    expect(limiter.isBlocked('ip-c', t0 + 15 * MINUTE - 1)).toBe(true);
    expect(limiter.isBlocked('ip-c', t0 + 15 * MINUTE)).toBe(false);
  });

  test('keys do not affect each other', () => {
    const limiter = new RateLimiter(2, 15 * MINUTE);
    const t0 = 4_000_000;
    limiter.record('ip-d1', t0);
    limiter.record('ip-d1', t0);
    expect(limiter.isBlocked('ip-d1', t0)).toBe(true);
    expect(limiter.isBlocked('ip-d2', t0)).toBe(false);
  });

  test('reset clears the key history', () => {
    const limiter = new RateLimiter(2, 15 * MINUTE);
    const t0 = 5_000_000;
    limiter.record('ip-e', t0);
    limiter.record('ip-e', t0);
    expect(limiter.isBlocked('ip-e', t0)).toBe(true);
    limiter.reset('ip-e');
    expect(limiter.isBlocked('ip-e', t0)).toBe(false);
  });
});
