import {useState} from 'react';
import {nativeCaptureSetupSteps,pairingMode} from '../domain/nativeCaptureMode';
import {useVaultStore} from '../store/store';
import {nativeLiveCaptureVisible,nativeCaptureEnabled,nativeCaptureShortcutUrl,type NativeCapturePairing} from '../services/nativeCaptureClient';

export function NativeApplePaySetup(){
 const store=useVaultStore();
 if(!store.cloudSynced)return null;
 if(!nativeLiveCaptureVisible(store.isAdminUser)){
  if(!nativeCaptureEnabled('live'))return null;
  return <section className="apple-pay-card" aria-label="Apple Pay availability"><header className="apple-pay-title"><h3>Apple Pay</h3><span className="apple-pay-status">In testing</span></header><p className="small muted">Automatic capture is being tested before rollout. For now, import Apple Pay files or your bank statement below.</p></section>;
 }
 return <CaptureSetup key={store.scope}/>;
}

function CaptureSetup(){
 const store=useVaultStore();
 const [alias,setAlias]=useState('Apple Pay');
 const [consent,setConsent]=useState(false);
 const [busy,setBusy]=useState(false);
 const [adding,setAdding]=useState(false);
 const [message,setMessage]=useState('');
 const [armed,setArmed]=useState<string|null>(null);
 const devices=(store.vault?.nativeCapturePairings??[]).filter(p=>p.registered&&!p.revoked&&pairingMode(p)==='live');
 const pair=async()=>{setBusy(true);setMessage('');try{await store.pairNativeCapture(alias,'live');setConsent(false);setAdding(false);setMessage('Connection created. Copy its setup and install the Shortcut.');}catch{setMessage('Could not connect. Check your vault sync and try again.');}finally{setBusy(false);}};
 const copy=async(p:NativeCapturePairing)=>{try{await navigator.clipboard.writeText(JSON.stringify({deviceId:p.deviceId,writeToken:p.writeToken,accountAlias:p.alias}));setMessage('Setup copied. Paste it into your private Shortcut.');}catch{setMessage('Could not copy setup. Try again.');}};
 const revoke=async(p:NativeCapturePairing)=>{if(armed!==p.deviceId){setArmed(p.deviceId);return;}setBusy(true);setMessage('');try{await store.revokeNativeCapture(p.deviceId);setArmed(null);setMessage('Device disconnected.');}catch{setMessage('Could not disconnect. Try again.');}finally{setBusy(false);}};
 return <section className="apple-pay-card" data-native-live>
   <header className="apple-pay-title"><h3>Apple Pay</h3><span className="apple-pay-status">{devices.length?devices.length===1?'1 connection':devices.length+' connections':'Not connected'}</span></header>
   <p className="small muted">Capture payments using Apple Shortcuts. No extra app required.</p>
   {(!devices.length||adding)&&<div className="apple-pay-form">
     <label className="field" htmlFor="native-device-alias-live"><span>Card nickname</span><input id="native-device-alias-live" value={alias} onChange={e=>setAlias(e.target.value)} maxLength={60} placeholder="e.g. Maybank" autoComplete="off"/></label>
     <label className="apple-pay-consent"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/><span className="small">Allow selected payment details to be sent securely and encrypted on receipt. My private key stays in my vault. No card number, PIN, OTP or bank login is shared.</span></label>
     <button type="button" className="btn primary apple-pay-primary" disabled={!consent||busy||!alias.trim()} onClick={()=>void pair()}>{busy?'Connecting…':'Connect Apple Pay'}</button>
     {devices.length>0&&<button type="button" className="btn ghost" disabled={busy} onClick={()=>{setAdding(false);setConsent(false);}}>Cancel</button>}
   </div>}
   {devices.length>0&&<>
     <div className="apple-pay-devices">{devices.map(p=><div key={p.deviceId} className="apple-pay-device" data-live-device>
       <strong>{p.alias}</strong>
       <div className="apple-pay-device-actions"><button type="button" className="btn ghost sm" onClick={()=>void copy(p)}>Copy setup</button><button type="button" className="btn ghost sm" disabled={busy} onClick={()=>void revoke(p)}>{armed===p.deviceId?'Confirm disconnect':'Disconnect'}</button></div>
     </div>)}</div>
     <a className="btn primary apple-pay-primary" href={nativeCaptureShortcutUrl('live')} download>Download Shortcut</a>
     <details className="apple-pay-guide" open><summary>Finish setup</summary><ol>{nativeCaptureSetupSteps().map(step=><li key={step}>{step}</li>)}</ol></details>
     {!adding&&<button type="button" className="btn ghost sm apple-pay-add" onClick={()=>{setAlias('');setConsent(false);setAdding(true);}}>+ Connect another card</button>}
   </>}
   {message&&<p role="status" className="small apple-pay-message">{message}</p>}
   <p className="muted small apple-pay-note">Payments sync when your vault is unlocked. Each connection is private and can only submit payments.</p>
 </section>;
}
