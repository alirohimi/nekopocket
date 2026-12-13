# Sign-out in the topbar — design

Date: 2026-12-13 · Size: small change · Status: awaiting approval

## Intent and why

Sign out currently sits at the bottom of Settings → "Account & Sync", so ending a
session means: open Settings, scroll, tap. The owner wants it in the app's
action cluster, reachable from any tab — "the menu" in their words is the
topbar's always-present action row (theme toggle + lock).

## Goals

- Sign out is reachable in one tap from any tab, on desktop and mobile.
- An accidental tap cannot end a session (sign-out discards the vault key).
- One source of truth: the Settings button goes away, not duplicated.

## Non-goals

- No new dropdown / overflow menu, and no changes to the theme toggle or lock button.
- No change to `AuthProvider.signOut()` behaviour, or to the rest of the Settings
  "Account & Sync" card (email, sync status, ciphertext note).
- No redesign of the mobile bottom tabbar (navigation, not actions).

## Approaches

| # | Approach | Trade-off | Verdict |
|---|----------|-----------|---------|
| A | Third button in `.topbar-actions`, next to Lock | Matches how Lock already works; costs ~36–90px of header width; needs armour against mis-taps | **Picked** |
| B | Single `⋮` overflow menu holding theme, lock, sign out | Tidier bar, but makes Lock two taps — it is deliberately one-tap | Rejected |
| C | Keep Settings button, add a header shortcut | Two entry points drift apart; owner said *move* | Rejected |

## Design

**New component `src/components/SignOutButton.tsx`** — a header-sized sibling of
`DelButton`, same two-tap arm/confirm idiom (first tap arms for 2.5s, second tap
signs out), because that is already this codebase's answer to destructive
actions. It does not mount a modal and does not use native `confirm()`.

- 36×36 square, mirroring `.lockbtn`; at ≥768px it also shows a "Sign out" label,
  below that it is icon-only (the topbar is brand + theme + lock on mobile and a
  label would overflow a 360px viewport).
- Armed state: `.bad` background, white icon, label swaps to "Tap again", and
  `aria-label` becomes `Confirm: sign out`. The label text is what changes, so
  the button never moves under the finger.

**New icon `IExit` in `src/icons.tsx`** — door-with-arrow, drawn in the same
inline-SVG style as `ILock`/`IUser`.

**`src/App.tsx`** — render `<SignOutButton onSignOut={() => void auth.signOut()} />`
inside `.topbar-actions`, after the lock button, only when
`auth.cloudAvailable && auth.user` (the same condition that gates today's
Settings button). In local-only mode the header is unchanged.

**`src/views/SettingsView.tsx`** — delete the `Sign out` button and its
`marginTop: 8` wrapper. Keep the signed-in rows, the email/ciphertext note, and
the not-signed-in copy as they are.

**`src/theme.css`** — `.signoutbtn` next to `.lockbtn` (shared geometry, `--muted`
idle, `--bad` when armed), plus a `@media (max-width: 767px)` rule hiding
`.signoutbtn .so-label`.

## Left to the builder

- Exact icon geometry; the 768px breakpoint (chosen to match `.topnav`) if a
  different one suits the label better; the armed label's wording.

## Verification

- `npm run build` (tsc + vite) passes.
- `npm test` matches the recorded baseline (1 failed / 449 passed; the known
  `store-extended` localStorage failure).
- Manual, signed in with cloud configured: button visible on all five tabs;
  one tap arms it and it reverts after 2.5s; second tap signs out; absent when
  cloud is not configured; no overflow at 360px width.
