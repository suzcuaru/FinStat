/// <reference types="bun-types" />
import { describe, expect, test, mock } from 'bun:test';

// ─── Мок IPC: команда импорта и общий вызов ────────────────────────────────
type IpcCall = { command: string; args: Record<string, unknown> };

const calls: IpcCall[] = [];
let importAnswer: unknown = null;
let importError: { status: number; message: string } | null = null;

mock.module('@tauri-apps/api/core', () => ({
  invoke: (command: string, args?: Record<string, unknown>): Promise<unknown> => {
    calls.push({ command, args: args ?? {} });
    if (command === 'import_legacy_database') {
      if (importError) return Promise.reject(importError);
      return Promise.resolve(importAnswer);
    }
    return Promise.reject({ status: 404, message: 'Неизвестное действие' });
  },
}));

// Окно Tauri: флаг __TAURI_INTERNALS__ читается api.ts при загрузке модуля,
// поэтому выставляется до динамического импорта
const globals = globalThis as Record<string, unknown>;
globals.window = globals;
globals.__TAURI_INTERNALS__ = {};

const { importLegacyDatabase, ApiError } = await import('../src/lib/finance/api');

function resetCalls(): void {
  calls.length = 0;
  importAnswer = null;
  importError = null;
}

describe('импорт базы прежней версии в окне Tauri (транспорт IPC)', () => {
  test('успешный импорт уходит командой import_legacy_database и возвращает счётчики', async () => {
    resetCalls();
    importAnswer = { users: 1, accounts: 2, transactions: 7 };
    const result = await importLegacyDatabase();
    expect(result).toEqual({ users: 1, accounts: 2, transactions: 7 });
    // Путь не передаётся: файл выбирает диалог самого десктопа
    expect(calls).toEqual([{ command: 'import_legacy_database', args: {} }]);
  });

  test('отмена выбора файла (null) возвращается без ошибки', async () => {
    resetCalls();
    importAnswer = null;
    const result = await importLegacyDatabase();
    expect(result).toBeNull();
    expect(calls.some((c) => c.command === 'import_legacy_database')).toBe(true);
  });

  test('ошибка десктопа превращается в ApiError со статусом и текстом', async () => {
    resetCalls();
    importError = { status: 400, message: 'Это не база прежней версии FinFlow' };
    try {
      await importLegacyDatabase();
      throw new Error('ожидалась ошибка');
    } catch (e) {
      if (!(e instanceof ApiError)) throw new Error('ожидалась ApiError');
      expect(e.status).toBe(400);
      expect(e.message).toBe('Это не база прежней версии FinFlow');
    }
    expect(calls.some((c) => c.command === 'import_legacy_database')).toBe(true);
  });
});
