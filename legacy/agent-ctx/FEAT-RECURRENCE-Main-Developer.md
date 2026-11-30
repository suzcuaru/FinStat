---
Task ID: FEAT-RECURRENCE
Agent: Main Developer
Task: Add Recurring Transactions Feature

Work Log:
- Updated `/src/lib/finance/types.ts`:
  - Added `RecurringTransaction` interface with id, type, amount, description, categoryId, accountId, frequency (daily/weekly/monthly/yearly), dayOfWeek (0-6), dayOfMonth (1-31), startDate, endDate (optional), lastGenerated, isActive, createdAt
  - Added `recurringTransactions: RecurringTransaction[]` to `FinanceState`
  - Added actions: `addRecurringTransaction`, `updateRecurringTransaction`, `deleteRecurringTransaction`, `toggleRecurringTransaction`, `generateRecurringTransactions`
  - Updated `importData` signature to include `recurringTransactions?: RecurringTransaction[]`
- Updated `/src/lib/finance/store.ts`:
  - Imported `RecurringTransaction` type and date-fns helpers (`differenceInDays`, `differenceInWeeks`, `differenceInMonths`, `differenceInYears`)
  - Added `DEFAULT_RECURRING` constant with 3 demo recurring transactions:
    1. Аренда квартиры: monthly on 1st, 50000₽, cat-housing, expense
    2. Подписка Яндекс Плюс: monthly on 15th, 299₽, cat-subscriptions, expense
    3. Зарплата: monthly on 5th, 180000₽, cat-salary, income
  - Added `recurringTransactions: []` initial state
  - Implemented `addRecurringTransaction` (with `rt-` prefix IDs)
  - Implemented `updateRecurringTransaction`, `deleteRecurringTransaction`, `toggleRecurringTransaction`
  - Implemented `generateRecurringTransactions`:
    - Checks each active recurring transaction
    - Compares `lastGenerated` (or `startDate` if null) with current date using frequency-appropriate date-fns helpers
    - Creates new transaction and updates account balances for generated transactions
    - Updates `lastGenerated` to today for each generated transaction
    - Returns count of generated transactions
  - Updated `initializeDemoData` to include `recurringTransactions: DEFAULT_RECURRING`
  - Updated `importData`, `resetData`, `clearAllData` to include recurringTransactions
- Created `/src/components/finance/recurring/recurring-tab.tsx`:
  - `RecurringTransactionsDialog` — Main dialog accessible from Dashboard Quick Actions
  - Shows sorted list (active first) of recurring transactions as cards with:
    - Colored left border (green for income, red for expense)
    - Category icon and name
    - Frequency badge (Ежедневно/Еженедельно/Ежемесячно/Ежегодно)
    - Next occurrence date calculated from lastGenerated or startDate
    - Active/inactive toggle with animated pulse indicator
    - Hover-reveal Edit and Delete buttons
    - "Пауза" badge for inactive items
  - `RecurringFormDialog` — Add/Edit form dialog with:
    - Type selector (income/expense)
    - Amount, description, category selector, account selector
    - Frequency selector (daily/weekly/monthly/yearly)
    - Day of week selector (for weekly) with Russian labels (Пн-Вс)
    - Day of month selector (for monthly/yearly)
    - Start date, optional end date
    - Active toggle switch
    - Form validation
  - `DeleteRecurringDialog` — Confirmation dialog
  - Uses framer-motion AnimatePresence for smooth list animations
  - Uses useToast for toggle feedback
- Updated `/src/components/finance/dashboard/dashboard-tab.tsx`:
  - Added `Repeat`, `CalendarClock` icon imports
  - Added `RecurringTransactionsDialog` import
  - Added `RecurringTransaction` type import
  - Added `recurringTransactions` to store destructuring
  - Added `recurringDialogOpen` state
  - Added "Повторяющиеся" button to Quick Actions section (with Repeat icon)
  - Added "Ближайший автоплатёж" insight to the Insights section (5th insight, CalendarClock icon):
    - Calculates next occurrence for each active recurring transaction
    - Shows description and days until next occurrence (Сегодня/Завтра/Через N дней)
    - Clickable — opens RecurringTransactionsDialog
  - Changed Insights grid from `lg:grid-cols-4` to `lg:grid-cols-5`
  - Updated skeleton to show 5 insight placeholders
  - Added `RecurringTransactionsDialog` component to render
  - Fixed `Tooltip` naming conflict: renamed recharts `Tooltip` import to `RechartsTooltip` to avoid conflict with shadcn/ui `Tooltip`
- Updated `/src/app/page.tsx`:
  - Added `generateRecurringTransactions` to store destructuring
  - Added useEffect that calls `generateRecurringTransactions()` on initial load
  - Shows toast notification with count if any recurring transactions were auto-created (with proper Russian pluralization)
- Updated `/src/components/finance/settings/settings-tab.tsx`:
  - Added `recurringTransactions` to store destructuring
  - Added 6th column "Автоплатежи" to data stats grid (changed from sm:grid-cols-5 to sm:grid-cols-6)
- Lint passes cleanly
- Build compiles successfully

Stage Summary:
- Recurring transactions feature fully implemented with auto-generation on app load
- 3 default recurring transactions auto-created with demo data
- Full CRUD: add, edit, toggle active/inactive, delete
- Smart date calculation for next occurrence display
- Dashboard insights now show nearest upcoming autopay
- Quick Actions has "Повторяющиеся" button opening the dialog
- Auto-generation checks frequency-based time differences to prevent duplicates
- Settings tab shows autopay count in data statistics
- RecurringTransactions included in import/export/reset/clear data operations
