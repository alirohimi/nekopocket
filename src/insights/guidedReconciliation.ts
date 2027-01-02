import type {InvestmentAccount,InvestmentHolding,QuoteSnapshot,VaultBlob} from '../domain/types';
import {buildPortfolio,calibrateAccountNavFactor,calibrateRoboSleeves,isMarketQuote} from '../ai/portfolio';
import {quoteForHolding} from '../services/quoteIdentity';
import {recordAutoTrackSample} from './autotrack';
import {reconcileContributions} from './contributionAccounting';
import {portfolioPnl} from './autoinvest';
import {selectInvestmentValuation} from './portfolioStatementValue';

export type GuidedEvidence={base:string;quotes:Record<string,QuoteSnapshot>;rates:Record<string,number>;allowCalibration:boolean};
export type GuidedPosition={id:string;units:number;averageEntryPrice?:number};
export type GuidedRequest={accountId:string;commandId:string;expectedKey:string;confirmed:boolean;mode:'broker-value'|'holdings';brokerValueBase?:number;positions?:GuidedPosition[];newCash?:{currency:string;amount:number}};
type GuidedPreview={accountName:string;previousValue:number;valueBase:number;capitalBase:number;profitBase:number|null;coveredBase:number;tracked:boolean;estimated:boolean};
export type GuidedResult={ok:true;vault:VaultBlob;preview:GuidedPreview}|{ok:false;error:string};
const finite=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=1e12;
const positive=(v:unknown):v is number=>finite(v)&&v>0;
const par=(h:InvestmentHolding)=>h.assetClass==='cash'||h.assetClass==='mmf';
const money=(v:number)=>Math.round(v*100)/100;
export const guidedMode=(account:InvestmentAccount)=>account.accountType==='robo'||account.accountType==='cash'?'broker-value':'holdings';
export function guidedSnapshotKey(vault:VaultBlob,accountId:string):string {
 const a=vault.accounts.find(x=>x.id===accountId);
 return JSON.stringify([vault.prefs.baseCurrency,a,vault.holdings.filter(h=>h.accountId===accountId).map(h=>{
  const {currentPriceLocal,currentPriceBase,marketPriceSymbol,...position}=h;return position;
 }), (vault.contributions??[]).filter(c=>c.accountId===accountId)]);
}
export function pendingForAccount(vault:VaultBlob,account:InvestmentAccount,now:number){
 const ledger=vault.contributions??[];
 const status=reconcileContributions(account,ledger,now).statuses;
 return ledger.filter(c=>c.accountId===account.id&&status[c.id]&&status[c.id]!=='covered');
}
export function guidedCashCurrency(vault:VaultBlob,accountId:string){
 const assets=vault.holdings.filter(h=>h.accountId===accountId&&!par(h));const currencies=[...new Set(assets.map(h=>h.holdingCurrency))];
 return currencies.length===1?currencies[0]:vault.prefs.baseCurrency;
}
function portfolioFor(v:VaultBlob,e:GuidedEvidence,now:number){
 return buildPortfolio(v.accounts,v.holdings,e.quotes,e.base,c=>c===e.base?1:e.rates[c]??NaN,now,v.contributions??[]);
}
function valuationFor(v:VaultBlob,e:GuidedEvidence,now:number){
 const portfolio=portfolioFor(v,e,now);
 const pnl=portfolioPnl(portfolio,v.accounts,v.contributions??[],{now,rateToBase:c=>c===e.base?1:e.rates[c]??NaN});
 return selectInvestmentValuation(pnl.accounts,portfolio,e.base,v.contributions??[],null,now);
}
function previewFor(v:VaultBlob,a:InvestmentAccount,e:GuidedEvidence,now:number,previousValue:number,coveredBase:number,tracked:boolean):GuidedPreview {
 const row=valuationFor(v,e,now).accounts.find(x=>x.account.id===a.id);
 return {accountName:a.platformName,previousValue,valueBase:money(row?.valueBase??0),capitalBase:money(row?.capitalBase??a.initialDepositBase??0),profitBase:row?.pnlBase==null?null:money(row.pnlBase),coveredBase:money(coveredBase),tracked,estimated:tracked||row?.provenance.stale===true};
}
/** Pure, snapshot-bound and idempotent. No deposit, withdrawal or trade is
 * created. Caller must present the preview before applying this transition. */
