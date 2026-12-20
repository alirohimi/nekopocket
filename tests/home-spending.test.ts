import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { currentMonthSpending } from '../src/insights/expenses';

const at = (year: number, month: number, day: number) => new Date(year, month - 1, day, 12).getTime();
const row = (timestamp: number, baseAmount: number, category = 'Food') => ({
  timestamp, baseAmount, category,
}) as Parameters<typeof currentMonthSpending>[0][number];

describe('Home spending card', () => {
  it('does not project this month from last-month-only spend', () => {
    expect(currentMonthSpending([row(at(2026, 11, 30), 2_946)], at(2026, 12, 20)))
      .toMatchObject({ total: 0, dailyPace: 0, projected: 0 });
  });

  it('uses the same month for total and projection, excluding future items and income', () => {
    const now = at(2028, 2, 10);
    expect(currentMonthSpending([
      row(at(2028, 1, 31), 500), row(at(2028, 2, 1), 80), row(now, 20),
      row(now, 1000, 'Income'), row(at(2028, 2, 11), 25), row(now, Infinity),
    ], now)).toMatchObject({ total: 100, dailyPace: 10, projected: 290 });
  });

  it('keeps the spending card at its own height when net-worth details expand', () => {
    const css = readFileSync(new URL('../src/theme.css', import.meta.url), 'utf8');
    expect(css).toMatch(/\.home-summary\s*\{[^}]*align-items:\s*flex-start/);
  });
});
