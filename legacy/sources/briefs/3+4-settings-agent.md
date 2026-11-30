# Task 3+4: Fix Settings Persistence & Add More Settings Options

## Summary

Fixed settings persistence (save to DB + load from DB) and added new "General" and "Notifications" settings sub-tabs.

## Changes Made

### File: `/home/z/my-project/src/lib/finance/settings-utils.ts`
- Added `loadAllSettings()` function that:
  1. Loads all settings from DB via `loadSettingsFromDB()`
  2. Syncs each setting to localStorage (so client code can read immediately)
  3. Returns the settings map for component initialization

### File: `/home/z/my-project/src/components/finance/settings/settings-tab.tsx`

#### Import Changes
- Added `Bell`, `LayoutDashboard`, `Globe` from lucide-react
- Added `loadAllSettings` import from settings-utils

#### Type & Sub-tab Changes
- Updated `SettingsSubTab` type: added `'general' | 'notifications'`
- Updated `SETTINGS_SUB_TABS` array: new order is categories → general → appearance → notifications → data → currency → about

#### State Persistence Fixes
- **displaySettings toggles**: Now call `persistSetting('display-{key}', value)` when changed
- **customFontName**: Now calls `persistSetting('custom-font-name', value)` when changed
- **All existing settings** (fontSize, uiScale, fontFamily, accentColor, currency) were already calling `persistSetting` — confirmed working

#### New State Variables (General)
- `defaultTab` — key: `default-tab`, default: `dashboard`
- `transactionPeriodSetting` — key: `transaction-period`, maps to store's `transactionPeriod`
- `numberFormat` — key: `number-format`, default: `russian`
- `dateFormat` — key: `date-format`, default: `dd.mm.yyyy`
- `weekStart` — key: `week-start`, default: `monday`
- `confirmDelete` — key: `confirm-delete`, default: `true`

#### New State Variables (Notifications)
- `budgetNotifications` — key: `budget-notifications`, default: `true`
- `creditReminders` — key: `credit-reminders`, default: `true`
- `reminderDays` — key: `reminder-days`, default: `7`
- `notificationSound` — key: `notification-sound`, default: `false`

#### Load from DB on Mount
- Replaced simple `loadSettingsFromDB()` effect with comprehensive `loadAllSettings()` effect
- On mount, loads ALL settings from DB, syncs to localStorage, and initializes all React state
- Handles: accent color, typography (fontSize/uiScale/fontFamily/customFontName), currency, display settings, general settings, and notification settings

#### New Sub-tab: General (Общие)
- Three cards: "Startup & Navigation", "Format & Language", "Behavior"
- Settings: default tab, transaction period, number format, date format, week start, confirm delete
- All settings use `persistSetting()` on change

#### New Sub-tab: Notifications (Уведомления)
- Two cards: "Notifications", "Sound & Signals"
- Settings: budget notifications, credit reminders, reminder days, notification sound
- All settings use `persistSetting()` on change

## Verification
- `bun run lint` passes with no errors
- Dev server compiles successfully
- DB settings API calls are being made (verified via dev.log)
