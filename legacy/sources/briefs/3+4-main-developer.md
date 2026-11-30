# Task 3+4: AI Chat Fix + Visual Redesign

## Agent: Main Developer

## Summary
Fixed broken AI chat tool calling flow (chart creation) and redesigned the AI chat UI to match FinFlow's design language.

## Changes Made

### Backend: `/src/app/api/ai-chat/route.ts`
- Added `ToolCall`, `ToolCallFunction` interfaces
- Updated `ChatMessage` interface to support `tool` role, `tool_calls`, and `tool_call_id`
- Created `buildApiMessage()` helper that preserves tool-related fields
- Fixed POST handler to use `buildApiMessage` instead of stripping roles
- Fixed `callCustomProvider` to not duplicate system message (already added by POST handler)

### Frontend: `/src/components/finance/ai/ai-tab.tsx`
- Fixed tool calling flow: properly includes `tool_calls` in assistant message and `tool_call_id` in tool results
- Gradient accent line at header top
- Gradient bot avatar (from-primary to-primary/70 with shadow)
- Glassmorphism input area (`glass-card` class)
- Gradient send button when active
- Gradient chart card borders with CSS mask technique
- Polished ThinkingIndicator with pulsing glow
- Tag/chip suggested prompts with hover gradient
- Subtle timestamps (40% opacity)
- Animated message entrance
- Removed unused imports (Card, CardContent, ScrollArea)

## Verification
- `bun run lint` passes cleanly
- Dev server compiles without errors
