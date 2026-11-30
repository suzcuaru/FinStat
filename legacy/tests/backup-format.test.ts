/// <reference types="bun-types" />
import { describe, expect, test } from 'bun:test';
import {
  BACKUP_FORMAT,
  BACKUP_FORMAT_VERSION,
  canonicalJson,
  checkBackupFile,
  computeChecksum,
} from '../src/lib/finance/backups/format';

function validFile(tables: Record<string, unknown>, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_FORMAT_VERSION,
    createdAt: '2026-06-15T00:00:00.000Z',
    appVersion: '1.0.0',
    migrations: ['20261124000000_baseline', '20261124120000_ledger'],
    kind: 'scheduled',
    checksum: computeChecksum(tables as Record<string, unknown[]>),
    tables,
    ...overrides,
  };
}

describe('canonicalJson', () => {
  test('не зависит от порядка ключей', () => {
    const a = canonicalJson({ b: 1, a: 2 });
    const b = canonicalJson({ a: 2, b: 1 });
    expect(a).toBe(b);
  });

  test('сортирует ключи на любой глубине', () => {
    const a = canonicalJson({ outer: { zz: [ { y: 1, x: 2 } ], aa: null } });
    expect(a).toBe('{"outer":{"aa":null,"zz":[{"x":2,"y":1}]}}');
  });

  test('undefined превращается в null, числа и строки как в JSON', () => {
    expect(canonicalJson(undefined)).toBe('null');
    expect(canonicalJson(null)).toBe('null');
    expect(canonicalJson(1.5)).toBe('1.5');
    expect(canonicalJson('привет')).toBe('"привет"');
    expect(canonicalJson(true)).toBe('true');
    expect(canonicalJson([])).toBe('[]');
    expect(canonicalJson({})).toBe('{}');
  });

  test('одинаковые данные дают одинаковую строку после чтения файла из JSON', () => {
    const tables = { User: [{ id: 'u1', createdAt: '2026-01-01T00:00:00.000Z' }], Account: [] };
    const parsed = JSON.parse(JSON.stringify({ tables })).tables;
    expect(canonicalJson(tables)).toBe(canonicalJson(parsed));
  });
});

describe('computeChecksum', () => {
  test('стабилен и зависит от содержимого', () => {
    const one = computeChecksum({ A: [{ id: 1 }] });
    const two = computeChecksum({ A: [{ id: 1 }] });
    const other = computeChecksum({ A: [{ id: 2 }] });
    expect(one).toBe(two);
    expect(one).not.toBe(other);
    expect(one).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('checkBackupFile', () => {
  const tables = { User: [{ id: 'u1', name: 'Админ' }], Account: [] };

  test('принимает корректный файл', () => {
    const checked = checkBackupFile(validFile(tables));
    expect(checked.ok).toBe(true);
    if (checked.ok) {
      expect(checked.file.kind).toBe('scheduled');
      expect(checked.file.migrations.length).toBe(2);
      expect(checked.file.tables.User.length).toBe(1);
    }
  });

  test('отклоняет не-объект и чужой формат', () => {
    expect(checkBackupFile('строка').ok).toBe(false);
    expect(checkBackupFile(null).ok).toBe(false);
    const wrong = validFile(tables, { format: 'other-backup' });
    expect(checkBackupFile(wrong).ok).toBe(false);
  });

  test('отклоняет чужую версию формата', () => {
    const checked = checkBackupFile(validFile(tables, { version: 2 }));
    expect(checked.ok).toBe(false);
    if (!checked.ok) {
      expect(checked.error).toContain('верси');
    }
  });

  test('отклоняет подделанную контрольную сумму', () => {
    const checked = checkBackupFile(validFile(tables, { checksum: '0'.repeat(64) }));
    expect(checked.ok).toBe(false);
    if (!checked.ok) {
      expect(checked.error).toContain('Контрольная сумма');
    }
  });

  test('отклоняет неизвестный вид копии и плохую дату', () => {
    expect(checkBackupFile(validFile(tables, { kind: 'secret' })).ok).toBe(false);
    expect(checkBackupFile(validFile(tables, { createdAt: 'не дата' })).ok).toBe(false);
  });

  test('отклоняет некорректный список миграций и таблицы не-массивы', () => {
    expect(checkBackupFile(validFile(tables, { migrations: 'baseline' })).ok).toBe(false);
    expect(checkBackupFile(validFile({ User: 'нет' })).ok).toBe(false);
  });

  test('контрольная сумма считается по таблицам, а не по остальным полям', () => {
    const base = validFile(tables);
    const shifted = validFile(tables, { createdAt: '2026-07-01T12:00:00.000Z' });
    expect(checkBackupFile(base).ok).toBe(true);
    expect(checkBackupFile(shifted).ok).toBe(true);
  });
});
