# Task 6 — Analytics Balance Line Fix

## Summary
Fixed the balance line in the Analytics tab income/expenses chart to show the TOTAL account balance at each point in time, instead of just the running net change within the period (which started from 0).

## Files Modified
1. `/home/z/my-project/src/components/finance/analytics/analytics-tab.tsx`
2. `/home/z/my-project/src/lib/finance/utils.ts`

## Key Changes

### analytics-tab.tsx
- Added `getTotalBalance` import from utils
- `dailyChartData`: Calculate `startBalance = currentTotalBalance - periodIncome + periodExpenses`, start running balance from `startBalance` instead of 0, added `accounts` to deps
- `yearlyChartData`: Same approach — start from `startBalance` instead of 0, added `accounts` to deps
- `enrichedMonthlyData`: Verified already correct (uses `getMonthlyData` which already implements this pattern)

### utils.ts
- `getMonthlyData`: Changed raw `accounts.reduce(...)` to `getTotalBalance(accounts)` to respect `excludeFromBalance` flag

## Formula
```
startBalance = currentTotalBalance - (periodIncome - periodExpenses)
```

## Lint
Passes cleanly.
