# Task 9: Fix AI Assistant Not Working

## Agent: ai-fix

## Investigation Summary

### Files Analyzed
- `/src/app/api/ai-chat/route.ts` - AI chat API endpoint
- `/src/app/api/ai-tools/route.ts` - AI tools API endpoint
- `/src/components/finance/ai/ai-tab.tsx` - Client-side AI chat component
- `/prisma/schema.prisma` - Database schema
- `/src/lib/db.ts` - Database client
- `/src/lib/finance/types.ts` - TypeScript types
- `/src/lib/finance/auth-store.ts` - Auth store (aiEnabled flag)
- `/src/components/finance/layout/app-layout.tsx` - Layout (AI tab visibility)
- `/node_modules/z-ai-web-dev-sdk/dist/index.js` - SDK source code
- `/node_modules/z-ai-web-dev-sdk/dist/index.d.ts` - SDK type definitions

### Findings
1. **API routes work correctly** - Both `/api/ai-chat` and `/api/ai-tools` return 200 with valid responses
2. **z-ai-web-dev-sdk works correctly** - `ZAI.create()` and `chat.completions.create()` work as expected
3. **Prisma/DB works correctly** - Schema matches types, queries execute successfully
4. **No runtime errors** in dev.log

### Critical Bug Found
The client's `sendMessage` function only handled ONE round of tool calls. The AI commonly makes multiple rounds:
- Round 1: Call `get_category_breakdown` to fetch data
- Round 2: Call `create_chart_data` to create a visualization
- Round 3: Return text response explaining the results

The original code sent tool results back to `/api/ai-chat` once, then took the response content. When the AI responded with MORE tool_calls in round 2, the client just extracted `content` (which was empty or just whitespace), resulting in an apparently broken AI assistant.

## Changes Made

### 1. `src/components/finance/ai/ai-tab.tsx`
- Rewrote `sendMessage` function to use a while-loop that handles recursive tool calls
- `MAX_TOOL_ROUNDS = 5` prevents infinite loops
- Conversation history accumulates across rounds
- Chart payload detection runs on every round
- App management actions execute after all rounds complete

### 2. `src/app/api/ai-chat/route.ts`
- Added better error logging in the fallback catch block (logs the error before falling back to built-in provider)

## Verification
- Full end-to-end test with 3-round flow confirmed working
- Chart data properly captured and rendered
- Lint passes with no errors
- Dev server compiles successfully
