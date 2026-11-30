# Task AUTH-NAME-1: Main Developer Work Record

## Task: Add user name to login/onboarding, clean new user data, and fix panel shifting

## Summary
Implemented three major features for the FinFlow financial dashboard:
1. User name field in login/onboarding flow
2. Clean data for new users with welcome instruction card
3. Fixed panel shifting when conditional elements appear/disappear

## Files Modified

### Backend
- `prisma/schema.prisma` — Added `userName String @default("")` to Auth model
- `src/app/api/data/route.ts` — Added `userName` to auth responses, `setUserName` and `createNewProfile` action handlers, updated `setPassword` to accept name parameter

### Frontend - Auth
- `src/lib/finance/auth-store.ts` — Added `userName` and `skipDemoData` state, `setUserName` action, updated `setPassword` signature
- `src/components/finance/auth/login-screen.tsx` — Added name input field for new user mode with User icon

### Frontend - Dashboard
- `src/components/finance/dashboard/dashboard-tab.tsx` — Added personalized greeting with userName, welcome card for empty state, fixed info bar layout shifting with opacity-based rendering
- `src/app/page.tsx` — Added skipDemoData check to prevent demo data seeding for new profiles

## Key Design Decisions
- `createNewProfile` backend action clears all data and only seeds default categories (no demo accounts/transactions/budgets/goals)
- `skipDemoData` flag in auth store prevents auto-seeding of demo data after new profile creation
- Welcome card replaces entire dashboard content when no data exists (accounts === 0 && transactions === 0)
- Info bar uses opacity/height/overflow CSS transitions instead of conditional rendering to prevent layout shifts

## Testing
- Lint passes cleanly
- Dev server compiles and serves pages correctly
- Prisma schema pushed successfully with new `userName` field
