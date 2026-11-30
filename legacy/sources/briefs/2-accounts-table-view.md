# Task ID: 2 — Accounts Tab Card/List View Toggle

## Agent: Main Developer

## Summary
Converted the Accounts tab from a card-only grid view to support both card and table/list views with a toggle switch.

## Changes Made
- **File**: `/home/z/my-project/src/components/finance/accounts/accounts-tab.tsx`
- Added `ViewToggle` component with `LayoutGrid`/`List` icons
- Added `AccountListRow` component for table rows
- Added `AccountsTable` component with sorting and type filtering
- Added `SortableTableHead` component for clickable column headers
- View state persisted in localStorage as `finflow-accounts-view`
- Credit accounts shown with red left border in table view
- Responsive: mobile shows compact row layout, desktop shows full table
- All existing card functionality preserved

## Key Decisions
- Used lazy `useState` initializer for localStorage read (avoids lint `set-state-in-effect` error)
- Table combines regular + credit accounts (no separate sections like card view)
- Sorting supports: name (Russian locale), balance (numeric), type (alphabetical)
- Filter shows only account types present in the data
- Credit utilization shown as inline bar in table (desktop only)

## Lint Status
- No new errors in accounts-tab.tsx
- Pre-existing errors in page.tsx (unrelated)
