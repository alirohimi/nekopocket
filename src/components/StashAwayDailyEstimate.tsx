import type { StatementAnchor } from '../domain/types';
import { formatMoney } from '../domain/enums';
import { dailyStashAwayEstimate, type PublicStashAwayMarket } from '../services/stashawayMarket';
import { useStashAwayMarket } from '../hooks/useStashAwayMarket';

const EMPTY: PublicStashAwayMarket = {prices:[],rates:[]};

export function StashAwayDailyEstimate({anchor}: {anchor: StatementAnchor}) {
  const needed = dailyStashAwayEstimate(anchor,EMPTY,Date.now()).reason==='unavailable';
  const {market,checkedAt} = useStashAwayMarket(needed);
  const result = dailyStashAwayEstimate(anchor,market??EMPTY,checkedAt);
  return <div className="small muted" role="status">
    {result.estimate ? (
      <>
        <strong>Daily estimate: {formatMoney(result.estimate.valueMyr,'MYR')} · {result.estimate.asOf}</strong>
        <div>Assumes no changes since the statement. Uses ETF market closes and a USD/MYR reference rate, not the broker balance.</div>
      </>
    ) : (
      <div>{result.reason==='unsupported'
        ? 'Daily estimate unavailable. Some holdings are not supported yet.'
        : !market ? 'Checking dated closing prices and exchange rates…'
          : 'Daily estimate unavailable. No recent date has all closing prices and the USD/MYR rate.'}</div>
    )}
  </div>;
}
