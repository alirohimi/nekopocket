// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { PublicReportDemo } from '../src/demo/PublicReportDemo';

it('renders a read-only report, and changes to a different signed reconciliation when switching months', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const network = vi.spyOn(globalThis, 'fetch');
  const storage = vi.spyOn(Storage.prototype, 'setItem');
  const el = document.createElement('div');
  const root = createRoot(el);
  try {
    await act(async () => root.render(createElement(PublicReportDemo)));
    expect(el.querySelector('h1')?.textContent).toBe('Why did my balance change?');
    expect(el.textContent).toContain('Synthetic data');
    let report = el.querySelector('[aria-label="Monthly investment report"]')!;
    expect(report.textContent).toContain('November 2026');
    expect(report.textContent?.replace(/\s/g, '')).toMatch(/Unexplaineddifference.*25\.00/);
    expect(report.textContent).toContain('not classified as a return or a fee');
    const picker = el.querySelector('select')!;
    expect(picker.labels?.[0]?.textContent).toContain('Statement month');
    await act(async () => {
      picker.value = '2026-10';
      picker.dispatchEvent(new Event('change', { bubbles: true }));
    });
    report = el.querySelector('[aria-label="Monthly investment report"]')!;
    expect(report.textContent).toContain('October 2026');
    const rows = [...report.querySelectorAll('dt')];
    expect(rows.find(row => row.textContent === 'Unexplained difference')?.nextElementSibling?.textContent).toContain('0.00');
    expect(report.textContent).not.toContain('not classified as a return or a fee');
    expect(el.querySelector('form, input')).toBeNull();
    expect(network).not.toHaveBeenCalled();
    expect(storage).not.toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
    network.mockRestore();
    storage.mockRestore();
    vi.unstubAllGlobals();
  }
});

it('offers an isolated sample from both cloud and local entry gates', () => {
  for (const path of ['src/views/AccountGate.tsx','src/views/VaultGate.tsx']) {
    expect(readFileSync(path,'utf8')).toContain('<ReportDemoLink');
  }
  const demo = readFileSync('report-demo/index.html','utf8');
  expect(demo).toContain('/src/demo/main.tsx');
  expect(demo).not.toContain('/src/main.tsx');
});
