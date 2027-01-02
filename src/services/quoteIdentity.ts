import type { InvestmentHolding, QuoteSnapshot } from '../domain/types';

// Physical fund shares and index-tracking allocation sleeves are different
// instruments. The index is a ratio reference only, never a share price.
const PROXY: Record<string,string> = { CSPX:'^GSPC', GLDM:'GC=F', GLD:'GC=F', GOLD:'GC=F' };
const EXCHANGE: Record<string,string> = { LN:'.L', MK:'.KL', SP:'.SI', HK:'.HK', US:'', UP:'', UQ:'', UA:'' };
export function normalizeInstrument(raw:string):string {
  const up=raw.trim().toUpperCase();
  if(up==='CSPX')return 'CSPX.L';
  const parts=up.split(/\s+/);
  return parts.length===2&&parts[1] in EXCHANGE?parts[0]+EXCHANGE[parts[1]]:up;
}
export function holdingMarketSymbol(h: Pick<InvestmentHolding,'symbol'|'isAllocation'>):string {
  const up=h.symbol.trim().toUpperCase();
  return h.isAllocation&&PROXY[up]?PROXY[up]:normalizeInstrument(up);
}
export function quoteKey(h: Pick<InvestmentHolding,'symbol'|'isAllocation'>):string {
  const up=h.symbol.trim().toUpperCase();
  return h.isAllocation&&PROXY[up]?'allocation:'+h.symbol:h.symbol;
}
export function hasLegacyProxyRisk(h:Pick<InvestmentHolding,'symbol'|'isAllocation'>):boolean {
  return !h.isAllocation&&!!PROXY[h.symbol.trim().toUpperCase()];
}
export function isCompatibleQuote(h:InvestmentHolding,q:QuoteSnapshot|undefined):q is QuoteSnapshot {
  if(!q)return false;
  if(q.instrumentSymbol&&q.instrumentSymbol!==holdingMarketSymbol(h))return false;
  if(hasLegacyProxyRisk(h)&&!q.instrumentSymbol)return false;
  return true;
}
/** Recover only from a verified instrument-tagged cache. Older proxy-mapped
 * holdings may have already persisted index levels; entry price is the
 * explicitly provisional fallback, not fabricated live evidence. */
export function safeStoredPrice(h:InvestmentHolding):number {
  if(hasLegacyProxyRisk(h)&&h.marketPriceSymbol!==holdingMarketSymbol(h))return Number.isFinite(h.averageEntryPrice)&&h.averageEntryPrice>0?h.averageEntryPrice:0;
  return Number.isFinite(h.currentPriceLocal)&&h.currentPriceLocal>0?h.currentPriceLocal:0;
}
export function quoteForHolding(h:InvestmentHolding,quotes:Record<string,QuoteSnapshot>):QuoteSnapshot|undefined {
  const q=quotes[quoteKey(h)]??quotes[h.symbol];
  if(isCompatibleQuote(h,q))return q;
  if(!hasLegacyProxyRisk(h))return undefined;
  return {symbol:h.symbol,assetClass:h.assetClass,price:safeStoredPrice(h),currency:h.holdingCurrency,source:'cache',asOf:0,instrumentSymbol:holdingMarketSymbol(h),note:'unverified legacy cache; using entry price until instrument quote is verified'};
}

export function hasUnverifiedSharePrices(holdings:readonly InvestmentHolding[],quotes:Record<string,QuoteSnapshot>):boolean {
  return holdings.some(h=>{
    if(!hasLegacyProxyRisk(h))return false;
    const q=quotes[quoteKey(h)];
    if(isCompatibleQuote(h,q)&&q.source==='yahoo'&&Number.isFinite(q.price)&&q.price>0)return false;
    return h.marketPriceSymbol!==holdingMarketSymbol(h)||safeStoredPrice(h)<=0;
  });
}
