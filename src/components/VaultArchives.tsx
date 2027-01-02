import { useEffect, useRef, useState } from 'react';
import { downloadVaultArchive, listVaultArchives, type VaultArchive } from '../services/cloudVault';
import { decryptVault } from '../security/vault';
import type { VaultBlob } from '../domain/types';

/** Old accounts are never silently restored over current data. Archives can be
 * exported encrypted, or decrypted locally if the user later recovers the key. */
export function recoveredFinancialData(v:VaultBlob){
 return {schema:v.schema,createdAt:v.createdAt,updatedAt:v.updatedAt,expenses:v.expenses,categories:v.categories,accounts:v.accounts,holdings:v.holdings,budgets:v.budgets,recurring:v.recurring,liabilities:v.liabilities,assets:v.assets,dividends:v.dividends,disposals:v.disposals,emergency:v.emergency,netWorthHistory:v.netWorthHistory,savingsGoals:v.savingsGoals,autoInvests:v.autoInvests,salary:v.salary,contributions:v.contributions,accountHistory:v.accountHistory,monthCloseReports:v.monthCloseReports};
}
export function VaultArchives({scope}:{scope:string}) {
 const active=useRef(true);
 useEffect(()=>{active.current=true;return()=>{active.current=false}},[scope]);
 const [rows,setRows]=useState<VaultArchive[]>([]);
 const [selected,setSelected]=useState<number|null>(null),[previous,setPrevious]=useState('');
 const [message,setMessage]=useState(''),[busy,setBusy]=useState(false);
 useEffect(()=>{let alive=true;setRows([]);setSelected(null);setPrevious('');if(scope!=='local')void listVaultArchives(scope).then(r=>{if(alive)setRows(r)}).catch(()=>{});return()=>{alive=false}},[scope]);
 if(!rows.length)return null;
 const save=(name:string,data:unknown)=>{const href=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}));const a=document.createElement('a');a.href=href;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(href),1000);};
 return <div className="card"><h2 style={{fontSize:16}}>Previous encrypted data</h2><p className="muted small">These archives were preserved during account recovery. Your current vault is separate.</p>
 {rows.map(row=><div key={row.v} style={{marginBottom:12}}>
 <p>{new Date(row.archived_at).toLocaleDateString()}</p>
 <div className="row" style={{flexWrap:'wrap',gap:8}}>
 <button className="btn ghost sm" disabled={busy} onClick={async()=>{setBusy(true);setMessage('');try{const data=await downloadVaultArchive(scope,row.v);if(active.current)save('nekopocket-encrypted-archive-'+row.v+'.json',data);}catch{setMessage('Could not download archive. Try again.')}finally{setBusy(false)}}}>Download encrypted archive</button>
 <button className="link" disabled={busy} onClick={()=>{setSelected(row.v);setPrevious('');setMessage('')}}>Recover an archive</button></div>
 {selected===row.v&&<div style={{marginTop:8}}><p className="muted small">If you find the previous password, export the old data locally. This does not replace anything in your current vault. The recovered JSON contains financial records, not connection keys or AI credentials. Save it somewhere secure.</p><label className="field"><span>Previous vault password</span><input type="password" autoComplete="off" value={previous} onChange={e=>setPrevious(e.target.value)}/></label>
 <button className="btn ghost sm" disabled={busy||!previous} onClick={async()=>{setBusy(true);setMessage('');try{const data=await decryptVault<VaultBlob>(await downloadVaultArchive(scope,row.v),previous);if(!active.current)return;save('nekopocket-recovered-data-'+row.v+'.json',recoveredFinancialData(data));setMessage('Old data exported. Current vault unchanged.');setPrevious('');setSelected(null)}catch{setMessage('Could not unlock the archive. Check your previous password.')}finally{setBusy(false)}}}>Export recovered data</button></div>}
 </div>)}
 {message&&<p role="status">{message}</p>}
 </div>;
}
