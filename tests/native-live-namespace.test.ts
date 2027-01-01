import { describe, expect, it } from 'vitest';
import { createNativePairing, digest, fingerprint } from '../prototypes/apple-pay/native-capture';
import { makePersistentIngest, supabasePersistentRepository } from '../prototypes/apple-pay/native-persistent-handler';
import { makeOwnerCaptureHandler, supabaseOwnerRepository } from '../prototypes/apple-pay/native-owner-handler';
import { PROD_NATIVE_TEST_PAYLOAD, PROD_NATIVE_TEST_ALIAS } from '../src/domain/nativeCaptureTest';
const origin='https://nekopocket.pages.dev';
const owner='1f95b83c-579d-4ef9-b04b-0328285b37c0';
const device='1f95b83c-579d-4ef9-b04b-0328285b37c1';
const key=()=>crypto.subtle.generateKey({name:'HMAC',hash:'SHA-256'},false,['sign']);
describe('live native capture scope',()=>{
 it('uses only separate live device, receipt and RPC namespaces',async()=>{
  const calls:string[]=[];const fetcher:typeof fetch=async(input)=>{calls.push(String(input));return new Response('[]')};
  const ing=supabasePersistentRepository('https://example.invalid','synthetic-service',fetcher,'live');
  const own=supabaseOwnerRepository('https://example.invalid','synthetic-service',fetcher,'live');
  await ing.lookup(device); await ing.enqueue({device,credentialHash:'x',eventId:device,fingerprint:'x',envelope:{version:1,deviceId:device,eventId:device,wrappedKey:'',iv:'',ciphertext:''}});
  await own.pull(owner); await own.ack(owner,device,[device]); await own.revoke(owner,device);
  expect(calls).toHaveLength(5);expect(calls.every(s=>s.includes('/neko_native_live_')||s.includes('/rpc/neko_native_live_'))).toBe(true);
  expect(calls.join(' ')).not.toContain('neko_native_capture_');
 });
 it('live pairing refuses reserved test nickname and requires live consent',async()=>{
  const p=await createNativePairing(),fk=await key();const rows:unknown[]=[];
  const handler=makeOwnerCaptureHandler({repo:{register:async x=>{rows.push(x)},pull:async()=>[],ack:async()=>0,revoke:async()=>false},verifyOwner:async()=>owner,fingerprintKey:fk,enabled:true,origin,live:true});
  const base={deviceId:p.deviceId,writeToken:p.writeToken,publicKey:await crypto.subtle.exportKey('jwk',p.publicKey),accountAlias:'My debit',consent:'live-transient-https-v1'};
  const req=(b:unknown)=>new Request(origin+'/pair',{method:'POST',headers:{origin,'content-type':'application/json',authorization:'Bearer test'},body:JSON.stringify(b)});
  expect((await handler(req({...base,accountAlias:PROD_NATIVE_TEST_ALIAS}))).status).toBe(400);
  expect((await handler(req({...base,consent:'transient-https-v1'}))).status).toBe(400);
  expect((await handler(req(base))).status).toBe(201);expect(rows).toHaveLength(1);
 });
 it('live ingestion refuses synthetic fixture and accepts only valid opted-in payment fields',async()=>{
  const p=await createNativePairing(),fk=await key(),alias='My debit';let count=0;
  const binding={device_id:p.deviceId,owner_id:owner,credential_hash:await digest(p.writeToken),alias_fingerprint:await fingerprint(fk,p.deviceId+':'+alias),public_key:await crypto.subtle.exportKey('jwk',p.publicKey),revoked_at:null};
  const handler=makePersistentIngest({repository:{lookup:async()=>binding,enqueue:async()=>{count++;return 'queued'}},fingerprintKey:fk,enabled:true,live:true});
  const req=(b:unknown)=>new Request(origin+'/ingest',{method:'POST',headers:{'content-type':'application/json','x-neko-device':p.deviceId,authorization:'Bearer '+p.writeToken},body:JSON.stringify(b)});
  const real={version:1,requestId:'live-wallet-event-123456789',merchant:'Example shop',accountAlias:alias,amount:'12.30',currency:'MYR',timestamp:'2027-01-01T12:00:00+08:00'};
  expect((await handler(req({...PROD_NATIVE_TEST_PAYLOAD,accountAlias:alias}))).status).toBe(400);
  expect((await handler(req({...real,pan:'1234567890123456'}))).status).toBe(400);
  expect((await handler(req({...real,currency:''}))).status).toBe(400);
  expect((await handler(req(real))).status).toBe(202);expect(count).toBe(1);
 });
});

it('isolates two independent users, even when card nicknames match',async()=>{
 const a=await createNativePairing(),b=await createNativePairing();
 const other='1f95b83c-579d-4ef9-b04b-0328285b37c2';
 expect(a.deviceId).not.toBe(b.deviceId);expect(a.writeToken).not.toBe(b.writeToken);
 const {seal,openNativeEnvelope}=await import('../prototypes/apple-pay/native-capture');
 const event={source:'apple-pay' as const,sourceEventId:crypto.randomUUID(),accountAlias:'Maybank',amountMinor:1230,currency:'MYR' as const,capturedAt:'2027-01-01T12:00:00.000Z',merchant:'Synthetic shop'};
 const envelope=await seal(a.publicKey,a.deviceId,event);
 await expect(openNativeEnvelope(b.privateKey,envelope)).rejects.toThrow();
 expect(await openNativeEnvelope(a.privateKey,envelope)).toEqual(event);
 const fk=await key();
 const rows=new Map([[a.deviceId,{device_id:a.deviceId,owner_id:owner,credential_hash:await digest(a.writeToken),alias_fingerprint:await fingerprint(fk,a.deviceId+':Maybank'),public_key:await crypto.subtle.exportKey('jwk',a.publicKey),revoked_at:null}]]);
 const ingest=makePersistentIngest({repository:{lookup:async id=>rows.get(id)??null,enqueue:async()=>{throw Error('Wrong token must not enqueue')}},fingerprintKey:fk,enabled:true,live:true});
 const response=await ingest(new Request(origin+'/ingest',{method:'POST',headers:{'content-type':'application/json','x-neko-device':a.deviceId,authorization:'Bearer '+b.writeToken},body:JSON.stringify({version:1,requestId:'different-user-12345',merchant:'Example shop',amount:'12.30',currency:'MYR',accountAlias:'Maybank',timestamp:'2027-01-01T12:00:00+08:00'})}));
 expect(response.status).toBe(401);
 const requests:{url:string,body:unknown}[]=[];
 const repo=supabaseOwnerRepository('https://example.invalid','synthetic-service',async(input,init)=>{
    const url=String(input);requests.push({url,body:init?.body?JSON.parse(String(init.body)):null});
    if(init?.method==='GET')return new Response(JSON.stringify([{envelope,neko_native_live_devices:{owner_id:owner}}]));
    if(init?.method==='PATCH')return new Response('[]');
    return new Response('0');
 },'live');
 await expect(repo.pull(other)).rejects.toThrow('Owner scope mismatch');
 expect(await repo.ack(other,a.deviceId,[event.sourceEventId])).toBe(0);
 expect(await repo.revoke(other,a.deviceId)).toBe(false);
 expect(requests[0].url).toContain('owner_id=eq.'+other);
 expect(requests[1].body).toMatchObject({p_owner:other,p_device:a.deviceId});
 expect(requests[2].url).toContain('owner_id=eq.'+other);
});
