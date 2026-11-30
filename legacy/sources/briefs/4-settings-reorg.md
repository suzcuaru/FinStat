# Task 4: Settings Tab Sub-tab Reorganization

## Summary
Reorganized the Settings tab from a single scrollable list into 5 sub-tabs for better navigation.

## Changes
- **File**: `/home/z/my-project/src/components/finance/settings/settings-tab.tsx` (1977 lines)
- Added `SettingsSubTab` type and `SETTINGS_SUB_TABS` array defining 5 tabs
- Desktop: horizontal `TabsList` with icons + labels
- Mobile: `Select` dropdown
- Sub-tabs: Категории (Tag), Внешний вид (Palette), Данные (Database), Валюта (CircleDollarSign), О приложении (Info)
- New Валюта sub-tab with base currency selector, converter toggle, target currencies
- Per-tab display settings placeholders with Switch toggles
- All existing functionality preserved (dialogs, accent colors, typography, data management)
- Cleaned up unused imports (X, EyeOff, Download, Separator, useAuthStore, DEFAULT_CATEGORIES, deleteCategory)
- Lint passes cleanly
