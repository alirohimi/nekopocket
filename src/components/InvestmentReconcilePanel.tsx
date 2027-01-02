import {useState} from 'react';
import type {VaultBlob,InvestmentHolding} from '../domain/types';
import {formatMoney} from '../domain/enums';
import {guidedCashCurrency,guidedMode,guidedSnapshotKey,pendingForAccount,prepareGuidedReconciliation,type GuidedEvidence,type GuidedRequest} from '../insights/guidedReconciliation';
import {Modal} from './Sheet';

const par=(h:InvestmentHolding)=>h.assetClass==='cash'||h.assetClass==='mmf';
const parse=(s:string)=>s.trim()===''?NaN:Number(s);
const money=(n:number,base:string)=>formatMoney(n,base);
export function PendingContributionCard({vault,onOpen}:{vault:VaultBlob;onOpen:(id:string)=>void}){
 const now=Date.now(),base=vault.prefs.baseCurrency;
 const rows=vault.accounts.filter(a=>!a.isSubView).map(a=>({account:a,pending:pendingForAccount(vault,a,now)})).filter(r=>r.pending.length);
 if(!rows.length)return null;
 const total=rows.reduce((sum,r)=>sum+r.pending.reduce((n,c)=>n+c.amountBase,0),0);
 return <section className="card guided-reconcile-card" aria-label="Pending contributions">
   <div className="card-head"><div><h2>Pending contributions</h2><div className="small muted">Update the actual broker balance when credited.</div></div><strong>{money(total,base)}</strong></div>
   <div className="list">{rows.map(({account,pending})=><div className="item guided-reconcile-row" key={account.id}>
     <div className="grow"><div className="title">{account.platformName}</div><div className="meta">{money(pending.reduce((n,c)=>n+c.amountBase,0),base)} · {pending.length} pending</div></div>
     <button className="btn sm" type="button" onClick={()=>onOpen(account.id)}>Update &amp; reconcile</button>
   </div>)}</div>
 </section>;
}

