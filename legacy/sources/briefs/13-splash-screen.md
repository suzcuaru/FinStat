---
Task ID: 13
Agent: splash-screen
Task: Create splash screen with 15s min, DB integrity check

Work Log:
- Read existing page.tsx to understand current loading screens (basic pulsing rectangles)
- Read API /api/data route to understand DB response structure (accounts, transactions, categories arrays)
- Read use-hydrated hook, auth-store, and finance-store to understand app initialization flow
- Created /src/components/finance/splash/splash-screen.tsx with full SplashScreen component
- Updated /src/app/page.tsx to replace basic loading screens with SplashScreen integration
- Fixed lint warning (unused eslint-disable directive) by using errorRef instead of reading stage in animation loop
- Verified lint passes cleanly with 0 errors/warnings
- Verified dev server compiles successfully

Stage Summary:
- SplashScreen component created with 4 timed stages (Инициализация, Проверка базы данных, Загрузка данных, Подготовка интерфейса)
- DB integrity check at Stage 2: fetches /api/data, validates JSON, checks accounts/transactions/categories arrays exist
- Error state with amber warning, details, and "Продолжить" button when DB check fails
- Minimum 15-second display enforced via requestAnimationFrame timer + canDismiss flag
- Auto-dismisses when both appReady (hydrated && !isLoading) and canDismiss (15s elapsed) are true
- Splash only shows once per session (splashComplete state), not on tab switches
- Visual design: dark gradient background, animated logo with glow, letter-by-letter "FinFlow" text (Fin=white, Flow=primary), thin progress bar with percentage, AnimatePresence for stage transitions
- page.tsx simplified: removed if(!hydrated) and if(isLoading) loading skeletons, replaced with single splash screen guard

Files Created:
- /src/components/finance/splash/splash-screen.tsx

Files Modified:
- /src/app/page.tsx
