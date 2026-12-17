import { describe, expect, it } from 'vitest';
import { withStatementAccountValues } from '../src/insights/portfolioStatementValue';
import type { PnlAccount } from '../src/insights/autoinvest';
import type { InvestmentAccount, Contribution } from '../src/domain/types';
import type { PublicStashAwayMarket } from '../src/services/stashawayMarket';

const now=Date.parse('2026-12-17T05:00:00Z');
const fixtureAccount: InvestmentAccount={id:'fund',platformName:'Synthetic USD portfolio',accountType:'robo',
  baseCurrencyValue:2100,lastUpdated:0,initialDepositBase:2500,stashAwayStatement:{portfolioName:'Example',
    statementUsdMyr:4.1,anchor:{asOf:'2026-11-30',verifiedMyr:2400,
      holdings:[{securityId:'GLDM',currency:'USD',units:8}],cash:[{currency:'USD',amount:20}]}}};
const row=(account:InvestmentAccount,valueBase:number):PnlAccount=>({
  account,valueBase,capitalBase:2500,costBase:2350,pnlBase:valueBase-2500,returnPct:(valueBase-2500)/25,
  costPnlBase:valueBase-2350,costReturnPct:(valueBase-2350)/23.5,
});
const market:PublicStashAwayMarket = {prices:[{securityId:'GLDM',currency:'USD',close:70,asOf:'2026-12-16',kind:'closing-price'}],
  rates:[{currency:'USD',myrPerUnit:4.1,asOf:'2026-12-16'}]};
const fund=row(fixtureAccount,2100);
const alternatives = (['cash','crypto','broker','robo'] as const).map((type,i)=>row({
  id:type,accountType:type,platformName:type,baseCurrencyValue:100+i,lastUpdated:0,
},100+i));
describe('Portfolio account values from saved statements',()=>{
  it('uses the same statement estimate for account value, cost and P&L, without editing data',()=>{
    const rows=[fund,...alternatives], snapshot=JSON.stringify(rows);
    const result=withStatementAccountValues(rows,'MYR',[],market,now);
    expect(result[0]).toMatchObject({valueBase:2378,capitalBase:2500,costBase:2350,
      pnlBase:-122,returnPct:-4.88,costPnlBase:28,statementValuationDate:'2026-12-16'});
    for(let i=0;i<alternatives.length;i++)expect(result[i+1]).toBe(alternatives[i]);
    expect(result.reduce((sum,x)=>sum+x.valueBase,0)).toBe(2784);
    expect(JSON.stringify(rows)).toBe(snapshot);
  });
  it('keeps the existing value when prices/rate are missing or the vault currency is unsupported',()=>{
    expect(withStatementAccountValues([fund],'MYR',[],{...market,rates:[]},now)[0]).toBe(fund);
    expect(withStatementAccountValues([fund],'IDR',[],market,now)[0]).toBe(fund);
    expect(withStatementAccountValues([fund],'USD',[],market,now)[0]).toMatchObject({valueBase:580});
  });
  it('does not replace a newer manual broker value or overwrite after known new contributions',()=>{
    const newer=row({...fixtureAccount,brokerValueBase:2300,brokerValueAt:Date.parse('2026-12-17T01:00:00Z')},2300);
    expect(withStatementAccountValues([newer],'MYR',[],market,now)[0]).toBe(newer);
    const old=row({...fixtureAccount,brokerValueBase:2300,brokerValueAt:Date.parse('2026-12-15T01:00:00Z')},2300);
    expect(withStatementAccountValues([old],'MYR',[],market,now)[0]).toMatchObject({valueBase:2378});
    const deposit:Contribution={id:'deposit',accountId:'fund',amount:100,amountBase:100,currency:'MYR',fxRate:1,date:Date.parse('2026-12-10T02:00:00Z')};
    expect(withStatementAccountValues([fund],'MYR',[deposit],market,now)[0]).toBe(fund);
    expect(withStatementAccountValues([fund],'MYR',[{...deposit,accountId:'crypto'}],market,now)[0]).toMatchObject({valueBase:2378});
  });
});
