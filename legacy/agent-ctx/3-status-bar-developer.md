# Task 3 — Status Bar Content from Tab Components

## Summary
Moved the Transactions tab's income/expense/net summary from inside the tab content to the ContentHeader status bar. Also added budget utilization % to the status bar for the Budgets tab.

## Files Modified
- `/home/z/my-project/src/components/finance/layout/app-layout.tsx` — Added `statusContent` prop to AppLayoutProps and ContentHeader, rendered between title and action buttons
- `/home/z/my-project/src/app/page.tsx` — Added `statusContent` state, `finflow-status-content` event listener, `handleTabChange` callback that clears status content
- `/home/z/my-project/src/components/finance/transactions/transactions-tab.tsx` — Dispatches summary (income/expense/net) to status bar via custom event, removed old Summary Row card
- `/home/z/my-project/src/components/finance/budgets/budgets-tab.tsx` — Dispatches budget utilization % with mini progress bar to status bar

## Architecture
- Communication pattern: Tab components dispatch `finflow-status-content` CustomEvent → page.tsx listens and sets state → AppLayout renders in ContentHeader
- Status content is cleared on tab switch (via `handleTabChange`) and on unmount (via cleanup effect)
- Labels hidden on mobile (`hidden sm:inline`) for compact display
- Analytics/Accounts/Dashboard/Settings tabs don't contribute to status bar (no suitable compact summary data)

## Lint Status
Passes cleanly.
