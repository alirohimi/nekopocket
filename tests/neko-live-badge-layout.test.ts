// @vitest-environment happy-dom
import { act, createElement, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { FloatingAgent } from '../src/components/FloatingAgent';

vi.mock('../src/views/CoachView', () => ({
  CoachView: ({ onPresenceChange }: {onPresenceChange: (status: 'live') => void}) => {
    useEffect(() => { onPresenceChange('live'); }, [onPresenceChange]);
    return null;
  },
}));

it('keeps Live chat above Ask Neko inside one bubble, with verified status only after success', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  try {
    await act(async () => root.render(createElement(FloatingAgent, {onCapture: vi.fn()})));
    const launcher = host.querySelector<HTMLButtonElement>('button.agent-launcher')!;
    const before = launcher.querySelector('.agent-launcher-live');
    expect(before?.textContent?.trim()).toBe('Live chat');
    expect(before?.parentElement?.classList.contains('agent-launcher-label')).toBe(true);
    expect(before?.nextElementSibling?.textContent).toBe('Ask Neko');
    expect(launcher.textContent).not.toContain('Chat anytime');
    expect(before?.hasAttribute('data-verified')).toBe(false);
    expect(before?.querySelector('.agent-ai-dot')).toBeNull();
    await act(async () => launcher.click());
    const badge = launcher.querySelector('.agent-launcher-live');
    expect(badge?.textContent?.trim()).toBe('Live chat');
    expect(badge?.hasAttribute('data-verified')).toBe(true);
    expect(badge?.querySelector('.agent-ai-dot')).not.toBeNull();
    expect(badge?.parentElement?.parentElement).toBe(launcher);
    expect(badge?.nextElementSibling?.textContent).toBe('Ask Neko');
    expect(launcher.querySelector('strong')?.textContent).toBe('Ask Neko');
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});
