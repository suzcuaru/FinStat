/// <reference types="bun-types" />
import { describe, expect, test } from 'bun:test';
import { hashPassword, isLegacyHash, verifyPassword } from '../src/lib/finance/auth';

/** The old format: base64 of the reversed password. */
function legacyHash(password: string): string {
  return `legacy$${Buffer.from(password.split('').reverse().join('')).toString('base64')}`;
}

describe('hashPassword', () => {
  test('stores scrypt parameters, salt and key in the expected format', async () => {
    const stored = await hashPassword('parol-1234');
    expect(stored.startsWith('scrypt$16384$8$1$')).toBe(true);
    const parts = stored.split('$');
    expect(parts.length).toBe(6);
    expect(parts[4]).toMatch(/^[0-9a-f]{32}$/); // 16-byte salt in hex
    expect(parts[5]).toMatch(/^[0-9a-f]{128}$/); // 64-byte key in hex
  });
});

describe('verifyPassword', () => {
  test('accepts the correct scrypt password', async () => {
    const stored = await hashPassword('parol-1234');
    expect(await verifyPassword('parol-1234', stored)).toBe(true);
  });

  test('rejects a wrong scrypt password', async () => {
    const stored = await hashPassword('parol-1234');
    expect(await verifyPassword('parol-4321', stored)).toBe(false);
    expect(await verifyPassword('', stored)).toBe(false);
  });

  test('accepts the legacy format (base64 of the reversed password)', async () => {
    expect(await verifyPassword('legacy-pass-1', legacyHash('legacy-pass-1'))).toBe(true);
  });

  test('rejects a wrong password in the legacy format', async () => {
    expect(await verifyPassword('wrong-pass', legacyHash('legacy-pass-1'))).toBe(false);
  });

  test('flags the legacy format for rehashing', async () => {
    expect(isLegacyHash(legacyHash('legacy-pass-1'))).toBe(true);
    expect(isLegacyHash(await hashPassword('parol-1234'))).toBe(false);
  });

  test('rejects values it does not recognise as hashes', async () => {
    expect(await verifyPassword('parol-1234', 'plain-text')).toBe(false);
    expect(await verifyPassword('parol-1234', 'scrypt$16384$8$1$zz$zz')).toBe(false);
    expect(await verifyPassword('parol-1234', 'scrypt$16384$8$1$abcd')).toBe(false);
  });

  test('different salts give different hashes for the same password', async () => {
    const a = await hashPassword('parol-1234');
    const b = await hashPassword('parol-1234');
    expect(a).not.toBe(b);
    expect(await verifyPassword('parol-1234', a)).toBe(true);
    expect(await verifyPassword('parol-1234', b)).toBe(true);
  });
});
