import type { Contribution } from '../domain/types';
import type { PnlAccount } from './autoinvest';
import { dailyStashAwayEstimate, type PublicStashAwayMarket } from '../services/stashawayMarket';

export type DisplayPnlAccount = PnlAccount & { statementValuationDate?: string };
const DAY = 86_400_000;
const round = (n: number) => Math.round(n*100)/100;

/** Display-only, per-account overlay. Aggregate account charts sum these rows;
 * it never writes the estimate into user balances or historical captures. */
export function withStatementAccountValues(
  rows: readonly PnlAccount[], base: string, contributions: readonly Contribution[],
  market: PublicStashAwayMarket | null, now: number,
): DisplayPnlAccount[] {
  if (!market || (base!=='MYR' && base!=='USD')) return [...rows];
  return rows.map(row=>{
    const {account}=row;
    const statement=account.stashAwayStatement;
    if (!statement || account.accountType!=='robo' || account.isSubView) return row;
    // A statement does not contain subsequent transactions. Do not mix it
    // with later contributions already recorded in this account's cost basis.
    const statementEnd=Date.parse(statement.anchor.asOf+'T00:00:00+08:00')+DAY;
    if (!Number.isFinite(statementEnd) || contributions.some(c=>
      c.accountId===account.id && c.date>=statementEnd && c.amountBase!==0
    )) return row;
    const result=dailyStashAwayEstimate(statement.anchor,market,now);
    const estimate=result.estimate;
    if (!estimate) return row;
    // A manual broker snapshot is preferable when it is at least as recent.
    const hasManual=(account.brokerValueBase??0)>0 && Number.isFinite(account.brokerValueBase);
    const estimateStart=Date.parse(estimate.asOf+'T00:00:00+08:00');
    if (hasManual && (!account.brokerValueAt || account.brokerValueAt>=estimateStart)) return row;
    const fx=market.rates.find(rate=>rate.currency==='USD'&&rate.asOf===estimate.asOf);
    const valueBase=base==='MYR' ? estimate.valueMyr : round(estimate.valueMyr/(fx?.myrPerUnit??0));
    if (!Number.isFinite(valueBase) || valueBase<0) return row;
    return {
      ...row,valueBase,statementValuationDate:estimate.asOf,
      pnlBase:row.capitalBase>0 ? round(valueBase-row.capitalBase) : null,
      returnPct:row.capitalBase>0 ? (valueBase-row.capitalBase)/row.capitalBase*100 : null,
      costPnlBase:row.costBase>0 ? round(valueBase-row.costBase) : null,
      costReturnPct:row.costBase>0 ? (valueBase-row.costBase)/row.costBase*100 : null,
    };
  });
}
