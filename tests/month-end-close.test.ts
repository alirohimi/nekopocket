import { describe, expect, it } from 'vitest';
import { buildMonthClose, monthCloseOptions, saveMonthClose } from '../src/insights/monthEndClose';
import type { InvestmentAccount, StashAwayMonthSummary } from '../src/domain/types';

const row=(overrides:Partial<StashAwayMonthSummary>={}):StashAwayMonthSummary=>({
  month:'2026-11',openingMyrCents:100000,closingMyrCents:112000,netCashFlowMyrCents:10000,returnMyrCents:2500,feesMyrCents:-500,...overrides,
});
const account=(id:string, reports:StashAwayMonthSummary[]=[], other:Partial<InvestmentAccount>={}):InvestmentAccount=>({
  id,platformName:`StashAway ${id}`,accountType:'robo',baseCurrencyValue:999,lastUpdated:0,stashAwayMonthlyReports:reports,...other,
});
const now=Date.UTC(2026,11,12);
describe('StashAway month-end closing agent',()=>{
  it('uses the latest completed Malaysian month',()=>{
    expect(monthCloseOptions([account('x',[row({month:'2026-12'}),row({month:'2026-10'})])],Date.UTC(2026,10,30,16))).toEqual(['2026-11','2026-10']);
  });
  it('shows only actionable exceptions and never counts sleeves or estimated balances',()=>{
    const draft=buildMonthClose([
      account('clean',[row()]),
      account('missing',[]),
      account('gap',[row(),row({month:'2026-10',closingMyrCents:99900})]),
      account('difference',[row({closingMyrCents:113000})]),
      account('partial',[row({feesMyrCents:null})]),
      account('sleeve',[row()],{isSubView:true}),
      account('unrelated',[],{platformName:'Other broker'}),
    ],'2026-11');
    expect(draft.rows.map(r=>[r.accountId,r.issues])).toEqual([
      ['clean',[]],['missing',['missing-statement']],['gap',['opening-gap']],
      ['difference',['unexplained-difference']],['partial',['missing-breakdown']],
    ]);
    expect(draft.rows[0]).toMatchObject({changeMyrCents:12000,unexplainedMyrCents:0});
    expect(draft.rows[4].unexplainedMyrCents).toBeNull();
  });
  it('requires approval for exceptions, rejects stale input, and persists only the dated report',()=>{
    const accounts=[account('a',[row()]),account('b')];const draft=buildMonthClose(accounts,'2026-11');
    expect(saveMonthClose([],accounts,draft,false,now)).toBeNull();
    expect(saveMonthClose([], [account('a',[row({closingMyrCents:113000})]),account('b')],draft,true,now)).toBeNull();
    const result=saveMonthClose([],accounts,draft,true,now);
    expect(result?.[0]).toMatchObject({month:'2026-11',reviewedAt:now,reviewedWithExceptions:true});
    expect(accounts[0].baseCurrencyValue).toBe(999);
    expect(saveMonthClose(result!,accounts,draft,true,now)).toBeNull();
    expect(saveMonthClose([], [account('b')],buildMonthClose([account('b')],'2026-11'),true,now)).toBeNull();
  });
});

it('distinguishes a saved month-end balance from an absent statement', () => {
  const saved=account('cash',[],{stashAwayStatement:{portfolioName:'Cash',statementUsdMyr:null,anchor:{
    asOf:'2026-11-30',verifiedMyr:123.45,holdings:[],cash:[{currency:'MYR',amount:123.45}],
  }}});
  expect(buildMonthClose([saved,account('missing')],'2026-11').rows.map(x=>x.issues))
    .toEqual([['balance-only'],['missing-statement']]);
  const eligible = buildMonthClose([saved,account('full',[row()])],'2026-11');
  expect(saveMonthClose([], [saved,account('full',[row()])],eligible,true,now)?.[0].rows[0].statement).toBeNull();
});
