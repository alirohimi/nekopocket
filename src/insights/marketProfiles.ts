// Curated, versioned registry. An ETF is a wrapper, not an asset class.
// Unknown listings are intentionally not assigned a benchmark by ticker guess.
export type ProfileKind='equity-index'|'equity-stock'|'bitcoin'|'gold'|'cash'|'unknown';
export interface MarketProfile {
 key:string; label:string; kind:ProfileKind; currency:string|null;
 cadence:'listed-session'|'daily-utc'|null; sourceUrl?:string; quoteSymbols:readonly string[];
}
const sp500:MarketProfile={key:'sp500',label:'S&P 500 exposure',kind:'equity-index',currency:'USD',cadence:'listed-session',sourceUrl:'https://www.blackrock.com/lu/individual/products/253743/ishares-core-s-p-500-ucits-etf',quoteSymbols:['CSPX','CSPX.L','CSPX LN','SPY','VOO','IVV','VUAA','VUAA.L','VUSA','VUSA.L']};
const gold:MarketProfile={key:'gold',label:'Gold bullion exposure',kind:'gold',currency:'USD',cadence:'listed-session',sourceUrl:'https://www.spdrgoldshares.com/usa/gldm/',quoteSymbols:['GLD','GLDM','IAU']};
const btc:MarketProfile={key:'bitcoin',label:'Bitcoin',kind:'bitcoin',currency:'USD',cadence:'daily-utc',sourceUrl:'https://www.coingecko.com/en/coins/bitcoin',quoteSymbols:['BTC','BTCMYR','BTC-MYR','BTC/MYR','BTCUSD','BTC-USD','BTC/USD','BITCOIN']};
const equityProfiles:readonly MarketProfile[]=[
 sp500,
 {key:'ftse-all-world',label:'FTSE All-World exposure',kind:'equity-index',currency:'USD',cadence:'listed-session',quoteSymbols:['VWRA','VWRA.L','VWRL','VWRL.L']},
 {key:'msci-world',label:'MSCI World exposure',kind:'equity-index',currency:'USD',cadence:'listed-session',quoteSymbols:['IWDA','IWDA.L','SWDA','SWDA.L']},
 {key:'us-total-market',label:'US total market exposure',kind:'equity-index',currency:'USD',cadence:'listed-session',quoteSymbols:['VTI']},
 {key:'ftse-global-all-cap',label:'Global all-cap exposure',kind:'equity-index',currency:'USD',cadence:'listed-session',quoteSymbols:['VT']},
 {key:'nasdaq100',label:'Nasdaq-100 exposure',kind:'equity-index',currency:'USD',cadence:'listed-session',quoteSymbols:['QQQ']},
];
const equityClasses=new Set(['equity','equity-us','equity-local','etf','international']);
export function resolveMarketProfile(symbol:string,assetClass:string):MarketProfile{
 const sym=symbol.trim().toUpperCase();
 if(assetClass==='cash'||assetClass==='mmf')return {key:'cash',label:'Cash / money market',kind:'cash',currency:null,cadence:null,quoteSymbols:[]};
 if(gold.quoteSymbols.includes(sym)&&(equityClasses.has(assetClass)||assetClass==='gold'))return gold;
 if(btc.quoteSymbols.includes(sym)&&assetClass==='crypto')return btc;
 const eq=equityProfiles.find(p=>p.quoteSymbols.includes(sym));
 if(eq&&equityClasses.has(assetClass))return eq;
 // Only explicit, reviewed symbols can have stock-level inference.
 if(['AAPL','MSFT','NVDA','TSLA','AMZN','GOOGL','META'].includes(sym)&&assetClass==='equity-us')
  return {key:'stock:'+sym,label:sym+' equity',kind:'equity-stock',currency:'USD',cadence:'listed-session',quoteSymbols:[sym]};
 return {key:'unknown:'+assetClass+':'+sym,label:sym||'Unidentified holding',kind:'unknown',currency:null,cadence:null,quoteSymbols:[]};
}
