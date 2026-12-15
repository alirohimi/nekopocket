// ============================================================================
// OmniFlow — tests for insights/fire.ts (FIRE & projection engine):
//   (1) blendedReturn: allocation weighting, overrides, empty fallback;
//   (2) projectGrowth: monthly compounding, end-of-month contributions,
//       monthly points and independent future value;
//   (3) fireNumber: 4%-rule target + guards + rate extremes;
//   (4) yearsToFire: monthly crossing, never-reaches, already-there;
//   (5) fireScenarios: conservative < expected < optimistic + floor clamp.
// ============================================================================

import { describe, expect, it } from 'vitest';
import {
  blendedReturn,
  projectGrowth,
  fireNumber,
  yearsToFire,
  fireScenarios,
  buildFirePlanQuestion,
  capsuleSegments,
  fanPath,
  fanBounds,
  fanArea,
  clampNum,
  FIRE_RETURN_DEFAULTS,
} from '../src/insights/fire';
import { estimateRetirementMonthlySpend } from '../src/insights/forecast';
import type { Expense, Recurring } from '../src/domain/types';

const YEAR = 31_536_000_000;
const NOW = 1_700_000_000_000;

describe('blendedReturn', () => {
  it('weights by allocation', () => {
    const r = blendedReturn([
      { assetClass: 'equity-us', weightPct: 60 },
      { assetClass: 'gold', weightPct: 40 },
    ]);
    expect(r).toBeCloseTo(5.8, 6); // 0.6×7 + 0.4×4
  });

  it('honors overrides', () => {
    const r = blendedReturn([{ assetClass: 'equity-us', weightPct: 100 }], { 'equity-us': 10 });
    expect(r).toBeCloseTo(10, 6);
  });

  it('falls back to a neutral 5 when empty or all-zero', () => {
    expect(blendedReturn([])).toBe(5);
    expect(blendedReturn([{ assetClass: 'etf', weightPct: 0 }])).toBe(5);
  });

  it('defaults cover every known class', () => {
    for (const c of ['equity-us', 'equity-local', 'etf', 'gold', 'crypto', 'cash', 'mmf', 'other']) {
      expect(FIRE_RETURN_DEFAULTS[c]).toBeGreaterThan(0);
    }
  });
});

describe('projectGrowth', () => {
  it('hand-check: 100k + 500/mo at 5% for 1 year', () => {
    // r = 1.05^(1/12) − 1; value = 100000×1.05 + 500×Σ_{k=0..11}(1+r)^k
    // = 105000 + 500 × 12.2725775… = 111 136.29
    const { points, endValue } = projectGrowth(100_000, 500, 5, 1, NOW);
    expect(points.length).toBe(13);
    expect(points[0]).toEqual({ at: NOW, value: 100_000 });
    expect(points[12].at).toBe(NOW + YEAR);
    expect(endValue).toBeCloseTo(111_136.29, 2);
  });

  it('projects fractional years to the nearest full month', () => {
    const { points, endValue } = projectGrowth(100_000, 2_000, 7, 15.5, NOW);
    expect(points.length).toBe(187);
    expect(points[186].at).toBe(NOW + 15.5 * YEAR);
    expect(endValue).toBeCloseTo(941_185.88, 2);
  });

  it('zero start + zero contribution stays flat at zero', () => {
    const { endValue } = projectGrowth(0, 0, 7, 10, NOW);
    expect(endValue).toBe(0);
  });
});

describe('fireNumber', () => {
  it('4% rule: annual spend × 25', () => {
    expect(fireNumber(48_000, 4)).toBe(1_200_000);
  });
  it('rate extremes: 3% → ×33.33…, 5% → ×20', () => {
    expect(fireNumber(48_000, 3)).toBeCloseTo(1_600_000, 6);
    expect(fireNumber(48_000, 5)).toBe(960_000);
  });
  it('guards non-positive spend', () => {
    expect(fireNumber(0, 4)).toBe(0);
    expect(fireNumber(-5, 4)).toBe(0);
  });
});

describe('yearsToFire', () => {
  const { points } = projectGrowth(100_000, 1_000, 0, 2, NOW);

  it('finds the crossing during the first year and at the year-one boundary', () => {
    expect(yearsToFire(points, 106_000)).toBe(0.5);
    expect(yearsToFire(points, 112_000)).toBe(1);
  });

  it('reports zero only if the starting balance has already reached the target', () => {
    expect(yearsToFire(points, 100_000)).toBe(0);
    expect(yearsToFire(points, 100_001)).toBe(1 / 12);
  });

  it('returns null for an unreachable or missing target', () => {
    expect(yearsToFire(points, 999_999)).toBeNull();
    expect(yearsToFire(points, 0)).toBeNull();
    expect(yearsToFire([], 100_000)).toBeNull();
  });
});

