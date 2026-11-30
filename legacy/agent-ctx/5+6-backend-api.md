# Task 5+6 — CBR API Integration & Settings API

## Agent: Backend API Developer

## Work Completed

### Part 1: CBR Currency API (`/api/currency/route.ts`)

Created a new API route at `/src/app/api/currency/route.ts` that:

1. **GET handler** fetches exchange rates from CBR (Central Bank of Russia)
   - URL: `https://www.cbr.ru/currency_base/daily`
   - Parses HTML table using regex (no cheerio dependency)
   - Two-pass parsing: strict regex first, then lenient `<td>` extraction fallback
   - Extracts rates for 13 currencies: USD, EUR, CNY, GBP, CHF, JPY, KRW, TRY, KZT, BYN, GEL, AED, INR
   - Rate per unit = Value / Nominal (e.g., if nominal=1000 KRW, rate=value/1000)
   - 4 decimal precision on rates

2. **Caching in database** (CurrencyRate Prisma model)
   - Checks DB cache first; if rates are < 1 hour old, returns cached data with `source: "cache"`
   - On fresh fetch: deletes all old rates, inserts new ones in a transaction
   - `fetchedAt` timestamp shared across all rates from the same fetch

3. **Error handling**
   - If CBR is unreachable: falls back to DB cache (even if stale)
   - If no cache either: returns `{ error: "Не удалось получить курсы валют", rates: [] }` with status 200
   - 15-second fetch timeout via AbortSignal
   - Try/catch at all levels — never crashes the app

4. **Response format**
   ```json
   {
     "rates": [{ "code": "USD", "rate": 92.5, "name": "Доллар США", "fetchedAt": "..." }],
     "source": "cbr" | "cache" | "none",
     "baseCurrency": "RUB"
   }
   ```

### Part 2: Settings & Backup API (added to `/api/data/route.ts`)

Added 7 new action handlers to the existing POST dispatcher:

1. **`getSettings`** — Returns all settings from Setting table as key-value object
2. **`setSetting`** — Upsert a single setting by key/value
3. **`getAllSettings`** — Alias for getSettings (same handler)
4. **`backupDatabase`** — Creates a full DB backup:
   - Dumps accounts, transactions, categories, budgets, goals, recurring, auth, settings as JSON
   - Stores in Backup table with backupVersion and backupDate metadata
   - Keeps only 5 most recent backups (deletes older ones)
   - Returns `{ success: true, backupId: "..." }`
5. **`getBackups`** — Lists all backups (id + createdAt only)
6. **`restoreBackup`** — Restores from a specific backup:
   - Reads backup JSON, clears current data via `clearAllUserData()`
   - Re-imports via `handleImportData()` for accounts/transactions/categories/budgets/goals/recurring
   - Restores auth record separately
   - Restores settings separately via upsert
7. **`checkIntegrity`** — Verifies DB is accessible (same as healthCheck)

## Files Modified
- **NEW**: `/src/app/api/currency/route.ts` (178 lines)
- **MODIFIED**: `/src/app/api/data/route.ts` (added ~170 lines of new handlers + switch cases)

## Lint Status
✅ `bun run lint` passes cleanly with zero errors
