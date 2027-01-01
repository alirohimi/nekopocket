import { useEffect, useRef, useState } from 'react';
import { useVaultStore } from '../store/store';
import { captureKey, captureMinorToAmount, MAX_CAPTURE_BYTES, parseCaptureFile, mergeCaptureEvents } from '../domain/expenseCapture';
import { formatMoney } from '../domain/enums';
import { isProductionTestObservation } from '../domain/nativeCaptureTest';
import { NativeApplePaySetup } from './NativeApplePaySetup';

/** Local file intake only. Pending observations are deliberately separate from
 * the spending ledger and never affect balances before reconciliation. */
export function ExpenseCaptureInbox() {
  const store = useVaultStore();
  const active = useRef(true);
  const filePicker = useRef<HTMLInputElement>(null);
  const reading = useRef(false);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [notice,setNotice] = useState('');
  const [armed,setArmed] = useState<string | null>(null);
  useEffect(() => { active.current=true; return () => { active.current=false; }; },[]);
  const visible=(store.vault?.captureInbox??[]).filter(e=>!isProductionTestObservation(e.event));
  const entries=visible.filter(e=>e.state==='pending'||e.state==='needs-review');
  const pending=entries.filter(e=>e.state==='pending').length;
  const matched=visible.filter(e=>e.state==='matched').length;
  const load = async (files:File[]) => {
    if(reading.current) return;
    reading.current=true;setBusy(true);setError('');setNotice('');
    try {
      if(files.length>100||files.reduce((bytes,file)=>bytes+file.size,0)>MAX_CAPTURE_BYTES)throw new Error('Capture batch too large. Choose fewer files. No events were imported.');
      const input=(await Promise.all(files.map(async file=>parseCaptureFile(await file.text())))).flat();
      if(input.length>500)throw new Error('Capture batch exceeds 500 events. No events were imported.');
      const batch=mergeCaptureEvents([],input);
      if(batch.conflicts)throw new Error('Conflicting capture identifiers in this batch. No events were imported.');
      const events=batch.entries.map(entry=>entry.event);
      if(!active.current)return;
      store.importCaptureEvents(events);
      setNotice('File checked. Review pending observations below; repeat records are not added.');
    }catch(e){if(active.current)setError(e instanceof Error?e.message:'Could not read capture file. No events were imported.');}
    finally{
      reading.current=false;
      if(active.current){setBusy(false);if(filePicker.current)filePicker.current.value='';}
    }
  };
  return <div className="capture-inbox">
    <h3>Expense inbox</h3>
    <NativeApplePaySetup />
    <p className="muted small">Review captured payments here. Pending payments are not counted in spending.</p>
    <input ref={filePicker} data-capture-file type="file" multiple accept=".json,application/json" aria-label="Choose Apple Pay capture file"
      style={{display:'none'}} onChange={e=>{const files=Array.from(e.currentTarget.files??[]);if(files.length)void load(files);}} />
    <button type="button" className="btn ghost" onClick={()=>filePicker.current?.click()} disabled={busy}>{busy?'Checking file…':'Import Apple Pay files'}</button>
    {notice&&<p role="status" className="small muted">{notice}</p>}
    {error&&<p role="alert" className="err" data-capture-error>{error}</p>}
    <div className="row capture-inbox-summary"><strong data-capture-count>{pending} pending</strong><span className="muted small">{entries.length-pending} needs review · {matched} matched</span></div>
    {entries.length===0&&<p className="muted">No unconfirmed payments.</p>}
    {entries.map(entry=>{
      const {event}=entry; const key=captureKey(event);
      return <div key={key} className="capture-inbox-entry" data-capture-entry>
        <div>
          <strong>{event.merchant}</strong>
          <div className="small muted">{event.accountAlias} · {new Date(event.capturedAt).toLocaleString()}</div>
          <span className="small">{entry.state==='needs-review'?'Needs review · conflicting capture':'Pending · not included in spending'}</span>
        </div>
        <div className="capture-inbox-actions">
          <strong>{formatMoney(captureMinorToAmount(event),event.currency)}</strong>
          <button type="button" className="btn ghost sm" onClick={()=>{
            if(armed===key){store.dismissCapture(key);setArmed(null);}else setArmed(key);
          }}>{armed===key?'Confirm dismiss':'Dismiss'}</button>
        </div>
      </div>;
    })}
  </div>;
}