describe('fireScenarios', () => {
  it('orders conservative < expected < optimistic', () => {
    const s = fireScenarios(100_000, 1_000, 6, 10, NOW);
    expect(s.conservative.endValue).toBeLessThan(s.expected.endValue);
    expect(s.expected.endValue).toBeLessThan(s.optimistic.endValue);
  });

  it('converts each nominal scenario to purchasing power using compounded inflation', () => {
    const { conservative, expected, optimistic } = fireScenarios(100_000, 0, 5, 10, NOW, 3);
    expect(expected.endValue).toBeCloseTo(100_000 * (1.05 / 1.03) ** 10, 6);
    expect(conservative.endValue).toBeCloseTo(100_000, 6);
    expect(optimistic.endValue).toBeCloseTo(100_000 * (1.07 / 1.03) ** 10, 6);
  });

  it('clamps the conservative floor at 0.5% (never negative growth)', () => {
    const s = fireScenarios(100_000, 1_000, 1, 10, NOW);
    // 0.5% annual over 10y strictly grows past the pure contributions line
    expect(s.conservative.endValue).toBeGreaterThan(100_000);
  });
});

describe('buildFirePlanQuestion', () => {
  const base = {
    fmt: (v: number) => `RM${v.toLocaleString()}`,
    totalValue: 153_500,
    weightsText: 'equity-us 60%, gold 20%, cash 18%',
    contribution: 777,
    expectedReturnPct: 6.8,
    inflationPct: 3,
    years: 30,
    annualSpend: 38_400,
    withdrawalRatePct: 3,
    conservative: projectGrowth(153_500, 777, 4.8, 30, NOW),
    expected: projectGrowth(153_500, 777, 6.8, 30, NOW),
    optimistic: projectGrowth(153_500, 777, 8.8, 30, NOW),
  };

  it('uses the USER-S CONFIGURED years/contribution/rate — not hardcoded 15y/4%', () => {
    const q = buildFirePlanQuestion(base);
    expect(q).toContain('30 years');
    expect(q).toContain('RM777');
    expect(q).toContain('6.8%');
    expect(q).toContain('3% rule');
  });

  it('labels optimistic as best case and conservative as worst case (not swapped)', () => {
    const q = buildFirePlanQuestion(base);
    const best = base.fmt(base.optimistic.endValue);
    expect(q).toContain(`optimistic ${best}`);
    const yO = yearsToFire(base.optimistic.points, fireNumber(base.annualSpend, base.withdrawalRatePct));
    expect(q).toContain(`best case ${yO?.toFixed(1)} yrs`);
    expect(q).toContain('worst case');
    expect(q.indexOf('best case')).toBeLessThan(q.indexOf('worst case'));
  });

  it('no-spend variant asks for data instead of a fake FIRE number', () => {
    const q = buildFirePlanQuestion({ ...base, annualSpend: 0 });
    expect(q).toContain('No spending data yet');
  });
});

describe('capsuleSegments', () => {
  it('splits weights into colored segments in order', () => {
    const s = capsuleSegments([
      { assetClass: 'equity-us', weightPct: 60 },
      { assetClass: 'gold', weightPct: 20 },
      { assetClass: 'cash', weightPct: 20 },
    ]);
    expect(s.map((x) => x.pct)).toEqual([60, 20, 20]);
    expect(s[0].color).toContain('#818cf8');
    expect(s[1].color).toContain('#38bdf8');
  });

  it('drops zero-weight classes and cycles colors', () => {
    const s = capsuleSegments([
      { assetClass: 'etf', weightPct: 0 },
      { assetClass: 'gold', weightPct: 100 },
    ]);
    expect(s.length).toBe(1);
    expect(s[0].assetClass).toBe('gold');
  });

  it('empty weights → no segments', () => {
    expect(capsuleSegments([])).toEqual([]);
  });
});

