# Task 3: Rename AI to FinClaw and add app management tools

## Agent: finclaw-rename

## Work Summary

Renamed the AI assistant from "FinFlow AI" / "ИИ-Ассистент" to "FinClaw" and added 4 app management tools.

## Changes Made

### 1. `/src/app/api/ai-chat/route.ts`
- Changed SYSTEM_PROMPT from "FinFlow AI" to "FinClaw — the AI assistant built into the FinFlow personal finance app"
- Added capabilities: "Navigate the app, add transactions quickly, and toggle the theme" and "Manage the FinFlow app on behalf of the user"
- Added 4 new tools to AI_TOOLS: `navigate_to_tab`, `add_transaction_quick`, `toggle_theme`, `get_app_status`

### 2. `/src/app/api/ai-tools/route.ts`
- Added `navigateToTab()` handler: validates tab, returns `{ action: 'navigate', tab }`
- Added `addTransactionQuick()` handler: returns `{ action: 'add_transaction', type, amount, description, categoryId }`
- Added `toggleTheme()` handler: returns `{ action: 'toggle_theme' }`
- Added `getAppStatus()` handler: returns `{ version: '1.0.0', theme: 'unknown', tabs: [...] }`
- Registered all 4 in TOOL_HANDLERS map

### 3. `/src/components/finance/ai/ai-tab.tsx`
- Changed greeting: "Привет! 👋" → "Привет! Я FinClaw 🐾"
- Changed description to mention FinClaw and app management capabilities
- Changed compress suggestion to say "FinClaw рекомендует"
- Changed PDF export title and assistant label to FinClaw
- Added `useTheme()` hook at component level
- Added tool action handling after tool results:
  - `navigate` → dispatches `finflow-navigate` custom event
  - `add_transaction` → calls `useFinanceStore.getState().addTransaction()` with first account
  - `toggle_theme` → toggles dark/light via `setTheme()`

### 4. `/src/components/finance/layout/app-layout.tsx`
- Changed AI nav item label from 'ИИ' to 'FinClaw'
- Changed badge from 'AI' to '🐾'
- Changed TAB_TITLES `ai` from 'ИИ-Ассистент' to 'FinClaw'

## Verification
- Lint passes with no errors
- Dev server compiles successfully
- AI chat endpoints respond correctly (POST /api/ai-chat 200, POST /api/ai-tools 200)
