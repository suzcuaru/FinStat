/// <reference types="bun-types" />
import { describe, expect, test, mock } from 'bun:test';

// ─── Мок IPC: команды Tauri записываются, ответы заготовлены ──────────────
type IpcCall = { command: string; args: Record<string, unknown> };

const calls: IpcCall[] = [];
let loginError: { status: number; message: string } | null = null;

const ipcUser = { id: 'u1', name: 'tester', role: 'admin' };

mock.module('@tauri-apps/api/core', () => ({
  invoke: (command: string, args?: Record<string, unknown>): Promise<unknown> => {
    calls.push({ command, args: args ?? {} });
    if (command === 'auth_login') {
      if (loginError) return Promise.reject(loginError);
      return Promise.resolve({ user: ipcUser });
    }
    if (command === 'auth_register') {
      return Promise.resolve({ user: ipcUser });
    }
    if (command === 'auth_logout') {
      return Promise.resolve({ success: true });
    }
    // api_post (getAuth после входа): без заготовленных данных
    return Promise.reject({ status: 404, message: 'Неизвестное действие' });
  },
}));

// Окно Tauri: флаг __TAURI_INTERNALS__ читается api.ts при загрузке модуля,
// поэтому выставляется до динамического импорта
const globals = globalThis as Record<string, unknown>;
globals.window = globals;
globals.__TAURI_INTERNALS__ = {};

const { useAuthStore } = await import('../src/lib/finance/auth-store');

function resetCalls(): void {
  calls.length = 0;
  loginError = null;
}

describe('auth-store в окне Tauri (транспорт IPC)', () => {
  test('вход уходит командой auth_login и открывает сессию', async () => {
    resetCalls();
    const result = await useAuthStore.getState().login('tester', 'secret');
    expect(result.ok).toBe(true);
    expect(
      calls.some((c) => c.command === 'auth_login' && typeof c.args.body === 'object')
    ).toBe(true);
    expect(useAuthStore.getState().isAuthenticated).toBe(true);
    expect(useAuthStore.getState().user?.name).toBe('tester');
  });

  test('ошибка входа из IPC превращается в текст без сброса сессии', async () => {
    resetCalls();
    loginError = { status: 401, message: 'Неверное имя или пароль' };
    const result = await useAuthStore.getState().login('tester', 'bad');
    expect(result.ok).toBe(false);
    expect(result.error).toBe('Неверное имя или пароль');
    expect(calls.every((c) => c.command === 'auth_login')).toBe(true);
  });

  test('регистрация уходит командой auth_register', async () => {
    resetCalls();
    const result = await useAuthStore.getState().register('tester', 'secret');
    expect(result.ok).toBe(true);
    expect(calls.some((c) => c.command === 'auth_register')).toBe(true);
  });

  test('выход уходит командой auth_logout и закрывает сессию', async () => {
    resetCalls();
    await useAuthStore.getState().logout();
    expect(calls.some((c) => c.command === 'auth_logout')).toBe(true);
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
    expect(useAuthStore.getState().user).toBeNull();
  });
});
