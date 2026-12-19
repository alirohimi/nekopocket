// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { AreaChart } from '../src/components/AreaChart';

const D = 86_400_000;
const t = Date.UTC(2026, 11, 19);
const fmt = (n: number) => `MYR ${n}`;
const fmtDate = (n: number) => new Date(n).toISOString().slice(0, 10);

async function render(points: { at: number; value: number }[], check: (el: HTMLElement, select: (label: string) => Promise<void>) => Promise<void>) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const el = document.body.appendChild(document.createElement('div'));
  const root = createRoot(el);
  try {
    await act(async () => root.render(createElement(AreaChart, { points, fmt, fmtDate, showRangeChange: true })));
    await check(el, async label => {
      const b = [...el.querySelectorAll<HTMLButtonElement>('button[role="tab"]')].find(x => x.textContent === label);
      expect(b).toBeDefined();
      await act(async () => b!.click());
    });
  } finally {
    await act(async () => root.unmount());
    el.remove();
    vi.unstubAllGlobals();
  }
}

const value = (el: HTMLElement) => el.querySelector('.area-period-change')?.textContent;

it('uses the same visible endpoints for the period change and chart, without changing the latest balance', async () => {
  await render([
    { at: t - 150 * D, value: 850 }, { at: t - 60 * D, value: 980 },
    { at: t - 20 * D, value: 1100 }, { at: t - 3 * D, value: 1150 }, { at: t, value: 1130 },
  ], async (el, select) => {
    expect(value(el)).toContain('−MYR 20');
    await select('30d');
    expect(value(el)).toContain('+MYR 30');
    await select('90d');
    expect(value(el)).toContain('+MYR 150');
    await select('All');
    expect(value(el)).toContain('+MYR 280');
    expect(el.querySelector('.area-now-val')?.textContent).toBe('MYR 1130');
  });
});

it('never shows a made-up change for one snapshot and keeps the wider period selectable', async () => {
  await render([{ at: t - 60 * D, value: 0 }, { at: t, value: 1200 }], async (el, select) => {
    await select('7d');
    expect(value(el)).toContain('Not enough snapshots');
    expect(el.querySelector('svg.area-svg')).toBeNull();
    await select('All');
    expect(value(el)).toContain('+MYR 1200');
    expect(value(el)).not.toContain('%');
  });
});