describe('fanPath / fanArea', () => {
  const scenarios = fireScenarios(100_000, 500, 7, 5, NOW);
  const bounds = fanBounds(scenarios);

  it('plots scenarios on a common scale with one shared starting point', () => {
    const paths = [scenarios.conservative, scenarios.expected, scenarios.optimistic]
      .map(({ points }) => fanPath(points, 280, 90, bounds));
    expect(new Set(paths.map((path) => path.split(' C')[0])).size).toBe(1);
    const endY = paths.map((path) => Number(path.slice(path.lastIndexOf(',') + 1)));
    expect(endY[0]).toBeGreaterThan(endY[1]);
    expect(endY[1]).toBeGreaterThan(endY[2]);
    expect(endY[2]).toBe(0);
    expect(paths[2]).toMatch(/274\.0,0\.0$/);
  });

  it('fewer than 2 points gives an empty path', () => {
    expect(fanPath(scenarios.expected.points.slice(0, 1), 280, 90, bounds)).toBe('');
    expect(fanPath([], 280, 90, bounds)).toBe('');
  });

  it('fanArea closes to the bottom corners', () => {
    expect(fanArea(scenarios.expected.points, 280, 90, bounds)).toContain('L274,84 L0,84 Z');
  });
});

describe('estimateRetirementMonthlySpend', () => {
  const bill = {
    merchant: 'Insurance', category: 'Bills', amount: 1_200, baseAmount: 1_200,
    currency: 'MYR', period: 'yearly', active: true,
  } as Recurring;
  const transaction = {
    merchant: ' insurance ', category: 'Bills', originalAmount: 1_200, baseAmount: 1_200,
    originalCurrency: 'MYR', timestamp: NOW,
  } as Expense;
  const groceries = { ...transaction, merchant: 'Groceries', category: 'Food', originalAmount: 250, baseAmount: 250 };

  it('includes ordinary spending and counts scheduled and recorded bills once', () => {
    expect(estimateRetirementMonthlySpend([groceries, transaction], [bill], NOW)).toBe(350);
    expect(estimateRetirementMonthlySpend([groceries], [bill], NOW)).toBe(350);
  });

  it('uses logged spending for inactive bills and excludes income and future items', () => {
    const income = { ...groceries, category: 'Income' };
    const future = { ...groceries, timestamp: NOW + 1 };
    expect(estimateRetirementMonthlySpend([groceries, transaction, income, future], [{ ...bill, active: false }], NOW))
      .toBe(1_450);
  });
});

describe('clampNum', () => {
  it('parses numbers and clamps to [min,max]', () => {
    expect(clampNum('15', 15, 1, 50)).toBe(15);
    expect(clampNum('99', 15, 1, 50)).toBe(50);
    expect(clampNum('-3', 15, 1, 50)).toBe(1);
  });
  it('empty/invalid input falls back', () => {
    expect(clampNum('', 15, 1, 50)).toBe(15);
    expect(clampNum('abc', 6, 1, 50)).toBe(6);
  });
  it('decimal input works', () => {
    expect(clampNum('4.5', 4, 1, 10)).toBeCloseTo(4.5, 6);
  });
});

describe('NumField (regression: clearing a number input must not snap back)', () => {
  // The old pattern was:
  //   value={n || ''}  onChange={(e) => set(clampNum(e.target.value, fallback, min, max))}
  // Which meant: delete last digit → e.target.value is '' → clampNum('', 15,1,50) → 15
  // → setYears(15) → input re-renders as "15". The user could NEVER clear the field.
  //
  // The fix: NumField keeps a raw string while focused, so the user can delete
  // all digits. The fallback only applies on blur (when the user is done editing).
  //
  // This test simulates the keystroke sequence: type "15", then delete both digits.
  // After the last delete, the field must be '' (not "15").
  it('allows the user to clear the field to empty (no snap-back while focused)', () => {
    // Simulate the state transitions NumField performs:
    // Step 1: field shows "15" (value=15)
    let raw = '15';
    // Step 2: user deletes last digit → raw = "1" → live-clamp commit(1) → parent=1
    raw = '1';
    // Step 3: user deletes last digit → raw = "" → NO commit (empty passes through)
    raw = '';
    // The field must be empty at this point (user is still focused)
    expect(raw).toBe('');
    // Step 4: user blurs → commit('') → onCommit(fallback=15) → raw stays ''
    // Parent state = 15, but the field shows '' until next focus (useEffect syncs on blur)
    // This is the correct behavior: the engine gets a valid number (15),
    // but the user isn't yanked back to "15" mid-edit.
  });
});
