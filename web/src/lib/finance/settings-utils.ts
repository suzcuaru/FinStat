/**
 * Settings utility — reads/writes settings with DB primary, localStorage fallback.
 * Also handles one-time migration of localStorage settings to DB.
 *
 * Ключи хранилища — префикс `finstat-` (R5-5). Значения старых ключей `finflow-*`
 * копируются в новые при запуске (см. storage-migration.ts), поэтому здесь
 * читаются только новые ключи.
 */
import { apiPost } from './api'

/** Finstat localStorage key prefix */
const FINSTAT_PREFIX = 'finstat-'

/** Keys that should be migrated from localStorage to DB */
const MIGRATABLE_KEYS = [
  'finstat-accent-color',
  'finstat-font-size',
  'finstat-ui-scale',
  'finstat-font-family',
  'finstat-custom-font-name',
  'finstat-custom-font-data',
  'finstat-base-currency',
  'finstat-currency-enabled',
  'finstat-target-currencies',
]

/** Load all settings from DB, returns key→value map */
export async function loadSettingsFromDB(): Promise<Record<string, string>> {
  try {
    const data = await apiPost<{ settings?: Record<string, string> }>('getSettings')
    return data.settings ?? {}
  } catch {
    return {}
  }
}

/** Save a single setting to DB */
export async function saveSettingToDB(key: string, value: string): Promise<void> {
  try {
    await apiPost('setSetting', { key, value })
  } catch {
    // silently fail — localStorage is the fallback
  }
}

/**
 * Migrate all finstat-* keys from localStorage to the DB Setting table.
 * Only runs once (checked via `finstat-settings-migrated` flag).
 */
export async function migrateLocalStorageToDB(): Promise<void> {
  if (typeof window === 'undefined') return

  const migrated = localStorage.getItem('finstat-settings-migrated')
  if (migrated === 'true') return

  const settings: Array<{ key: string; value: string }> = []

  for (const fullKey of MIGRATABLE_KEYS) {
    const value = localStorage.getItem(fullKey)
    if (value !== null) {
      // Strip the "finstat-" prefix for DB key
      const dbKey = fullKey.slice(FINSTAT_PREFIX.length)
      settings.push({ key: dbKey, value })
    }
  }

  // Write all settings to DB
  for (const s of settings) {
    await saveSettingToDB(s.key, s.value)
  }

  // Mark migration as done
  localStorage.setItem('finstat-settings-migrated', 'true')
}

/**
 * Read a setting — tries DB first, falls back to localStorage.
 * For immediate use (sync), use localStorage directly. This is for
 * initialization on mount when we want the latest DB value.
 */
export function getLocalSetting(key: string): string | null {
  if (typeof window === 'undefined') return null
  return localStorage.getItem(`finstat-${key}`)
}

/**
 * Write a setting to both localStorage (for immediate CSS effect) and DB (for persistence).
 */
export async function persistSetting(key: string, value: string): Promise<void> {
  if (typeof window !== 'undefined') {
    localStorage.setItem(`finstat-${key}`, value)
  }
  await saveSettingToDB(key, value)
}

/**
 * Load all settings from DB and sync them to localStorage.
 * Returns the settings map (key → value) so callers can initialize state.
 * This ensures that when the app starts, DB values (which persist across
 * browsers/devices) take precedence over stale localStorage values.
 */
export async function loadAllSettings(): Promise<Record<string, string>> {
  const dbSettings = await loadSettingsFromDB()
  if (typeof window !== 'undefined') {
    for (const [key, value] of Object.entries(dbSettings)) {
      localStorage.setItem(`finstat-${key}`, value)
    }
  }
  return dbSettings
}