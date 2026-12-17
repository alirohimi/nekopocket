import { useEffect, useState } from 'react';
import { getStashAwayMarket, type PublicStashAwayMarket } from '../services/stashawayMarket';

const EMPTY: PublicStashAwayMarket = {prices:[],rates:[]};

export function useStashAwayMarket(needed: boolean) {
  const [market,setMarket] = useState<PublicStashAwayMarket | null>(null);
  const [checkedAt,setCheckedAt] = useState(() => Date.now());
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
  return {market,checkedAt};
}
