import { useState } from 'react';
import type { VaultStatus } from '../store/store';

/** Deliberate account-owner choice; no reset/erase behind a login. */
export function ArchiveLockedVault({onArchive,onReady,disabled=false}:{onArchive:()=>Promise<VaultStatus>;onReady:()=>void;disabled?:boolean}) {
 const [open,setOpen]=useState(false),[accepted,setAccepted]=useState(false),[working,setWorking]=useState(false),[error,setError]=useState('');
 if(!open)return <button type="button" className="link" style={{display:'block',margin:'12px auto 0'}} disabled={disabled} onClick={()=>setOpen(true)}>I forgot my previous password</button>;
 return <div className="notice" style={{marginTop:16}}>
  <h2 style={{fontSize:17}}>Continue with your new password</h2>
  <p>Your old data will remain encrypted in an archive. Your new vault starts empty. If another device is still open, back up your data there first.</p>
  <label className="recovery-ack"><input type="checkbox" checked={accepted} onChange={e=>setAccepted(e.target.checked)} disabled={working||disabled}/><span>I understand my old data won't appear in the new vault unless I can recover the previous encryption key.</span></label>
  <button className="btn" type="button" style={{width:'100%',marginTop:8}} disabled={!accepted||disabled||working} onClick={async()=>{if(!accepted||working)return;setWorking(true);setError('');try{const result=await onArchive();if(result==='unlocked')onReady();else setError('Could not confirm recovery. Please sign in again and retry.');}catch{setError('Could not confirm recovery. No data has been erased.');}finally{setWorking(false);}}}>{working?'Securing old data…':'Archive old data and continue'}</button>
  <button type="button" className="link" disabled={working} onClick={()=>{setOpen(false);setAccepted(false);setError('')}}>Cancel</button>
  {error&&<p className="err" role="alert">{error}</p>}
 </div>;
}
