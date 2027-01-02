import {useState} from 'react';
export function ManagedRecoverySettings({enabled,hasFreshPassword,onChange,onSignIn}:{enabled:boolean;hasFreshPassword:boolean;onChange:(enabled:boolean)=>Promise<void>;onSignIn?:()=>void}) {
 const [confirm,setConfirm]=useState(false),[accepted,setAccepted]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const close=()=>{setConfirm(false);setAccepted(false);setError('');};
 return <div className="card">
  <div className="row" style={{justifyContent:'space-between',alignItems:'center',gap:8}}><h2 style={{fontSize:16,margin:0}}>Automatic password recovery</h2><span className={enabled?'chip sm ok':'chip sm'}>{enabled?'Enabled':'Private mode'}</span></div>
  <p className="muted small">{enabled?'Your account can recover the same encrypted data after a password reset.':'Optional: keep access to your data even if you forget your password.'}</p>
  <p className="muted small">Your financial records stay encrypted. With managed recovery, the platform can recover your data key after account verification. Private mode does not give the platform this ability.</p>
  {!confirm?<button type="button" className="btn ghost sm" onClick={()=>{setConfirm(true);setError('')}}>{enabled?'Disable automatic recovery':'Enable automatic recovery'}</button>:
   <div className="notice" style={{marginTop:8}}>
    {enabled?<p className="small">Switch back to private mode. Password resets may lock your data again. {hasFreshPassword?'Your current login will be used to encrypt your data.':'Sign in again first to verify the current password.'}</p>:
     <label className="recovery-ack"><input type="checkbox" checked={accepted} disabled={busy} onChange={e=>setAccepted(e.target.checked)}/><span>I consent to NekoPocket storing a protected recovery key for my account, so authenticated account recovery can open my data.</span></label>}
    {enabled&&!hasFreshPassword?<button type="button" className="btn" onClick={onSignIn}>Sign in again</button>:
     <button className="btn" type="button" disabled={busy||(!enabled&&!accepted)} onClick={async()=>{setBusy(true);setError('');try{await onChange(!enabled);close()}catch(e){setError(e instanceof Error?e.message:'Recovery settings could not be changed.')}finally{setBusy(false)}}}>{busy?'Securing data…':enabled?'Confirm disable':'Confirm enable'}</button>}
    <button type="button" className="link" disabled={busy} onClick={close}>Cancel</button>
   </div>}
   {error&&<p className="err" role="alert">{error}</p>}
 </div>;
}
