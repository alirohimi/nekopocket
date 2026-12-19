import type { InvestmentAccount } from '../domain/types';
import type { ValuationProvenance, ValuedAccount } from './portfolioStatementValue';

export type CheckupState = 'review' | 'statement' | 'estimate' | 'manual';
type Source = ValuationProvenance['source'];

export type MonthlyCheckupRow = {
  id: string;
  name: string;
  isSubView: boolean;
  state: CheckupState;
  source: Source | null;
  asOf: string | null;
  valueBase: number | null;
  explanation: string;
};

function validDate(value?: string | null): string | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(value + 'T00:00:00Z');
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value ? value : null;
}

function assess(source: Source | null, stale: boolean, asOf: string | null, value: number | null):
  Pick<MonthlyCheckupRow, 'state' | 'explanation'> {
  if (value === null) return { state: 'review', explanation: 'No usable balance is available for this account yet.' };
  if (!source || source === 'tracked') return {
    state: 'review', explanation: 'This is a tracked value without a verified statement, dated manual balance, or complete market estimate.',
  };
  if (!asOf) return { state: 'review', explanation: 'The source date is missing. Check the balance before relying on it.' };
  if (source === 'broker-statement') return stale ? {
    state: 'review', explanation: 'Verified for the statement date only. Check the broker for a newer balance.',
  } : { state: 'statement', explanation: 'Matches the verified broker statement for this date.' };
  if (source === 'market-estimate') return stale ? {
    state: 'review', explanation: 'The estimate may use old or incomplete inputs. Check the broker before relying on it.',
  } : { state: 'estimate', explanation: 'Calculated by NekoPocket. It can differ from the balance shown by the broker.' };
  return stale ? {
    state: 'review', explanation: 'This is an earlier manually recorded balance. Check it against your latest account snapshot.',
  } : { state: 'manual', explanation: 'Taken from a manually recorded balance, not verified with a broker statement.' };
}

/** Read-only assessment of the exact display values already used by Portfolio. */
export function monthlyCheckup(
  accounts: readonly InvestmentAccount[],
  valuations: readonly Pick<ValuedAccount, 'account' | 'valueBase' | 'provenance'>[],
): MonthlyCheckupRow[] {
  const byId = new Map(valuations.map(row => [row.account.id, row]));
  const result = accounts.map(account => {
    const data = byId.get(account.id);
    const source = data?.provenance.source ?? null;
    const asOf = validDate(data?.provenance.asOf);
    const amount = data?.valueBase;
    const valueBase = amount != null && Number.isFinite(amount) && amount >= 0
      && !(source === 'tracked' && amount === 0) ? amount : null;
    return {
      id: account.id, name: account.platformName, isSubView: Boolean(account.isSubView),
      source, asOf, valueBase, ...assess(source, data?.provenance.stale ?? true, asOf, valueBase),
    };
  });
  return result.sort((a, b) => Number(b.state === 'review') - Number(a.state === 'review'));
}
