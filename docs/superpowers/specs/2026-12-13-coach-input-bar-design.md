# Coach — Chat Field Resize — Design Doc

Date: 2026-12-13 · Status: approved by user (option C) · Size: small change (single component)

## Intent & why

The Coach tab currently uses a floating `.gem-composer` container (780×114px) with a 44px tall textarea. The user states the chat field is "too small compare to the text itself so it's look terrible" — meaning the input area is visually undersized relative to the text it should contain.

## Goals

- Replace the floating composer with a full-width, tall, responsive input bar at the bottom of the message column (replacing the current floating `.gem-composer`).
- Make the textarea taller (80-100px) and wider (full width of message column) so text appears more natural.
- Match the visual language of claude.ai web (rounded, full-width input with proper spacing).
- Maintain all existing functionality (attach, send, image tools) while improving visual proportion.

## Non-goals / anti-goals

- No change to message display, thread list, or sidebar behavior.
- No redesign of the message composition tools (attach, send, image selection).
- No change to mobile layout beyond what's needed for responsive input field.

## Constraints (from codebase)

- `.gem-col` message column has `max-width: 780px` on desktop (≥900px) and full width on mobile (<900px).
- `.gem-composer` currently floats with gradient fade; must be removed.
- `.gem-textarea` currently has `max-height: 160px` and `rows={1}` — need to remove these constraints.
- Must preserve keyboard send behavior (Enter = send).

## The parts of the how (as implemented)

1. **Remove floating composer**: `.gem-composer` (and its gradient fade) removed; the form now uses class `gem-form`.
2. **Add full-width input bar**: New `.gem-input-bar` spans the message column width (max-width 780px below 900px, full width at ≥900px), containing a `.gem-textarea-row` and a `.gem-input-bar-actions` group.
3. **Enlarge textarea**: `.gem-textarea` gets `min-height: 80px`, `max-height: 180px`, `border`/`border-radius: 10px`, `padding: 10px 12px`; the existing auto-grow effect (≤160px) is preserved.
4. **Integrate send button**: The image-attach tool and send button moved into `.gem-input-bar-actions` (aligned to the textarea's bottom); send button is 44px, `border-radius: 12px`.
5. **Preserve tools**: Image attach (file input + tool button) and send are preserved; `.gem-composer-bar` / `.gem-composer-tools` are hidden (no longer used).

## What's left to the builder

- Modify `src/views/CoachView.tsx` and `src/theme.css`.
- Adjust the composer geometry to match claude.ai web's visual proportions.
- Verify responsive behavior at mobile breakpoints (<900px).

## Approval

This design is approved by the user for option C (chat field resize only) and will proceed once the plan is executed.