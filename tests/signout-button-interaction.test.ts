// ============================================================================
// SignOutButton — two-tap contract (review finding I-1).
//
// The guard that matters is not the markup but the click handler: sign-out
// discards the vault key, so it must fire once per arming and must not stay
// armed. Driven through React 18's real createRoot + act, following the
// happy-dom pattern in tests/error-boundary.test.ts.
// ============================================================================

// @vitest-environment happy-dom
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { createElement, act } from 'react';
import { createRoot } from 'react-dom/client';
import { SignOutButton } from '../src/components/SignOutButton';

function mount(onSignOut: () => void) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(createElement(SignOutButton, { onSignOut }));
  });
  const btn = container.querySelector('button') as HTMLButtonElement;
  const click = () =>
    act(() => {
      btn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    });
  return { btn, click };
}

describe('SignOutButton — two-tap contract', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  it('arms on the first tap without signing out', () => {
    const onSignOut = vi.fn();
    const { btn, click } = mount(onSignOut);

    click();

    expect(onSignOut).not.toHaveBeenCalled();
    expect(btn.getAttribute('aria-label')).toBe('Confirm: sign out');
    expect(btn.textContent).toContain('Tap again');
  });

  it('fires onSignOut exactly once for a rapid double tap', () => {
    const onSignOut = vi.fn();
    const { click } = mount(onSignOut);

    click();
    click();
    click();

    expect(onSignOut).toHaveBeenCalledTimes(1);
  });

  it('reverts to unarmed after 2.5s without signing out', () => {
    const onSignOut = vi.fn();
    const { btn, click } = mount(onSignOut);

    click();
    act(() => {
      vi.advanceTimersByTime(2600);
    });

    expect(btn.getAttribute('aria-label')).toBe('Sign out');
    expect(btn.textContent).toContain('Sign out');
    expect(onSignOut).not.toHaveBeenCalled();
  });
});
