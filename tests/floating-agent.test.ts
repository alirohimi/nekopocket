// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import App from '../src/App';

let mount: HTMLDivElement;
let root: Root;
const button = (label: string) => [...mount.querySelectorAll('button')].find(
  (control) => (control.getAttribute('aria-label') || control.textContent?.trim()) === label,
);
const launch = () => button('Ask Neko: open NekoPocket Agent');
const panel = () => mount.querySelector<HTMLDialogElement>('dialog[aria-label="NekoPocket Agent"]');
const click = async (el: HTMLElement | undefined) => {
  expect(el).toBeDefined();
  await act(async () => el!.click());
};

const startSession = async () => {
  await click(button('Start session'));
  // The vault initializes through async storage; wait for the unlocked shell.
  for (let attempt = 0; attempt < 100 && !launch(); attempt++) {
    await act(async () => new Promise(resolve => setTimeout(resolve, 10)));
  }
  expect(launch()).toBeDefined();
};

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', async () => new Response(null, { status: 503 }));
  window.history.replaceState({}, '', '/');
  mount = document.body.appendChild(document.createElement('div'));
  root = createRoot(mount);
  await act(async () => root.render(createElement(App)));
});
afterEach(async () => {
  await act(async () => root.unmount());
  mount.remove();
  vi.unstubAllGlobals();
});

it('only exposes the launcher after the vault is open, and opens the existing Agent without leaving the page', async () => {
  expect(launch()).toBeUndefined();
  await startSession();
  expect(launch()?.querySelector('img')?.getAttribute('src')).toMatch(/nekopocket-chat-cat\.svg$/);
  expect(launch()?.querySelector('img')?.getAttribute('alt')).toBe('');
  await click(button('More'));
  expect(window.location.search).toBe('?page=more');
  await click(launch());
  expect(panel()?.open).toBe(true);
  expect(panel()?.querySelector('textarea')).not.toBeNull();
  expect(window.location.search).toBe('?page=more');
  await click(button('Close NekoPocket Agent'));
  expect(panel()?.open).toBe(false);
  expect(document.activeElement).toBe(launch());
  const draft = panel()!.querySelector('textarea')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(draft, 'Synthetic lunch RM18.50');
    draft.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await click(button('Activity'));
  await click(launch());
  expect(panel()?.querySelector('textarea')?.value).toBe('Synthetic lunch RM18.50');
  expect(window.location.search).toBe('?page=expenses');
});

it('keeps the app name and status readable as one labelled brand block', async () => {
  await startSession();
  const brand = mount.querySelector('.topbar-brand');
  expect(brand?.querySelector('.topbar-brand-mark img')?.getAttribute('alt')).toBe('');
  expect(brand?.querySelector('h1')?.textContent).toBe('NekoPocket');
  expect(brand?.querySelector('[role="status"]')?.textContent).toContain('Temporary session');
});

it('expands the same draft and offers both capture actions without a duplicate Coach row', async () => {
  await startSession();
  await click(button('More'));
  expect(mount.querySelector('.more')?.textContent).not.toContain('Coach');
  expect(mount.querySelector('.more')?.textContent).toContain('Settings');
  expect(launch()?.textContent).toContain('Live chat');
  expect(launch()?.textContent).not.toContain('Chat anytime');
  await click(launch());
  const textarea = panel()!.querySelector('textarea')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(textarea, 'Keep this draft');
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await click(button('Expand chat'));
  expect(panel()?.classList.contains('expanded')).toBe(true);
  expect(panel()?.querySelector('textarea')).toBe(textarea);
  expect(textarea.value).toBe('Keep this draft');
  expect(window.location.search).toBe('?page=more');
  await click(button('Collapse chat'));
  expect(panel()?.classList.contains('expanded')).toBe(false);

  await click(button('Scan receipt'));
  expect(panel()?.open).toBe(false);
  expect(window.location.search).toBe('?page=expenses');
  expect(mount.querySelector('main')?.textContent).toContain('Scan a receipt or payment screenshot');
  expect(document.activeElement).toBe(mount.querySelector('[data-receipt-picker]'));

  await click(launch());
  expect(panel()?.querySelector('textarea')?.value).toBe('Keep this draft');
  await click(button('Log expense'));
  expect(panel()?.open).toBe(false);
  expect(window.location.search).toBe('?page=expenses');
  const amount = mount.querySelector('main input[type="number"]');
  expect(amount?.closest('[hidden]')).toBeNull();
  expect(document.activeElement).toBe(amount);
  expect(mount.querySelector('main')?.textContent).toContain('Save expense');
});

it('exposes a keyboard-scrollable chat feed and keeps the composer separate', async () => {
  await startSession();
  await click(launch());
  const feed = panel()?.querySelector<HTMLElement>('[role="region"][aria-label="Chat messages"]');
  expect(feed?.tabIndex).toBe(0);
  const composer = panel()?.querySelector('.gem-bottom textarea');
  expect(composer).not.toBeNull();
  expect(feed?.contains(composer ?? null)).toBe(false);
});

it('updates the panel bounds when the mobile visual viewport shrinks', async () => {
  const viewport = Object.assign(new EventTarget(), { height: 740, offsetTop: 0 });
  vi.stubGlobal('visualViewport', viewport);
  vi.stubGlobal('innerHeight', 740);
  await startSession();
  await click(launch());
  expect(panel()?.style.getPropertyValue('--agent-visible-height')).toBe('740px');
  viewport.height = 435;
  viewport.offsetTop = 24;
  await act(async () => viewport.dispatchEvent(new Event('resize')));
  expect(panel()?.style.getPropertyValue('--agent-visible-height')).toBe('435px');
  expect(panel()?.style.getPropertyValue('--agent-keyboard-inset')).toBe('281px');
});

it('places the recovery wrapper in the bounded dialog body instead of dropping it in an auto-height container', async () => {
  await startSession();
  await click(launch());
  const chat = panel()?.querySelector('.gem-shell');
  const body = panel()?.querySelector('.agent-dialog-body');
  expect(body?.parentElement).toBe(panel());
  expect(chat?.parentElement).toBe(body);
  expect(body?.contains(panel()?.querySelector('.gem-bottom textarea') ?? null)).toBe(true);
});

it('shows local chat honestly and updates availability as the network changes', async () => {
  const original = Object.getOwnPropertyDescriptor(navigator, 'onLine');
  let online = true;
  Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => online });
  try {
    await startSession();
    await click(launch());
    const status = () => panel()?.querySelector('[data-agent-status]')?.textContent;
    expect(status()).toBe('Basic mode');
    await act(async () => {
      online = false;
      window.dispatchEvent(new Event('offline'));
    });
    expect(status()).toBe('Offline');
    expect(launch()?.textContent).toContain('Offline');
    expect(launch()?.querySelector('.agent-launcher-live')?.hasAttribute('data-verified')).toBe(false);
    expect(panel()?.textContent).toContain('Offline · On-device answers still available');
    expect(panel()?.querySelector('textarea')?.disabled).toBe(false);
    await act(async () => {
      online = true;
      window.dispatchEvent(new Event('online'));
    });
    expect(status()).toBe('Basic mode');
  } finally {
    if (original) Object.defineProperty(navigator, 'onLine', original);
    else Reflect.deleteProperty(navigator, 'onLine');
  }
});
