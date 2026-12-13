# Sign-out in the Topbar Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move sign-out out of Settings and into the app's always-visible topbar action row, behind a two-tap confirmation.

**Architecture:** A new `SignOutButton` component sits in `.topbar-actions` beside the existing lock button and reuses the codebase's two-tap arm/confirm idiom (`DelButton`). The Settings entry point is deleted, not duplicated. The button renders only for a signed-in cloud session, so local-only mode keeps today's header.

**Tech Stack:** React 18.3, TypeScript 5.8, Vite 6.3, Vitest 3.0 (`environment: 'node'`).

**Spec:** `docs/superpowers/specs/2026-12-13-signout-in-topbar-design.md`

## Global Constraints

- No new dependencies (zero-cost project). No changes to `src/auth/AuthProvider.tsx` or `src/components/DelButton.tsx`.
- Vitest only collects `tests/**/*.test.ts` — **no `.tsx` test files**; build JSX with `createElement`.
- Tests run in `environment: 'node'`. Do not mount React with `createRoot` (per `tests/components.test.ts`, a second React-mount file crashes this host).
- UI copy is exactly: idle `Sign out`, armed `Tap again`, armed `aria-label` `Confirm: sign out`.
- Commit only the paths listed in each task. The worktree has unrelated untracked files (`AGENTS.md`, `.clinerules/`, `.superpowers/`, the spec) — never `git add -A`.

## Review Focus

- **Signed-out or cloud-off session must not show the button.** Expectation: a user in local-only mode sees the header exactly as it is today. Pinned by the gating assertions in Task 2.
- **Armed state must not outlive 2.5s.** Expectation: a user who taps once by mistake finds the button back to `Sign out` after 2.5s. No DOM harness exists on this host, so this is pinned by the manual check in Task 4 Step 3, plus the effect cleanup in Task 1.
- **A rapid double-tap must sign out once, not twice.** Expectation: `onSignOut` fires at most once per arming. Pinned in code by disarming before calling `onSignOut` (Task 1 Step 3); no automated test possible without a DOM.
- **The label must not push the topbar over 360px.** Expectation: on a phone the button is a 36px square. Pinned by the media-query assertion in Task 3.
- **Settings must not keep a second sign-out.** Expectation: one place to sign out. Pinned by the absence assertion in Task 2.

---

### Task 1: `IExit` icon and `SignOutButton` component

**Files:**
- Modify: `src/icons.tsx` (append after `ILock`, ends line 159)
- Create: `src/components/SignOutButton.tsx`
- Test: `tests/signout-button.test.ts`

**Interfaces:**
- Consumes: `P` = `{ size?: number; className?: string; strokeWidth?: number }` and the `S` wrapper already in `src/icons.tsx`.
- Produces: `IExit = (p: P) => JSX.Element`; `SignOutButton({ onSignOut }: { onSignOut: () => void }): JSX.Element` whose root button carries class `signoutbtn`, modifier `armed` when armed, and a label span with class `so-label`.

- [ ] **Step 1: Write the failing test**

`tests/signout-button.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { SignOutButton } from '../src/components/SignOutButton';

const render = () =>
  renderToStaticMarkup(createElement(SignOutButton, { onSignOut: () => {} }));

describe('SignOutButton', () => {
  it('renders an unarmed, labelled sign-out button', () => {
    const html = render();
    expect(html).toContain('type="button"');
    expect(html).toContain('class="signoutbtn"');
    expect(html).toContain('aria-label="Sign out"');
    expect(html).toContain('title="Sign out"');
    expect(html).toContain('so-label');
    expect(html).toContain('>Sign out<');
    expect(html).not.toContain('armed');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/signout-button.test.ts`
Expected: FAIL — cannot resolve `../src/components/SignOutButton`.

- [ ] **Step 3: Implement the icon and the component**

In `src/icons.tsx`, add after `ILock`:

```tsx
export const IExit = (p: P) => (
  <S {...p}>
    <path d="M14 5.5H7.5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2H14" />
    <path d="M17 12H10" />
    <path d="M14.5 9.5 17 12l-2.5 2.5" />
  </S>
);
```

