import type {CoachContext} from '../ai/coach';
import {computeCapitalDeployment, effectiveAssetClass, resolveTargetBucketKey, type DeploymentHoldingInput, type CapitalDeploymentPlan} from './rebalance';

type DeploymentContext = Pick<CoachContext,'portfolio'|'valuation'|'prefs'|'accounts'|'holdings'|'emergency'>;
export type AccountAwarePlan = CapitalDeploymentPlan & {mode:'account'|'class'};

/** The displayed investment valuation is the source of truth for deposit planning.
 * Holdings are proportional estimates when the recorded balance differs. */
export function eligibleDeploymentHoldings(ctx:DeploymentContext) {
  const {portfolio,valuation}=ctx;
  if(!portfolio || portfolio.baseCurrency!==ctx.prefs.baseCurrency || !Array.isArray(portfolio.byAccount)) return null;
  const excluded=new Set((ctx.emergency?.items??[]).filter(i=>i.kind==='account'&&i.accountId).map(i=>i.accountId));
  const inputs:DeploymentHoldingInput[]=[];
  let stale=portfolio.staleQuoteCount>0,statement=false;
  const ids=new Set<string>();
  for(const account of ctx.accounts??[]){
    if(account.isSubView||account.accountType==='cash'||excluded.has(account.id))continue;
    const holdings=(ctx.holdings??[]).filter(h=>h.accountId===account.id);
    const current=portfolio.byAccount.find(row=>row.account.id===account.id);
    const value=valuation?.accounts.find(row=>row.account.id===account.id);
    if(valuation&&!value)return null;
    if(value?.statementValuationDate||value?.provenance.source==='broker-statement')statement=true;
    if(value?.provenance.stale||value?.provenance.source==='market-estimate')stale=true;
    if((value?.contributionReconciliation?.reviewBase??0)>0)return null;
    const total=value?.valueBase??current?.valueBase;
    const pending=value?.contributionReconciliation?.pendingBase??0;
    if(total==null||!Number.isFinite(total)||total<0)return null;
    if(!holdings.length){if(total>0)return null;continue;}
    if(!current||!Array.isArray(current.lines))return null;
    const raw:number[]=[];
    for(const h of holdings){
      if(!h.id||ids.has(h.id))return null;
      ids.add(h.id);
      const line=current.lines.find(row=>row.holding.id===h.id);
      if(!line||!Number.isFinite(line.valueBase)||line.valueBase<0)return null;
      const empty=!h.isAllocation&&h.units===0&&line.valueBase===0;
      if(!empty&&(!line.ok||line.priceUnverified))return null;
      raw.push(line.valueBase);
    }
    const sum=raw.reduce((s,v)=>s+v,0);
    if(!Number.isFinite(sum)||(sum<=0&&total>0))return null;
    if(pending<0||pending>total+.005)return null;
    const scale=sum>0?Math.max(0,total-pending)/sum:0;
    holdings.forEach((h,i)=>inputs.push({id:h.id,accountId:account.id,accountName:account.platformName,symbol:h.symbol,assetClass:h.assetClass,valueBase:raw[i]*scale,accountType:account.accountType,allocationPct:h.isAllocation?h.allocationPct:undefined}));
    if(pending>0){
      const id='pending-contribution:'+account.id;
      if(ids.has(id)||(ctx.holdings??[]).some(h=>h.id===id))return null;
      ids.add(id);
      inputs.push({id,accountId:account.id,accountName:account.platformName,symbol:'Unreconciled contribution',assetClass:'cash',valueBase:pending,accountType:account.accountType,allocationPct:0,isPendingContribution:true});
    }
  }
  return inputs.length&&inputs.some(h=>h.valueBase>0)?{inputs,stale,statement}:null;
}

/** Largest-remainder cent rounding; the displayed deposits sum to the budget. */
function cents(values:number[],total:number):number[]|null{
  const raw=values.map(v=>Math.max(0,v)*100), units=raw.map(Math.floor);
  const remaining=Math.round(total*100)-units.reduce((s,v)=>s+v,0);
  const order=raw.map((v,i)=>({i,rem:v-units[i]})).sort((a,b)=>b.rem-a.rem||a.i-b.i);
  if(!Number.isSafeInteger(remaining)||remaining<0||remaining>order.length)return null;
  for(let i=0;i<remaining;i++)units[order[i].i]++;
  return units.map(v=>v/100);
}
/** A managed portfolio is one executable deposit. Only group accounts when
 * every target class maps uniquely and no other investment is unassigned.
 * Otherwise retain the asset-class planner instead of inventing preferences. */
