# Expenses breakdown stacking + Coach chat input field resize (omniflow-web)
Status: DITUNDA · Service: omniflow-web · Diperbarui: 2026-12-14

## Sedang dikerjakan
(none — code complete, not yet committed/pushed/deployed)

## Status terakhir (apa yang sudah terbukti / sudah deploy)
- `src/views/ExpensesView.tsx`: wrapper `.grid-2` + inner `minWidth: 0` div removed; capture card and SpendingBreakdown now stack full-width; breakdown wrapped in `<div className="card">`. Order preserved (breakdown before History; sort row between). Verified: two `.card`s full width (1192px at 1440×900), y=211 (capture) and y=801 (breakdown).
- `src/views/CoachView.tsx` + `src/theme.css`: floating `.gem-composer` replaced with `.gem-input-bar` (full width of message column); textarea `min-height: 80px` (auto-grows to 160px max); image-attach tool + send button moved to `.gem-input-bar-actions` (send 44px, radius 12px).
- Design docs: `docs/superpowers/specs/2026-12-13-expenses-spending-breakdown-below-design.md`, `docs/superpowers/specs/2026-12-13-coach-input-bar-design.md`.
- CHANGELOG_FIXES.md: Fix #4 (Expenses) and Fix #5 (Coach) added at top.
- `npm run build` passes; `npm test` matches baseline invariant (1 failed | 482 passed (483); the single failure is pre-existing `tests/store-extended.test.ts` "persists a per-user device handle…" due to localStorage undefined in node env).

## Keputusan penting
- Expenses: option A (breakdown goes below the capture card, full width), per user.
- Coach: option C (only the chat field is restyled; whole-screen Claude match was rejected). claude.ai was unreachable (login wall/403), so the design follows the user's description: field too small vs. the text.
- `src/domain/types.ts` and `src/store/store.tsx` have an in-flight edit removing `'freellmapi'` from the `LLMProvider` union; left untouched (user-owned work, appears incomplete but build passes).

## Langkah berikutnya
1. Commit and push; run /ship (or land-and-deploy) to deploy to Cloudflare Pages.
2. Verify on the deployed origin: Expenses page (capture card above, Spending Breakdown full-width below, order preserved) and Coach tab (input bar full width of the message column, textarea 80–160px tall, send button 44px top-aligned right).

## Jangan lakukan (jebakan yang ditemukan)
- Don't re-add the `.grid-2` two-column split for the expenses capture/breakdown; pinned tests (`tests/expenses-breakdown.test.ts`, `tests/expenses-layout.test.ts`) constrain order (breakdown JSX before History section-title; sort row between breakdown and History).
- Don't touch user in-flight changes in `src/ai/categorize.ts`, `src/ai/resolveLlm.ts`, `src/views/SettingsView.tsx`, `src/domain/types.ts`, `src/store/store.tsx`.
- Don't run destructive DB commands without explicit permission (see AGENTS.md rules).
- For visual QA use the gstack browse CLI (`$HOME/.claude/skills/gstack/browse/dist/browse`) with screenshots to /tmp; the in-app browser screenshot export path fails with EACCES on `~/.cache/opencode/browser-exports`.
- Local-only shadow copy on :5199 (no Supabase stack here); the vault is in-memory, so recreate it per browser session.