type Props={vault:VaultBlob;accountId:string;evidence:GuidedEvidence;onCommit:(request:GuidedRequest,evidence:GuidedEvidence)=>string|undefined;onClose:()=>void;syncState?:string};
export function InvestmentReconcileDialog({vault,accountId,evidence,onCommit,onClose,syncState}:Props){
 const account=vault.accounts.find(a=>a.id===accountId);
 const holdings=vault.holdings.filter(h=>h.accountId===accountId);
 const base=vault.prefs.baseCurrency;
 const [expectedKey]=useState(()=>guidedSnapshotKey(vault,accountId));
 const [commandId]=useState(()=>crypto.randomUUID());
 const [positions,setPositions]=useState(()=>Object.fromEntries(holdings.map(h=>[h.id,{units:String(h.units),average:String(h.averageEntryPrice)}])));
 const [brokerBalance,setBrokerBalance]=useState('');
 const [cash,setCash]=useState('');
 const [confirmed,setConfirmed]=useState(false);
 const [error,setError]=useState('');
 const [saving,setSaving]=useState(false);
 const [review,setReview]=useState<{request:GuidedRequest;evidence:GuidedEvidence;preview:Extract<ReturnType<typeof prepareGuidedReconciliation>,{ok:true}>['preview']}|null>(null);
 if(!account)return <Modal title="Update balance" onClose={onClose}><p>This account no longer exists.</p></Modal>;
 const saved=account.lastBalanceUpdateId===commandId;
 const stale=!saved&&guidedSnapshotKey(vault,accountId)!==expectedKey;
 const pending=pendingForAccount(vault,account,Date.now());
 const total=pending.reduce((n,c)=>n+c.amountBase,0);
 const mode=guidedMode(account);
 const cashCurrency=guidedCashCurrency(vault,accountId),haveCash=holdings.some(h=>h.assetClass==='cash'&&h.holdingCurrency===cashCurrency);
 const invalidate=()=>{setReview(null);setError('');};
 const setPos=(id:string,key:'units'|'average',value:string)=>{invalidate();setPositions(p=>({...p,[id]:{...p[id],[key]:value}}));};
 const preview=()=>{
  setError('');setReview(null);
  const request:GuidedRequest={accountId,commandId,expectedKey,confirmed,mode,...(mode==='broker-value'?{brokerValueBase:parse(brokerBalance)}:{
    positions:holdings.map(h=>({id:h.id,units:parse(positions[h.id]?.units??''),...(par(h)?{}:{averageEntryPrice:parse(positions[h.id]?.average??'')})})),
    ...(haveCash?{}:{newCash:{currency:cashCurrency,amount:parse(cash)}}),
  })};
  const result=prepareGuidedReconciliation(vault,request,evidence,Date.now());
  if(!result.ok){setError(result.error);return;}
  setReview({request,evidence,preview:result.preview});
 };
 const save=()=>{
  if(!review||saving||saved||stale)return;
  const issue=onCommit(review.request,review.evidence);
  if(issue){setError(issue);setReview(null);return;}
  setSaving(true);
 };
 return <Modal title={`Update balance · ${account.platformName}`} onClose={onClose}>
  {saved?<div role="status" className="guided-reconcile-success"><strong>Balance updated</strong><p>{syncState==='error'?'Your update is in memory only. Retry encrypted sync before closing the app.':syncState==='synced'?'Encrypted vault synced.':'Saving to your encrypted vault…'}</p><button type="button" className="btn" onClick={onClose}>Done</button></div>:<>
  {pending.length>0&&<div className="subpanel"><strong>{money(total,base)} pending</strong><div className="small muted">Only reconcile after the money is credited and included in the balance below. Do not log it again.</div></div>}
  <div className="guided-reconcile-fields">
   {mode==='broker-value'?<label className="field"><span>Current broker balance ({base})</span><input aria-label="Current broker balance" type="number" min="0" step="any" inputMode="decimal" placeholder="Total shown by broker" value={brokerBalance} disabled={saving||stale} onChange={e=>{invalidate();setBrokerBalance(e.target.value);}}/><small className="muted">Enter the total account value, including credited cash, not the contribution amount.</small></label>:<>
    <p className="small muted">Enter total holdings after any actual fills, not just the new purchase. Cash includes funds reserved for open orders.</p>
    {holdings.map(h=><div className="subpanel guided-position" key={h.id}>
      <strong>{h.symbol} · {h.holdingCurrency}</strong>
      <label className="field"><span>{par(h)?`Total balance (${h.holdingCurrency})`:'Total units'}</span>
       <input aria-label={par(h)?`Total ${h.holdingCurrency} ${h.symbol} balance`:`Total ${h.symbol} units`} type="number" min="0" step="any" inputMode="decimal" disabled={saving||stale} value={positions[h.id]?.units??''} onChange={e=>setPos(h.id,'units',e.target.value)}/></label>
      {!par(h)&&<label className="field"><span>Average buy price ({h.holdingCurrency})</span><input aria-label={`Average ${h.symbol} buy price`} type="number" min="0" step="any" inputMode="decimal" value={positions[h.id]?.average??''} disabled={saving||stale} onChange={e=>setPos(h.id,'average',e.target.value)}/><small className="muted">Weighted average cost for all units, including applicable fees.</small></label>}
    </div>)}
    {!haveCash&&<label className="field"><span>Total {cashCurrency} cash</span><input aria-label={`Total ${cashCurrency} cash`} type="number" min="0" step="any" inputMode="decimal" value={cash} placeholder="0 if none" disabled={saving||stale} onChange={e=>{invalidate();setCash(e.target.value);}}/><small className="muted">Include available cash and funds reserved for open orders.</small></label>}
   </>}
   {pending.length>0&&<label className="guided-confirm"><input type="checkbox" checked={confirmed} disabled={saving||stale} onChange={e=>{invalidate();setConfirmed(e.target.checked);}}/><span>Confirm all {money(total,base)} pending deposits are credited and included in the updated balance.</span></label>}
   {stale&&<p role="alert" className="small neg">This account changed. Close and reopen to review the latest data.</p>}
   {error&&<p role="alert" className="small neg">{error}</p>}
   {review&&!stale&&<div className="subpanel guided-preview" aria-label="Balance update preview">
    <h4>Review update</h4>
    <div className="row"><span>Previous recorded value</span><strong>{money(review.preview.previousValue,base)}</strong></div>
    <div className="row"><span>{review.preview.tracked?'Updated estimated value':'Updated broker value'}</span><strong>{money(review.preview.valueBase,base)}</strong></div>
    <div className="row"><span>Net deposits (unchanged)</span><strong>{money(review.preview.capitalBase,base)}</strong></div>
    <div className="row"><span>{review.preview.tracked?'Estimated P&L':'P&L'}</span><strong>{review.preview.profitBase===null?'—':money(review.preview.profitBase,base)}</strong></div>
    {review.preview.coveredBase>0&&<div className="row"><span>Pending deposits to reconcile</span><strong>{money(review.preview.coveredBase,base)}</strong></div>}
    <p className="small muted">{review.preview.tracked?'Values follow verified or cached market prices; broker fees and timing may differ.':'Recorded broker balance; refresh from your broker when it changes.'} No new contribution or trade.</p>
   </div>}
  </div>
  <div className="guided-reconcile-actions">
    <button type="button" className="btn ghost" onClick={onClose}>{saving?'Close':'Cancel'}</button>
    {review?<button type="button" className="btn" disabled={saving||stale} onClick={save}>{saving?'Saving…':pending.length?'Save & reconcile':'Save balance'}</button>:<button type="button" className="btn" disabled={saving||stale} onClick={preview}>Preview update</button>}
  </div>
  </>}
 </Modal>;
}
