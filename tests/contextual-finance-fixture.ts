import type {CoachContext} from '../src/ai/coach';
export const NOW=Date.UTC(2027,0,2);
export function privateFixture():CoachContext{
 const specs=[['a','Example fund','CSPX','equity-us',42000],['b','Example exchange','BTCMYR','crypto',9000],['c','Example gold','GLDM','etf',6000],['d','Example reserve','CASH','cash',25000],['e','Example cash','CASH','cash',1000]] as const;
 const accounts=specs.map(([id,platformName],i)=>({id,platformName,accountType:i===3?'cash':'broker'}));
 const holdings=specs.map(([id,_,symbol,assetClass,units])=>({id,accountId:id,symbol,assetClass,units,holdingCurrency:'MYR'}));
 const values=[44000,9000,6000,28000,1000];
 return {accounts,holdings,expenses:[],categories:[],quotes:{},prefs:{baseCurrency:'MYR',coachStrategy:'custom',targetAllocation:{'equity-us':80,gold:5,crypto:15}},portfolio:{baseCurrency:'MYR',totalValueBase:83000,staleQuoteCount:0,byAccount:specs.map(([,,,,value],i)=>({account:accounts[i],valueBase:value,lines:[{holding:holdings[i],ok:true,valueBase:value}]}))},
  valuation:{totalValueBase:88000,accounts:accounts.map((account,i)=>({account,valueBase:values[i],pnlBase:100,provenance:{source:'manual',stale:false,asOf:'2027-01-01'},...(i===0?{contributionReconciliation:{pendingBase:2000,reviewBase:0,statuses:{}}}:{})}))},
  emergency:{targetMonths:6,items:[{id:'reserve-account',kind:'account',accountId:'d',name:'Reserve',currency:'MYR',createdAt:NOW},{id:'manual',kind:'manual',name:'Other cash',amount:2000,currency:'MYR',createdAt:NOW}]}} as unknown as CoachContext;
}
