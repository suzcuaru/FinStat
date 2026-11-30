# Task 8+9 — Backup System & Settings Migration

## Summary
Implemented the complete backup system UI, settings storage migration from localStorage to database, auto-backup on page close, and integrity check recovery dialog in the splash screen.

## Files Modified
1. **`/home/z/my-project/src/lib/finance/settings-utils.ts`** (NEW) — Settings utility with DB read/write, localStorage migration
2. **`/home/z/my-project/src/components/finance/settings/settings-tab.tsx`** — Backup section UI, restore confirmation dialog, DB settings persistence
3. **`/home/z/my-project/src/app/page.tsx`** — Auto-backup on beforeunload, settings migration on startup, integrity recovery dialog

## Key Changes
- Backup list UI with create/restore/delete functionality
- AlertDialog for restore confirmation with date display
- Settings migration from localStorage to DB (one-time, with flag)
- Auto-backup via `navigator.sendBeacon` on page close
- Splash screen recovery dialog with 3 options (restore backup, auto-fix, close)
- All settings changes now persist to both localStorage and DB

## Lint Status
- All files pass `bun run lint` with zero errors and zero warnings
