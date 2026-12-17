import { describe, expect, it } from 'vitest';
import { parseStashAwayMonthlyStatement } from '../src/insights/stashawayStatement';
import { syntheticStatementText as pdf } from './fixtures/stashaway-statement';
import { reconcileStashAwayMonth } from '../src/insights/stashawayMonthlyReport';
import type { StashAwayMonthSummary } from '../src/domain/types';

const statement = (text = pdf) => parseStashAwayMonthlyStatement(text, 'Team savings');
const monthSummary = {
  month: '2025-11', openingMyrCents: 35000, closingMyrCents: 36900,
  netCashFlowMyrCents: 2000, returnMyrCents: -50, feesMyrCents: -50,
} satisfies StashAwayMonthSummary;

describe('StashAway monthly MYR reconciliation', () => {
  it('preserves the signed broker columns and reconciles an exact month', () => {
    expect(statement()).toMatchObject({ ok: true, monthSummary });
    expect(reconcileStashAwayMonth(monthSummary)).toEqual({ changeMyrCents: 1900, unexplainedMyrCents: 0 });
  });
  it('reports an exact residual instead of reassigning it to either FX or performance', () => {
    const revised = { ...monthSummary, openingMyrCents: 39500, netCashFlowMyrCents: -2600, returnMyrCents: 100 };
    expect(reconcileStashAwayMonth(revised)).toEqual({ changeMyrCents: -2600, unexplainedMyrCents: -50 });
  });
  it('leaves absent or unsigned fees unknown, never assumes they are zero', () => {
    const [missing, unsigned] = ['-', 'RM 0.50'].map(fee =>
      statement(pdf.replace('-RM 0.50 RM 369.00', fee + ' RM 369.00')));
    for (const entry of [missing, unsigned]) {
      expect(entry).toMatchObject({ok: true, monthSummary: { ...monthSummary, feesMyrCents: null }});
    }
    expect(reconcileStashAwayMonth({ ...monthSummary, feesMyrCents: null })).toEqual({
      changeMyrCents: 1900, unexplainedMyrCents: null,
    });
  });
  it('does not change valuation behavior for ambiguous or misplaced columns or dates', () => {
    for (const invalid of [
      pdf.replace('Cashflow Total Returns', 'Total Returns Cashflow'),
      pdf.replace('(01 Nov 2025)', '(01 Oct 2025)'),
      pdf.replace('(30 Nov 2025)', '(29 Nov 2025)'),
      pdf.replace('RM 350.00', 'RM 350.001'),
    ]) {
      const result = statement(invalid);
      expect(result).toMatchObject({ ok: true, anchor: { verifiedMyr: 369 } });
      expect(result).not.toHaveProperty('monthSummary');
    }
  });
});