`src/components/SignOutButton.tsx` — same arm/confirm shape as `DelButton` (2.5s window), with a header-specific class and an icon + label. Disarm before firing so a double-tap cannot call `onSignOut` twice:

```tsx
import { useEffect, useRef, useState } from 'react';
import { IExit } from '../icons';

export function SignOutButton({ onSignOut }: { onSignOut: () => void }) {
  const [armed, setArmed] = useState(false);
  const timer = useRef<number>(0);

  useEffect(() => {
    if (!armed) return;
    timer.current = window.setTimeout(() => setArmed(false), 2500);
    return () => window.clearTimeout(timer.current);
  }, [armed]);

  return (
    <button
      type="button"
      className={`signoutbtn${armed ? ' armed' : ''}`}
      title={armed ? 'Tap again' : 'Sign out'}
      aria-label={armed ? 'Confirm: sign out' : 'Sign out'}
      onClick={() => {
        if (!armed) { setArmed(true); return; }
        setArmed(false);
        onSignOut();
      }}
    >
      <IExit size={16} />
      <span className="so-label">{armed ? 'Tap again' : 'Sign out'}</span>
    </button>
  );
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/signout-button.test.ts`
Expected: PASS, 1 test.

- [ ] **Step 5: Commit**

```bash
git add src/icons.tsx src/components/SignOutButton.tsx tests/signout-button.test.ts
git commit -m "feat(topbar): add two-tap SignOutButton and exit icon"
```

---

### Task 2: Mount in the topbar, remove the Settings entry point

**Files:**
- Modify: `src/App.tsx:1-30` (imports), `src/App.tsx:144-152` (inside `.topbar-actions`)
- Modify: `src/views/SettingsView.tsx:408-410`
- Test: `tests/signout-entry-points.test.ts`

**Interfaces:**
- Consumes: `SignOutButton` from Task 1; `auth.signOut(): Promise<void>` and `auth.user` / `auth.cloudAvailable` from `useAuthStore()` (already in `Shell`).
- Produces: nothing new for later tasks.

- [ ] **Step 1: Write the failing test**

`tests/signout-entry-points.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(new URL(import.meta.url)));
const appSrc = readFileSync(join(here, '..', 'src', 'App.tsx'), 'utf8');
const settingsSrc = readFileSync(join(here, '..', 'src', 'views', 'SettingsView.tsx'), 'utf8');

describe('sign-out entry points', () => {
  it('renders SignOutButton in the topbar, gated on a signed-in cloud session', () => {
    expect(appSrc).toContain('<SignOutButton');
    expect(appSrc).toContain('auth.cloudAvailable && auth.user');
  });

  it('leaves no second sign-out button in Settings', () => {
    expect(settingsSrc).not.toContain('void auth.signOut()');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/signout-entry-points.test.ts`
Expected: FAIL on both assertions (no `<SignOutButton>` in `App.tsx`; Settings still calls `void auth.signOut()`).

- [ ] **Step 3: Wire the shell and delete the Settings button**

In `src/App.tsx`, import the component with the other components:

```tsx
import { SignOutButton } from './components/SignOutButton';
```

Inside `.topbar-actions`, immediately after the lock button's `</button>` and before the closing `</div>`:

```tsx
{auth.cloudAvailable && auth.user && (
  <SignOutButton onSignOut={() => void auth.signOut()} />
)}
```

In `src/views/SettingsView.tsx`, delete these three lines (the whole button element) and leave the surrounding note and fragment untouched:

```tsx
<button className="btn ghost sm" style={{ marginTop: 8 }} onClick={() => void auth.signOut()}>
  Sign out
</button>
```

- [ ] **Step 4: Run tests and typecheck**

Run: `npx vitest run tests/signout-entry-points.test.ts`
Expected: PASS, 2 tests.

Run: `npx tsc -b`
Expected: no output, exit 0.

- [ ] **Step 5: Commit**

```bash
git add src/App.tsx src/views/SettingsView.tsx tests/signout-entry-points.test.ts
git commit -m "feat(topbar): mount sign-out, drop the Settings duplicate"
```

---

### Task 3: Header geometry and the armed danger state

