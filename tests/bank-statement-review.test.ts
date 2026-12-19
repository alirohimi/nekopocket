// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import App from '../src/App';

// Device file reading is the boundary; parsing, review, vault and save are real.
vi.mock('../src/services', async (original) => ({
  ...await original<typeof import('../src/services')>(),
  extractPdfText: async () => [
    '03/09/26 TRANSFER TO OWN ACCOUNT 100.00- 900.00',
    '04/09/26 DUITNOW QR PAYMENT 12.50- 887.50',
    'Nasi Kandar Example',
    '05/09/26 DUITNOW TRANSFER 15.50- 872.00',
    'NUR SYNTHETIC',
  ].join('\n'),
}));

it('default-skips only explicit movements and supports override before manual import', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', async () => new Response(null, { status: 503 }));
  window.history.replaceState({}, '', '/');
  const mount = document.body.appendChild(document.createElement('div'));
  const root = createRoot(mount);

  const button = (label: string) => [...mount.querySelectorAll('button')].find((el) => el.textContent?.trim() === label);
  const click = async (el?: HTMLElement | null) => {
    expect(el).toBeDefined();
    await act(async () => el!.click());
  };

  try {
    await act(async () => root.render(createElement(App)));
    await click(button('Start session'));
    await click(button('Activity'));
    await click(button('Import statement'));

    const chooser = mount.querySelector<HTMLInputElement>('input[accept="application/pdf"]')!;
    Object.defineProperty(chooser, 'files', {
      value: [new File(['synthetic'], 'test.pdf', { type: 'application/pdf' })],
    });
    await act(async () => chooser.dispatchEvent(new Event('change', { bubbles: true })));

    const transfer = mount.querySelector<HTMLInputElement>('input[aria-label="Include TRANSFER TO OWN ACCOUNT"]')!;
    const qr = mount.querySelector<HTMLInputElement>('input[aria-label="Include Nasi Kandar Example"]')!;
    const uncertain = mount.querySelector<HTMLInputElement>('input[aria-label="Include NUR SYNTHETIC"]')!;
    expect(transfer.checked).toBe(false);
    expect(qr.checked).toBe(true);
    expect(uncertain.checked).toBe(true);
    expect(uncertain.closest('.item')?.textContent).toContain('Category unclear');
    expect(button('Import 2 expenses')).toBeDefined();

    await click(transfer);
    expect(transfer.checked).toBe(true);
    expect(button('Import 3 expenses')).toBeDefined();
    await click(transfer);
    expect(transfer.checked).toBe(false);
    await click(button('Import 2 expenses'));

    expect(mount.querySelector('input[aria-label="Include TRANSFER TO OWN ACCOUNT"]')).toBeNull();
    expect(mount.textContent).toContain('Nasi Kandar Example');
    expect(mount.textContent).toContain('NUR SYNTHETIC');
    expect(mount.textContent).not.toContain('TRANSFER TO OWN ACCOUNT');
  } finally {
    await act(async () => root.unmount());
    mount.remove();
    vi.unstubAllGlobals();
  }
});
