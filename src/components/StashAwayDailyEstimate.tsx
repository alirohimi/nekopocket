import { useEffect, useState } from 'react';
import type { StatementAnchor } from '../domain/types';
import { formatMoney } from '../domain/enums';
import { dailyStashAwayEstimate, getStashAwayMarket, type PublicStashAwayMarket } from '../services/stashawayMarket';

const EMPTY: PublicStashAwayMarket = {prices:[],rates:[]};

export function StashAwayDailyEstimate({anchor}: {anchor: StatementAnchor}) {
  const [market,setMarket] = useState<PublicStashAwayMarket | null>(null);
  const [checkedAt,setCheckedAt] = useState(() => Date.now());
  const needed = dailyStashAwayEstimate(anchor,EMPTY,checkedAt).reason==='unavailable';
  useEffect(() => {
    if (!needed) return;
    let active = true;
    const refresh = () => {
      if (document.visibilityState === 'hidden') return;
      const now=Date.now();
      void getStashAwayMarket(now).then(value=>{
        if (active) { setCheckedAt(now);setMarket(value); }
      }).catch(()=>{if(active){setCheckedAt(now);setMarket(EMPTY);}});
    };
    refresh();
    const id = window.setInterval(refresh,15*60_000);
    window.addEventListener('focus',refresh);
    document.addEventListener('visibilitychange',refresh);
    return () => {
      active=false;
      window.clearInterval(id);
      window.removeEventListener('focus',refresh);
      document.removeEventListener('visibilitychange',refresh);
    };
  },[needed]);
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
