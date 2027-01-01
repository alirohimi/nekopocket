import {useState} from 'react';
import {nativeCaptureSetupSteps,pairingMode,type NativeCaptureMode} from '../domain/nativeCaptureMode';
import {useVaultStore} from '../store/store';
import {nativeCaptureEnabled,nativeLiveCaptureVisible,nativeCaptureIngestUrl,nativeCaptureProductionTest,nativeCaptureShortcutUrl,nativeCaptureTestAlias,type NativeCapturePairing} from '../services/nativeCaptureClient';
export function NativeApplePaySetup(){
 const store=useVaultStore();const live=nativeLiveCaptureVisible(store.isAdminUser);const test=nativeCaptureEnabled('test')&&(!nativeCaptureProductionTest()||store.isAdminUser);
 return <>{live&&<CaptureSetup mode="live"/>}{test&&(live?<details><summary>Developer test connection</summary><CaptureSetup mode="test"/></details>:<CaptureSetup mode="test"/>)}</>;
}
function CaptureSetup({mode}:{mode:NativeCaptureMode}){
 const store=useVaultStore();const live=mode==='live';const productionTest=!live&&nativeCaptureProductionTest();const [alias,setAlias]=useState(live?'Apple Pay':productionTest?nativeCaptureTestAlias:'Test debit');const [consent,setConsent]=useState(false);const [busy,setBusy]=useState(false);const [message,setMessage]=useState('');
 if(!nativeCaptureEnabled(mode)||!store.cloudSynced||(productionTest&&!store.isAdminUser))return null;
 const devices=(store.vault?.nativeCapturePairings??[]).filter(p=>p.registered&&!p.revoked&&pairingMode(p)===mode);
 const pair=async()=>{setBusy(true);setMessage('');try{await store.pairNativeCapture(alias,mode);setMessage(live?'Connection ready. Copy setup and install the Shortcut once.':'Device paired. Copy setup and install the native test Shortcut.');}catch{setMessage('Pairing could not be completed. Check vault sync and try again.');}finally{setBusy(false);}};
 const copy=async(p:NativeCapturePairing)=>{try{await navigator.clipboard.writeText(JSON.stringify({deviceId:p.deviceId,writeToken:p.writeToken,accountAlias:p.alias}));setMessage('Setup copied. Use it only in your private Shortcut.');}catch{setMessage('Could not copy setup. Try again.');}};
 const revoke=async(p:NativeCapturePairing)=>{setBusy(true);setMessage('');try{await store.revokeNativeCapture(p.deviceId);setMessage('Device access revoked.');}catch{setMessage('Could not revoke device. Retry before sharing your Shortcut.');}finally{setBusy(false);}};
 return <section className="capture-inbox-entry" style={{display:'block'}} data-native-pilot={live?undefined:true} data-native-live={live?true:undefined}>
   <h3>Connect Apple Pay <span className="muted small">{live?"Automatic capture":productionTest?"Production test only":"Staging pilot"}</span></h3>
   <p className="small">{live?'One-time setup. Track Apple Pay with your built-in Shortcuts app; no extra app required.':'No extra app required. One-time Apple Shortcuts setup. The test uses synthetic payments only; do not connect a real Wallet card yet.'}</p>
   <label className="small" htmlFor={`native-device-alias-${mode}`}>Account nickname</label><input id={`native-device-alias-${mode}`} value={alias} readOnly={productionTest} onChange={e=>setAlias(e.target.value)} maxLength={60} placeholder={live?"e.g. Maybank debit":"Test debit"}/>
   <label className="small"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/> I understand that this connection sends only selected transaction details to NekoPocket over HTTPS; the server immediately encrypts them with my public key and does not store them as readable transaction data. The private key stays in my encrypted vault. No card number, PIN, OTP or bank login is sent.</label>
   <div className="row"><button type="button" className="btn primary" disabled={!consent||busy||!alias.trim()} onClick={()=>void pair()}>{busy?'Working…':live?'Connect Apple Pay':'Connect test device'}</button>
   {(live?devices.length>0:import.meta.env.VITE_NATIVE_CAPTURE_SHORTCUT_READY==='true')&&<a className="btn ghost" href={nativeCaptureShortcutUrl(mode)} download>{live?'Download Shortcut':'Download native test Shortcut'}</a>}</div>
   {devices.map(p=><div key={p.deviceId} className="row"><strong>{p.alias}</strong><button type="button" className="btn ghost sm" onClick={()=>void copy(p)}>Copy setup</button><button type="button" className="btn ghost sm" disabled={busy} onClick={()=>void revoke(p)}>Revoke</button></div>)}
   <p className="muted small">{live?"Your connected device can only submit payment observations. They sync automatically when the vault is unlocked.":`Test endpoint: ${nativeCaptureIngestUrl(mode)}. The device credential can only submit observations. Pending captures sync automatically while your vault is unlocked.`}</p>
   {live&&devices.length>0&&<ol className="small capture-help">{nativeCaptureSetupSteps().map(step=><li key={step}>{step}</li>)}</ol>}
   {message&&<p role="status" className="small">{message}</p>}
 </section>;
}
