# Task 2 — Modal/Dialog Visual Enhancement

## Summary
Updated all modal/dialog windows with enhanced backdrop dimming, glow border effects, and consistent sizing.

## Files Modified
1. `/home/z/my-project/src/app/globals.css` — Added `--primary-rgb` variable, enhanced overlay backdrop blur (6px→8px), added glow box-shadow to dialog/alert-dialog content
2. `/home/z/my-project/src/components/ui/dialog.tsx` — Removed `bg-black/50 backdrop-blur-sm` from DialogOverlay (CSS handles it now)
3. `/home/z/my-project/src/components/ui/alert-dialog.tsx` — Removed `bg-black/60` from AlertDialogOverlay (CSS handles it now)
4. `/home/z/my-project/src/components/finance/accounts/accounts-tab.tsx` — Changed `sm:max-w-md` → `sm:max-w-lg` (more fields with credit card params)
5. `/home/z/my-project/src/components/finance/recurring/recurring-tab.tsx` — Changed `max-w-md` → `sm:max-w-md` and `max-w-2xl` → `sm:max-w-2xl` (consistent responsive prefix)

## Key Changes
- **Backdrop**: blur(8px) + saturate(120%) + rgba(0,0,0,0.5/0.65)
- **Glow border**: `0 0 20px rgba(var(--primary-rgb), 0.1/0.15)` creates contour light effect
- **Primary RGB**: Light=16,185,129 / Dark=52,211,153 (emerald green matching app theme)
- **Sizing**: Simple forms=sm:max-w-md, Complex forms=sm:max-w-lg, Full views=sm:max-w-2xl

## Lint
- All modified files pass lint cleanly
- Pre-existing unrelated lint error in page.tsx
