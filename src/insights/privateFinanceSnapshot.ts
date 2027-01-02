// Read-only, on-device facts. All values come from the same validated
// investable valuation / market target and reserve engines as the views.
import type {CoachContext} from '../ai/coach';
import {eligibleDeploymentHoldings} from './capitalDeployment';
import {buildMarketInsights,type MarketInsightsModel} from './marketInsights';
import {computeEmergency,type EmergencyResult} from './emergency';
import {formatMoney} from '../domain/enums';

export interface PrivateFinanceSnapshot {
 base:string;
 asOf:number;
 investments:number|null;
 pending:number;
 reserve:EmergencyResult|null;
 reserveStatus:'recorded'|'not-recorded'|'unavailable';
 combined:number|null;
 pnl:number|null;
 targets:MarketInsightsModel['targets'];
 estimated:boolean;
 scenarioPct:number|null;
}
const valid=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n)&&n>=0;
const cents=(x:number)=>Math.round(x*100)/100;
/** Reserve account values must use the selected broker/display valuation,
 * not the pre-reconciliation holdings total. Duplicate backing accounts and
 * unsupported currency conversions cannot be assumed to be zero. */
export function verifiedEmergencyReserve(ctx:CoachContext,now:number):EmergencyResult|null {
 const e=ctx.emergency;
 if(!e?.items.length)return null;
 const ids=new Set<string>(),backing=new Set<string>();
 const accounts=ctx.portfolio?.byAccount??[];
 const selected=ctx.valuation?.accounts;
 for(const item of e.items){
  if(!item.id||ids.has(item.id))return null;ids.add(item.id);
  if(item.kind==='account'){
   const id=item.accountId;
   if(!id||backing.has(id))return null;backing.add(id);
   const candidates=accounts.filter(a=>a.account.id===id);
   if(candidates.length!==1||candidates[0].account.isSubView||!valid(candidates[0].valueBase)||candidates[0].lines.some(l=>l.priceUnverified||!l.ok&&!(l.valueBase===0&&l.holding.units===0)))return null;
   const vals=selected?.filter(a=>a.account.id===id);
   if(selected&&(!vals||vals.length!==1||!valid(vals[0].valueBase)||(vals[0].contributionReconciliation?.reviewBase??0)>0||(vals[0].contributionReconciliation?.pendingBase??0)>0))return null;
  }else if(item.kind!=='manual'||!valid(item.amount)||typeof item.currency!=='string')return null;
 }
 const portfolio=ctx.portfolio?{...ctx.portfolio,byAccount:accounts.map(a=>{
  const chosen=selected?.find(v=>v.account.id===a.account.id);
  return chosen&&backing.has(a.account.id)?{...a,valueBase:chosen.valueBase}:a;
 })}:null;
 const result=computeEmergency({emergency:e,expenses:ctx.expenses,portfolio,accounts:ctx.accounts,fx:ctx.fx??null,base:ctx.prefs.baseCurrency,now});
 if(result.lines.length!==e.items.length||result.lines.some(l=>!valid(l.valueBase)||(l.kind==='account'?!l.live:l.valueLocal>0&&l.valueBase<=0))||!valid(result.reserve)||!valid(result.liquidValue)||result.liquidValue>result.reserve+.005)return null;
 return result;
}
export function buildPrivateFinanceSnapshot(ctx:CoachContext,now:number):PrivateFinanceSnapshot{
 const v=eligibleDeploymentHoldings(ctx),m=buildMarketInsights({...ctx,quotes:ctx.quotes??{}},now,{});
 const investments=m.totalBase!==null?cents(m.totalBase):null;
 const reserve=verifiedEmergencyReserve(ctx,now);
 const reserveStatus=reserve?'recorded':ctx.emergency?.items.length?'unavailable':'not-recorded';
 const combined=investments!==null&&reserve?cents(investments+reserve.reserve):null;
 const pending=v?v.inputs.filter(h=>h.isPendingContribution).reduce((s,h)=>s+h.valueBase,0):m.pendingBase;
 const eligibleIds=new Set(v?.inputs.map(h=>h.accountId)??[]);
 const valued=ctx.valuation?.accounts.filter(a=>eligibleIds.has(a.account.id))??[];
 let pnl:number|null=null;
 if(v&&!pending&&valued.length===eligibleIds.size&&valued.length>0&&new Set(valued.map(a=>a.account.id)).size===eligibleIds.size&&valued.every(row=>typeof row.pnlBase==='number'&&Number.isFinite(row.pnlBase)&&!row.provenance.provisional&&!row.contributionReconciliation?.reviewBase)){
  const value=valued.reduce((n,row)=>n+row.pnlBase!,0);if(Number.isFinite(value))pnl=cents(value);
 }
 return {base:ctx.prefs.baseCurrency,asOf:now,investments,pending:cents(pending),reserve,reserveStatus,combined,pnl,targets:m.targets,estimated:m.estimated,scenarioPct:m.scenarioPct};
}
export function renderCombinedAssets(s:PrivateFinanceSnapshot,lang:'en'|'id'):string{
 const id=lang==='id',money=(n:number)=>formatMoney(n,s.base,{locale:id?'id-ID':'en-US'});
 if(s.combined===null||s.investments===null||!s.reserve){
  const reason=s.reserveStatus==='not-recorded'?(id?'Dana darurat belum tercatat.':'Emergency reserve is not recorded.'):s.reserveStatus==='unavailable'?(id?'Nilai dana darurat belum lengkap atau belum terverifikasi.':'Emergency reserve value is unavailable or unverified.'):(id?'Valuasi investasi belum lengkap.':'Investment valuation is incomplete.');
  return (s.investments!==null?(id?`Investasi tercatat: **${money(s.investments)}**. `:`Recorded investments: **${money(s.investments)}**. `):'')+reason+' '+(id?'Aku tidak akan menebak total gabungan.':'I cannot verify the combined total.');
 }
 const reserve=s.reserve,total=s.combined,pct=(n:number)=>(total>0?n/total*100:0).toFixed(1)+'%';
 const rows=[id?`**Total aset tercatat termasuk dana darurat: ${money(total)}**.`:`**Combined recorded assets including emergency reserve: ${money(total)}**.`,'',
  id?'| Komponen | Nilai | Bobot |':'| Component | Value | Share |','| --- | ---: | ---: |',
  id?`| Investasi | ${money(s.investments)} | ${pct(s.investments)} |`:`| Investments | ${money(s.investments)} | ${pct(s.investments)} |`,
  id?`| Dana darurat | ${money(reserve.reserve)} | ${pct(reserve.reserve)} |`:`| Emergency reserve | ${money(reserve.reserve)} | ${pct(reserve.reserve)} |`,
  id?`| **Total** | **${money(total)}** | **100%** |`:`| **Total** | **${money(total)}** | **100%** |`,'',
  id?`Dana darurat yang ditandai likuid: **${money(reserve.liquidValue)}**.`:`Marked liquid within the emergency reserve: **${money(reserve.liquidValue)}**.`];
 if(s.pending>0)rows.push(id?`Kontribusi pending ${money(s.pending)} sudah termasuk dalam nilai investasi sebagai estimasi kas, bukan pembelian yang terkonfirmasi.`:`Pending contributions of ${money(s.pending)} are already included in investments as estimated cash, not confirmed purchases.`);
 rows.push(id?'Ini aset tercatat, bukan kekayaan bersih setelah utang. Valuasi bisa berupa estimasi atau catatan terakhir.':'This is combined recorded assets, not net worth after liabilities. Values can include estimates or last recorded balances.');
 return rows.join('\n');
}
export function renderInvestmentProfit(s:PrivateFinanceSnapshot,lang:'en'|'id'):string{
 const id=lang==='id',money=(n:number)=>formatMoney(n,s.base,{locale:id?'id-ID':'en-US'});
 return s.pnl===null?(id?'P/L investasi belum terverifikasi. Perbarui saldo broker dan rekonsiliasi kontribusi.':'Investment profit/loss is not verified. Update broker balances and reconcile contributions.'):(id?`**P/L investasi tercatat: ${money(s.pnl)}**. Dana darurat dihitung terpisah.`:`**Recorded investment profit/loss: ${money(s.pnl)}**. Emergency reserve is separate.`);
}

export function renderCombinedScenario(s:PrivateFinanceSnapshot,lang:'en'|'id'):string{
 const id=lang==='id';
 if(s.combined===null||s.investments===null||s.scenarioPct===null||!s.reserve)return id?'Simulasi gabungan belum terverifikasi.':'The combined scenario is not verified.';
 const loss=-s.scenarioPct/100*s.investments,percent=(100*loss/s.combined).toFixed(1)+'%',money=(n:number)=>formatMoney(n,s.base,{locale:id?'id-ID':'en-US'});
 return id?`Jika nilai dana darurat diasumsikan tetap, aset gabungan menjadi **${money(s.combined-loss)}**, turun ${percent}. Ini hanya ilustrasi; nilai dan akses pencairan cadangan dapat berubah.`:`Assuming the emergency reserve remains unchanged, combined assets would be **${money(s.combined-loss)}**, down ${percent}. This is illustrative; the reserve value and withdrawal access can also change.`;
}
