/// <reference types="bun-types" />
import { describe, expect, test } from 'bun:test';
import { randomBytes } from 'node:crypto';
import {
  decryptWithKey,
  encryptWithKey,
  SecretBoxError,
} from '../src/lib/finance/backups/secret-box';

const keyA = randomBytes(32);
const keyB = randomBytes(32);

describe('encryptWithKey / decryptWithKey', () => {
  test('шифрует и расшифровывает обратно (AES-256-GCM)', () => {
    const payload = 'пароль-от-ftp-42';
    const encrypted = encryptWithKey(payload, keyA);
    expect(encrypted).not.toContain(payload);
    expect(encrypted).toMatch(/^v1:[0-9a-f]+:[0-9a-f]+:[0-9a-f]+$/);
    expect(decryptWithKey(encrypted, keyA)).toBe(payload);
  });

  test('кириллица и пустая строка переживают цикл', () => {
    expect(decryptWithKey(encryptWithKey('Пароль №1', keyA), keyA)).toBe('Пароль №1');
    expect(decryptWithKey(encryptWithKey('', keyA), keyA)).toBe('');
  });

  test('случайный IV: два шифрования одного текста различаются', () => {
    expect(encryptWithKey('одно и то же', keyA)).not.toBe(encryptWithKey('одно и то же', keyA));
  });

  test('чужой ключ не расшифровывает', () => {
    const encrypted = encryptWithKey('секрет', keyA);
    expect(() => decryptWithKey(encrypted, keyB)).toThrow(SecretBoxError);
  });

  test('подменённый шифротекст отвергается тегом GCM', () => {
    const encrypted = encryptWithKey('секрет', keyA);
    const parts = encrypted.split(':');
    const tampered = `${parts[0]}:${parts[1]}:ff${parts[2].slice(2)}:${parts[3]}`;
    expect(() => decryptWithKey(tampered, keyA)).toThrow(SecretBoxError);
  });

  test('повреждённый формат не расшифровывается', () => {
    expect(() => decryptWithKey('не секрет вообще', keyA)).toThrow(SecretBoxError);
    expect(() => decryptWithKey('v0:aa:bb:cc', keyA)).toThrow(SecretBoxError);
    expect(() => decryptWithKey('v1:zz:yy:xx', keyA)).toThrow(SecretBoxError);
  });

  test('короткий ключ нормализуется в 32 байта', () => {
    const shortKey = randomBytes(16);
    const encrypted = encryptWithKey('с коротким ключом', shortKey);
    expect(decryptWithKey(encrypted, shortKey)).toBe('с коротким ключом');
  });
});
