/**
 * Settings utility — reads/writes settings with DB primary, localStorage fallback.
 * Also handles one-time migration of localStorage settings to DB.
 */
import { apiPost } from './api'

/** Finflow localStorage key prefix */
const FINFLOW_PREFIX = 'finflow-'

/** Keys that should be migrated from localStorage to DB */
const MIGRATABLE_KEYS = [
  'finflow-accent-color',
  'finflow-font-size',
  'finflow-ui-scale',
  'finflow-font-family',
  'finflow-custom-font-name',
  'finflow-custom-font-data',
  'finflow-base-currency',
  'finflow-currency-enabled',
  'finflow-target-currencies',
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
 * Migrate all finflow-* keys from localStorage to the DB Setting table.
 * Only runs once (checked via `finflow-settings-migrated` flag).
 */
export async function migrateLocalStorageToDB(): Promise<void> {
  if (typeof window === 'undefined') return

  const migrated = localStorage.getItem('finflow-settings-migrated')
  if (migrated === 'true') return

  const settings: Array<{ key: string; value: string }> = []

  for (const fullKey of MIGRATABLE_KEYS) {
    const value = localStorage.getItem(fullKey)
    if (value !== null) {
      // Strip the "finflow-" prefix for DB key
      const dbKey = fullKey.slice(FINFLOW_PREFIX.length)
      settings.push({ key: dbKey, value })
    }
  }

  // Write all settings to DB
  for (const s of settings) {
    await saveSettingToDB(s.key, s.value)
  }

  // Mark migration as done
  localStorage.setItem('finflow-settings-migrated', 'true')
}

/**
 * Read a setting — tries DB first, falls back to localStorage.
 * For immediate use (sync), use localStorage directly. This is for
 * initialization on mount when we want the latest DB value.
 */
export function getLocalSetting(key: string): string | null {
  if (typeof window === 'undefined') return null
  return localStorage.getItem(`finflow-${key}`)
}

/**
 * Write a setting to both localStorage (for immediate CSS effect) and DB (for persistence).
 */
export async function persistSetting(key: string, value: string): Promise<void> {
  if (typeof window !== 'undefined') {
    localStorage.setItem(`finflow-${key}`, value)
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
      localStorage.setItem(`finflow-${key}`, value)
    }
  }
  return dbSettings
}
