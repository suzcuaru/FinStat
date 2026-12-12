/**
 * Перенос ключей локального хранилища FinFlow → FinStat (правило 7 контракта R5-5).
 * При запуске интерфейса значения старых ключей `finflow-*` один раз копируются
 * в `finstat-*` (если новых ещё нет); старые ключи не удаляются. Ключи,
 * существующие только в прежнем приложении (чат AI, пользовательские иконки),
 * не переносятся — в web/ их читатели отсутствуют.
 *
 * Вызывается один раз при запуске (main.tsx) до отрисовки приложения.
 * Повторный запуск ничего не копирует: новые ключи уже существуют.
 */

/** Префикс ключей хранилища прежнего приложения (только для чтения старых значений) */
export const LEGACY_PREFIX = 'finflow-'

/** Префикс ключей хранилища FinStat */
export const STORAGE_PREFIX = 'finstat-'

/** Ключи, существующие только в прежнем приложении — не переносятся (спека 4.1) */
const LEGACY_ONLY_KEYS = [
  'finflow-ai-chat-messages',
  'finflow-ai-chat-pdfs',
  'finflow-custom-icons',
]

/**
 * Копирует значения старых ключей `finflow-*` в новые `finstat-*`, если новых
 * ещё нет. Старые ключи сохраняются. Возвращает число перенесённых ключей.
 */
export function migrateLegacyStorageKeys(): number {
  if (typeof window === 'undefined') return 0

  let copied = 0
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i)
    if (key === null || !key.startsWith(LEGACY_PREFIX)) continue
    if (LEGACY_ONLY_KEYS.includes(key)) continue

    const newKey = STORAGE_PREFIX + key.slice(LEGACY_PREFIX.length)
    if (localStorage.getItem(newKey) !== null) continue

    const value = localStorage.getItem(key)
    if (value !== null) {
      localStorage.setItem(newKey, value)
      copied += 1
    }
  }
  return copied
}