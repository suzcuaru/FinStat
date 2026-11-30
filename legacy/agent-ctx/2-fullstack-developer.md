# Task ID: 2 — Agent: Full-Stack Developer

## Task: Accounts Tab Redesign with Credit Card Support

### Summary
Completely redesigned `/home/z/my-project/src/components/finance/accounts/accounts-tab.tsx` to add credit card account type support, exclude-from-balance toggle, credit-specific form fields, and redesigned account cards with credit card visual indicators.

### Key Changes
1. Fixed import button tooltip (Импорт выписки)
2. Added 'credit' account type with CircleDollarSign icon
3. Added Switch toggle for "exclude from balance"
4. Added credit-specific form fields (creditLimit, interestRate, gracePeriodDays, paymentDueDay, minimumPayment)
5. Redesigned account cards with red accent for credit accounts, progress bars, and info rows
6. Added "Не в балансе" badge with EyeOff icon
7. Updated AccountFormData interface with all new fields

### Backend Status
The backend (Prisma schema, API route, store, types, utils) was already fully configured with all credit card fields. No backend changes were needed.

### Verification
- `bun run lint` passed with no errors
- Dev server running without issues