export function computeAccountAwareDeployment(holdings:DeploymentHoldingInput[],weights:Record<string,number>,amount:number):AccountAwarePlan|null{
  if(!Number.isFinite(amount)||amount<0||amount>1e12||holdings.some(h=>!Number.isFinite(h.valueBase)||h.valueBase<0||h.valueBase>1e12))return null;
  amount=Math.round(amount*100)/100;
  const base=computeCapitalDeployment(holdings,weights,amount);
  if(!base)return null;
  const fallback:AccountAwarePlan={...base,mode:'class'};
  const targets=Object.entries(weights).filter(([,w])=>Number.isFinite(w)&&w>0);
  const sum=targets.reduce((n,[,w])=>n+w,0);
  const keys=targets.map(([k])=>k);
  const groups=new Map<string,DeploymentHoldingInput[]>();
  const owners=new Map<string,Set<string>>(keys.map(k=>[k,new Set()]));
  for(const h of holdings){
    const group=groups.get(h.accountId)??[];group.push(h);groups.set(h.accountId,group);
    const cls=effectiveAssetClass(h.symbol,h.assetClass);
    const key=resolveTargetBucketKey(cls,keys);
    if(key)owners.get(key)!.add(h.accountId);
    else if(cls!=='cash'&&cls!=='mmf')return fallback;
  }
  if([...owners.values()].some(s=>s.size!==1))return fallback;
  const accountWeights:Record<string,number>=Object.create(null);
  for(const [key,w] of targets){
    const owner=[...owners.get(key)!][0];
    accountWeights[owner]=(accountWeights[owner]??0)+w/sum;
  }
  if([...groups.keys()].some(id=>!(accountWeights[id]>0)))return fallback;
  const hasManagedMulti=[...groups].some(([id,group])=>group.every(h=>h.accountType==='robo')&&[...owners.values()].filter(s=>s.has(id)).length>1);
  if(!hasManagedMulti)return fallback;
  // Do not group a self-directed account with independently tradable target classes.
  if([...groups].some(([id,group])=>[...owners.values()].filter(s=>s.has(id)).length>1&&!group.every(h=>h.accountType==='robo')))return fallback;
  const synthetic=[...groups].map(([id,group])=>({id,accountId:id,accountName:group[0].accountName,symbol:id,assetClass:id,valueBase:group.reduce((s,h)=>s+h.valueBase,0)}));
  const grouped=computeCapitalDeployment(synthetic,accountWeights,amount);
  if(!grouped)return fallback;
  const addByHolding:Record<string,number>={},addByClass:Record<string,number>={};
  const accountDeposits=cents(grouped.byAccount.map(a=>a.addBase),grouped.totalAddBase);
  if(!accountDeposits)return null;
  const byAccount=grouped.byAccount.map((a,accountIndex)=>{
    const addBase=accountDeposits[accountIndex];
    const group=groups.get(a.accountId)!;
    const configured=group.every(h=>h.allocationPct!=null&&Number.isFinite(h.allocationPct)&&h.allocationPct!>=0)
      &&group.some(h=>h.allocationPct!>0);
    const mix=group.map(h=>h.isPendingContribution?0:configured?h.allocationPct!:h.valueBase);
    const mixTotal=mix.reduce((s,v)=>s+v,0);
    if(!(mixTotal>0)&&addBase>0)return null;
    const sleeveDeposits=cents(mix.map(v=>mixTotal>0?addBase*v/mixTotal:0),addBase);
    if(!sleeveDeposits)return null;
    const items=group.map((h,i)=>{
      const cls=effectiveAssetClass(h.symbol,h.assetClass);
      const bucketKey=resolveTargetBucketKey(cls,keys)??cls;
      const add=sleeveDeposits[i];
      addByHolding[h.id]=add;addByClass[cls]=(addByClass[cls]??0)+add;
      return {holdingId:h.id,symbol:h.symbol,bucketKey,addBase:add};
    });
    const postBase=a.currentBase+addBase;
    return {...a,addBase,postBase,postPct:grouped.totalPostBase>0?postBase/grouped.totalPostBase*100:0,targetPct:accountWeights[a.accountId]*100,items};
  });
  if(byAccount.some(a=>a===null))return null;
  const projectedKeys=[...new Set([...keys,...holdings.map(h=>{const cls=effectiveAssetClass(h.symbol,h.assetClass);return resolveTargetBucketKey(cls,keys)??cls;})])];
  const buckets=projectedKeys.map(key=>{
    const hs=holdings.filter(h=>{const cls=effectiveAssetClass(h.symbol,h.assetClass);return (resolveTargetBucketKey(cls,keys)??cls)===key;});
    const currentBase=hs.reduce((s,h)=>s+h.valueBase,0);
    const addBase=hs.reduce((s,h)=>s+(addByHolding[h.id]??0),0);
    const postBase=currentBase+addBase;
    return {key,currentBase,addBase,postBase,targetPct:(weights[key]??0)/sum*100,
      currentPct:grouped.totalCurrentBase>0?currentBase/grouped.totalCurrentBase*100:0,
      postPct:grouped.totalPostBase>0?postBase/grouped.totalPostBase*100:0,
      addSharePct:grouped.totalAddBase>0?addBase/grouped.totalAddBase*100:0,
      holdings:hs.map(h=>({...h,assetClass:effectiveAssetClass(h.symbol,h.assetClass),currentBase:h.valueBase,addBase:addByHolding[h.id]??0,postBase:h.valueBase+(addByHolding[h.id]??0)}))};
  });
  const addByAccount=Object.fromEntries(byAccount.flatMap(a=>a?[[a.accountId,a.addBase]]:[]));
  return {...grouped,addByAccount,mode:'account',buckets,byAccount:byAccount.filter((a):a is NonNullable<typeof a>=>a!==null),addByHolding,addByClass};
}