**Files:**
- Modify: `src/theme.css` (insert after `.lockbtn:hover`, line 257)
- Test: `tests/signout-layout.test.ts`

**Interfaces:**
- Consumes: class names from Task 1 (`signoutbtn`, `armed`, `so-label`).
- Produces: nothing new.

- [ ] **Step 1: Write the failing test**

`tests/signout-layout.test.ts` — source guard in the style of `tests/investments-layout.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(new URL(import.meta.url)));
const themeSrc = readFileSync(join(here, '..', 'src', 'theme.css'), 'utf8');

describe('sign-out button layout', () => {
  it('uses the 36px header geometry with a danger state', () => {
    expect(themeSrc).toMatch(/\.signoutbtn \{[^}]*height: 36px/);
    expect(themeSrc).toContain('.signoutbtn.armed');
    expect(themeSrc).toMatch(/\.signoutbtn\.armed \{[^}]*--bad/);
  });

  it('hides the text label below 768px so the topbar cannot overflow', () => {
    expect(themeSrc).toMatch(
      /@media \(max-width: 767px\) \{[\s\S]{0,400}\.signoutbtn \{[^}]*width: 36px[\s\S]{0,200}\.so-label \{ display: none; \}/,
    );
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/signout-layout.test.ts`
Expected: FAIL — no `.signoutbtn` rule in `src/theme.css`.

- [ ] **Step 3: Add the CSS**

Insert directly after `.lockbtn:hover` in `src/theme.css`, in this order (the test's media-query regex depends on it):

```css
.signoutbtn {
  display: inline-flex; align-items: center; gap: 6px;
  height: 36px; padding: 0 10px;
  background: var(--card); border: 1px solid var(--line);
  color: var(--muted); cursor: pointer; border-radius: 10px;
  font: inherit; font-size: 12.5px; font-weight: 600;
  transition: color .15s, border-color .15s, background .15s;
}
.signoutbtn:hover { color: var(--text); border-color: var(--line-2); background: var(--bg-3); }
.signoutbtn.armed { color: #fff; background: var(--bad); border-color: var(--bad); }
@media (max-width: 767px) {
  .signoutbtn { width: 36px; padding: 0; justify-content: center; }
  .signoutbtn .so-label { display: none; }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/signout-layout.test.ts`
Expected: PASS, 2 tests.

- [ ] **Step 5: Commit**

```bash
git add src/theme.css tests/signout-layout.test.ts
git commit -m "style(topbar): header-sized sign-out button with armed state"
```

---

### Task 4: Whole-change verification

**Files:** none.

- [ ] **Step 1: Build**

Run: `npm run build`
Expected: `tsc -b` clean, vite build completes, `dist/` written.

- [ ] **Step 2: Full suite against the baseline**

Run: `npm test`
Expected: `1 failed | 449 passed (450)` — the failure is `tests/store-extended.test.ts` ("persists a per-user device handle…"), which is pre-existing at `main`. A different failing file means this change broke something.

- [ ] **Step 3: Manual check, signed in with cloud configured**

Run: `npm run dev`, sign in, then confirm: the button appears on all five tabs; the first tap turns it red and reads "Tap again"; it reverts to "Sign out" after ~2.5s; a second tap signs out immediately; at 360px viewport it is a square icon with no label and the header does not overflow. Then point `VITE_SUPABASE_URL`/`ANON_KEY` at nothing (local-only) and confirm the button is absent.

Report the actual result of each; do not claim a pass that was not observed.

## Self-Review

- **Spec coverage:** topbar placement (Task 2), 36px geometry + label hidden <768px (Task 3), two-tap idiom (Task 1), `IExit` icon (Task 1), Settings removal (Task 2), gated on `cloudAvailable && user` (Task 2), unverified-by-test items called out in Review Focus.
- **Type consistency:** `signoutbtn` / `armed` / `so-label` / `IExit` / `onSignOut` are spelled identically in Tasks 1–3 and their tests.
- **Gaps found and fixed:** the double-tap double-fire case (disarm before `onSignOut`) and the armed-state timer both lacked any pin, so they moved into Review Focus with their owning step named.
