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
const launch = () => button('Open NekoPocket Agent');
const panel = () => mount.querySelector<HTMLDialogElement>('dialog[aria-label="NekoPocket Agent"]');
const click = async (el: HTMLElement | undefined) => {
  expect(el).toBeDefined();
  await act(async () => el!.click());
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
  await click(button('Start session'));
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
  await click(button('Start session'));
  const brand = mount.querySelector('.topbar-brand');
  expect(brand?.querySelector('.topbar-brand-mark img')?.getAttribute('alt')).toBe('');
  expect(brand?.querySelector('h1')?.textContent).toBe('NekoPocket');
  expect(brand?.querySelector('[role="status"]')?.textContent).toContain('Temporary session');
});
