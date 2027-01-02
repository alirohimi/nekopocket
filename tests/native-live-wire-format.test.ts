import { describe, expect, it, vi } from 'vitest';
import { createNativePairing, digest, fingerprint, openNativeEnvelope, type NativeEnvelope } from '../prototypes/apple-pay/native-capture';
import { makePersistentIngest } from '../prototypes/apple-pay/native-persistent-handler';

async function fixture() {
 const p=await createNativePairing(), fk=await crypto.subtle.generateKey({name:'HMAC',hash:'SHA-256'},false,['sign']);
 const alias='My debit', envelopes:NativeEnvelope[]=[];
 const binding={device_id:p.deviceId,owner_id:crypto.randomUUID(),credential_hash:await digest(p.writeToken),alias_fingerprint:await fingerprint(fk,p.deviceId+':'+alias),public_key:await crypto.subtle.exportKey('jwk',p.publicKey),revoked_at:null};
 const handler=makePersistentIngest({repository:{lookup:async()=>binding,enqueue:async x=>{envelopes.push(x.envelope);return 'queued'}},fingerprintKey:fk,enabled:true,live:true});
 const payload={version:1,requestId:'live-wallet-wire-12345',merchant:'Example shop',accountAlias:alias,amount:'12.30',currency:'MYR',timestamp:'2027-01-02T16:09:06+08:00'};
 const call=(overrides:Record<string,unknown>)=>handler(new Request('https://example.invalid/ingest',{method:'POST',headers:{'content-type':'application/json','x-neko-device':p.deviceId,authorization:'Bearer '+p.writeToken},body:JSON.stringify({...payload,...overrides})}));
 return {p,envelopes,call};
}
describe('live Wallet wire boundary',()=>{
 it.each([
  [{amount:12.3},1230], [{version:'1'},1230], [{amount:'RM 12.30'},1230],
  [{amount:'MYR\u00a012.30'},1230], [{amount:'1,234.50 MYR'},123450],
  [{timestamp:'2027-01-02T16:09:06+0800'},1230],
 ])('accepts equivalent transport representation %j',async(overrides,minor)=>{
  const {p,envelopes,call}=await fixture();
  expect((await call(overrides)).status).toBe(202);
  expect(await openNativeEnvelope(p.privateKey,envelopes[0])).toMatchObject({amountMinor:minor,currency:'MYR',capturedAt:'2027-01-02T08:09:06.000Z'});
 });
 it.each([
  [{amount:'USD 12.30'},'invalid_amount'], [{amount:'12,30'},'invalid_amount'],
  [{amount:'12.345'},'invalid_amount'], [{currency:'XXX'},'invalid_currency'],
  [{timestamp:'2027-02-30T16:09:06+08:00'},'invalid_timestamp'],
  [{merchant:'1234567890123456'},'invalid_payment_fields'],
  [{accountAlias:'Wrong alias'},'pairing_mismatch'], [{unexpected:'private'},'invalid_shape'],
 ])('rejects ambiguous/invalid payload without logging data %j',async(overrides,reason)=>{
  const {envelopes,call}=await fixture();
  const log=vi.spyOn(console,'warn').mockImplementation(()=>{});
  try{
   const response=await call(overrides);
   expect(response.status).toBe(400);
   expect(await response.json()).toEqual({error:'capture_rejected',reason});
   expect(log).toHaveBeenCalledWith('native_live_capture_rejected',reason);
   expect(envelopes).toHaveLength(0);
  }finally{log.mockRestore()}
 });
});
