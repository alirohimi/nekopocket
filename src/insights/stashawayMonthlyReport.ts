import type { StashAwayMonthSummary, StatementAnchor } from '../domain/types';

export function reconcileStashAwayMonth(summary: StashAwayMonthSummary) {
  const { openingMyrCents, closingMyrCents, netCashFlowMyrCents, returnMyrCents, feesMyrCents } = summary;
  const changeMyrCents = closingMyrCents - openingMyrCents;
  const unexplainedMyrCents = netCashFlowMyrCents == null || returnMyrCents == null || feesMyrCents == null
    ? null : changeMyrCents - netCashFlowMyrCents - returnMyrCents - feesMyrCents;
  return { changeMyrCents, unexplainedMyrCents };
}

const isCents = (v: number) => Number.isSafeInteger(v) && Math.abs(v) <= 1_000_000_000_000;
const isOptionalCents = (v: number | null) => v === null || isCents(v);

export function validStashAwayMonthSummary(summary: StashAwayMonthSummary): boolean {
  return !!summary && /^\d{4}-(0[1-9]|1[0-2])$/.test(summary.month) &&
    isCents(summary.openingMyrCents) && summary.openingMyrCents >= 0 &&
    isCents(summary.closingMyrCents) && summary.closingMyrCents >= 0 &&
    isOptionalCents(summary.netCashFlowMyrCents) && isOptionalCents(summary.returnMyrCents) &&
    isOptionalCents(summary.feesMyrCents) && (summary.feesMyrCents === null || summary.feesMyrCents <= 0);
}

export function verifiedMonthForAnchor(summary: StashAwayMonthSummary, anchor: StatementAnchor): StashAwayMonthSummary | undefined {
  if (!validStashAwayMonthSummary(summary) || summary.month !== anchor.asOf.slice(0, 7) ||
    Math.abs(summary.closingMyrCents - anchor.verifiedMyr * 100) > 1e-3) return;
  const { month, openingMyrCents, closingMyrCents, netCashFlowMyrCents, returnMyrCents, feesMyrCents } = summary;
  return { month, openingMyrCents, closingMyrCents, netCashFlowMyrCents, returnMyrCents, feesMyrCents };
}