export function prepareGuidedReconciliation(vault:VaultBlob,request:GuidedRequest,e:GuidedEvidence,now:number):GuidedResult{
 const fail=(error:string):GuidedResult=>({ok:false,error});
 const account=vault.accounts.find(a=>a.id===request.accountId);
 if(!account||account.isSubView||!request.commandId||!Number.isFinite(now)||now<=0||e.base!==vault.prefs.baseCurrency)return fail('The account or currency changed. Reopen the update.');
 if(account.lastBalanceUpdateId===request.commandId)return {ok:true,vault,preview:previewFor(vault,account,e,now,0,0,!account.brokerValueBase)};
 if(request.expectedKey!==guidedSnapshotKey(vault,account.id))return fail('This account changed since you opened the form. Reopen to review the latest data.');
 if(request.mode!==guidedMode(account))return fail('Choose the balance update appropriate to this account.');
 const holdings=vault.holdings.filter(h=>h.accountId===account.id);
 if(!holdings.length)return fail('Add a holding to this account before updating.');
 const pending=pendingForAccount(vault,account,now);
 if(pending.some(c=>!positive(c.amountBase)||!Number.isFinite(c.date)||c.date<=0||c.date>now))return fail('A pending contribution has an invalid date or amount. Review it before reconciling.');
 if(pending.length&&!request.confirmed)return fail('Confirm that all pending deposits are already included in the broker balance, or leave them pending.');
 const coveredBase=pending.reduce((s,c)=>s+c.amountBase,0);
 const ids=new Set(pending.map(c=>c.id));
 const contributions=(vault.contributions??[]).map(c=>ids.has(c.id)?{...c,valuationIncluded:true}:c);
 const initial=portfolioFor(vault,e,now).byAccount.find(l=>l.account.id===account.id);
 const previous=valuationFor(vault,e,now).accounts.find(l=>l.account.id===account.id)?.valueBase??0;
 const nextAccount:InvestmentAccount={...account,lastUpdated:now,lastBalanceUpdateId:request.commandId};
 const drafts=new Map<string,InvestmentHolding>();
 let newHolding:InvestmentHolding|undefined,tracked=true;
 const rate=(cur:string)=>cur===e.base?1:e.rates[cur]??NaN;
 const clearBroker=()=>{delete nextAccount.brokerValueBase;delete nextAccount.brokerValueAt;delete nextAccount.brokerRefFxRate;delete nextAccount.brokerCurrency;};
 if(request.mode==='broker-value'){
   if(!positive(request.brokerValueBase))return fail('Enter the positive current total shown by your broker.');
   const target=money(request.brokerValueBase);
   if(target<=0)return fail('Enter a broker balance of at least 0.01.');
   const allVerified=e.allowCalibration&&!!initial&&initial.lines.every(l=>l.ok&&!l.priceUnverified&&(par(l.holding)||isMarketQuote(l.quote)));
   const sleeves=holdings.filter(h=>h.isAllocation);
   // A mixed sleeve/share portfolio needs the existing advanced calibration,
   // rather than guessing two interacting NAV multipliers.
   if(allVerified&&sleeves.length===0&&account.accountType==='robo'){
     const factor=calibrateAccountNavFactor(initial!.lines,account.navFactor,target);
     if(factor!=null){nextAccount.navFactor=factor;clearBroker();}else tracked=false;
   }else if(allVerified&&sleeves.length===holdings.length&&account.accountType==='robo'){
     const patches=calibrateRoboSleeves(sleeves.map(h=>{const q=quoteForHolding(h,e.quotes);return {id:h.id,assetClass:h.assetClass,allocationPct:h.allocationPct??0,livePrice:q?.price??0,refPrice:h.refPrice??0,quoteCurrency:q?.currency??h.holdingCurrency,curFxRate:rate(q?.currency??h.holdingCurrency)};}),account.initialDepositBase??0,target,e.base);
     if(patches){for(const {id,...patch} of patches){const h=sleeves.find(x=>x.id===id)!;drafts.set(id,{...h,...patch});}clearBroker();delete nextAccount.navFactor;}else tracked=false;
   }else tracked=false;
   // Record the dated broker observation for reconciliation and drift.
   nextAccount.calibHistory=recordAutoTrackSample(account.calibHistory,{at:now,brokerValueBase:target,predictedValueBase:initial?.valueBase??0,depositBase:account.initialDepositBase??0});
   if(!tracked){
     nextAccount.brokerValueBase=target;nextAccount.brokerValueAt=now;
     if(account.brokerCurrency&&positive(rate(account.brokerCurrency)))nextAccount.brokerRefFxRate=rate(account.brokerCurrency);
     else delete nextAccount.brokerRefFxRate;
   }
 }else{
   if(holdings.some(h=>h.isAllocation))return fail('This account has allocation sleeves. Use managed balance sync instead.');
   const positions=request.positions??[];
   if(positions.length!==holdings.length||new Set(positions.map(x=>x.id)).size!==holdings.length)return fail('Enter the actual balance for every existing position.');
   for(const h of holdings){
     const p=positions.find(x=>x.id===h.id);
     if(!p||!finite(p.units)||!positive(rate(h.holdingCurrency)))return fail('Enter a valid quantity and supported currency for each position.');
     if(!par(h)&&(!finite(p.averageEntryPrice)||(p.units>0&&!positive(p.averageEntryPrice))))return fail('Enter the actual weighted average purchase price for each asset.');
     drafts.set(h.id,{...h,units:p.units,averageEntryPrice:par(h)?1:p.averageEntryPrice!});
   }
   const currency=guidedCashCurrency(vault,account.id);
   const haveCash=holdings.some(h=>h.assetClass==='cash'&&h.holdingCurrency===currency);
   // Require a current cash amount even when it is zero. Otherwise funded and
   // partially-filled orders are invisible to the portfolio.
   if(haveCash&&request.newCash!==undefined)return fail('Update the existing cash balance; do not create a duplicate.');
   if(!haveCash){
    if(!request.newCash||request.newCash.currency!==currency||!finite(request.newCash.amount)||!positive(rate(currency)))return fail('Enter the total cash balance, including funds reserved for open orders (zero if none).');
    if(request.newCash.amount>0){
     const id='guided-cash-'+request.commandId;
     if(vault.holdings.some(h=>h.id===id))return fail('This update was already applied or its identifier is in use.');
     newHolding={id,accountId:account.id,symbol:'CASH',assetClass:'cash',holdingCurrency:currency,units:request.newCash.amount,averageEntryPrice:1,currentPriceLocal:1,currentPriceBase:rate(currency)};
    }
   }
   clearBroker();delete nextAccount.navFactor;nextAccount.holdingsUnitsUpdatedAt=now;
 }
 const next:VaultBlob={...vault,accounts:vault.accounts.map(a=>a.id===account.id?nextAccount:a),holdings:[...vault.holdings.map(h=>drafts.get(h.id)??h),...(newHolding?[newHolding]:[])],contributions,updatedAt:now};
 if(request.mode==='holdings'){
   const line=portfolioFor(next,e,now).byAccount.find(l=>l.account.id===account.id);
   if(!line||line.lines.some(l=>l.holding.units>0&&(!l.ok||l.priceUnverified)))return fail('A held asset has no verified price or FX rate yet. Refresh prices and retry.');
 }
 let preview=previewFor(next,nextAccount,e,now,previous,coveredBase,tracked);
 // If mixed or missing evidence prevents an exact managed calibration, use
 // authoritative recorded broker balance instead of silently drifting today.
 if(request.mode==='broker-value'&&Math.abs(preview.valueBase-money(request.brokerValueBase!))>0.011){
   tracked=false;nextAccount.brokerValueBase=money(request.brokerValueBase!);nextAccount.brokerValueAt=now;
   delete nextAccount.brokerRefFxRate;delete nextAccount.brokerCurrency;
   preview=previewFor(next,nextAccount,e,now,previous,coveredBase,tracked);
   if(Math.abs(preview.valueBase-money(request.brokerValueBase!))>0.011)return fail('Unable to match the recorded broker total. Review the account balance.');
 }
 return {ok:true,vault:next,preview};
}
