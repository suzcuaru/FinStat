/// <reference types="bun-types" />
import { expect, test } from 'bun:test'
import { migrateLegacyStorageKeys } from '../src/lib/finance/storage-migration'

// Мок локального хранилища: модуль читает глобальные window и localStorage
function mockStorage(initial: Record<string, string>): Map<string, string> {
  const store = new Map(Object.entries(initial))
  const localStorage = {
    get length() {
      return store.size
    },
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v)
    },
    removeItem: (k: string) => {
      store.delete(k)
    },
  }
  const g = globalThis as unknown as { window: unknown; localStorage: unknown }
  g.window = { localStorage }
  g.localStorage = localStorage
  return store
}

test('старые ключи один раз копируются в новые, старые сохраняются', () => {
  const store = mockStorage({
    'finflow-theme': 'dark',
    'finflow-ai-chat-messages': '[]',
  })
  expect(migrateLegacyStorageKeys()).toBe(1)
  expect(store.get('finstat-theme')).toBe('dark')
  expect(store.get('finflow-theme')).toBe('dark')
  // Ключ, существующий только в прежнем приложении, не переносится
  expect(store.has('finstat-ai-chat-messages')).toBe(false)
  // Повторный запуск ничего не копирует
  expect(migrateLegacyStorageKeys()).toBe(0)
})

test('новый ключ не перезаписывается старым', () => {
  const store = mockStorage({
    'finflow-theme': 'dark',
    'finstat-theme': 'light',
  })
  expect(migrateLegacyStorageKeys()).toBe(0)
  expect(store.get('finstat-theme')).toBe('light')
})