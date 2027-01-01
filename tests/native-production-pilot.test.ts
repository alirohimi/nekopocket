import {describe,it,expect} from 'vitest';
import {createNativePairing,digest,fingerprint,openNativeEnvelope} from '../prototypes/apple-pay/native-capture';
import {makePersistentIngest} from '../prototypes/apple-pay/native-persistent-handler';
import {makeOwnerCaptureHandler,supabaseProductionTestOwnerVerifier} from '../prototypes/apple-pay/native-owner-handler';
import {PROD_NATIVE_TEST_PAYLOAD,PROD_NATIVE_TEST_ALIAS,PROD_NATIVE_TEST_MERCHANT,isProductionTestPayload} from '../src/domain/nativeCaptureTest';
import {uniqueStatementMatches,type ReviewedStatementRow} from '../src/domain/expenseReconcile';
const owner='1f95b83c-579d-4ef9-b04b-0328285b37c0';
const origin='https://nekopocket.pages.dev';
describe('production Apple Pay synthetic-only pilot',()=>{
 it('rejects all altered and extra fields in the production test payload',()=>{
  expect(isProductionTestPayload(PROD_NATIVE_TEST_PAYLOAD)).toBe(true);
  for(const k of Object.keys(PROD_NATIVE_TEST_PAYLOAD))expect(isProductionTestPayload({...PROD_NATIVE_TEST_PAYLOAD,[k]:'changed'})).toBe(false);
  expect(isProductionTestPayload({...PROD_NATIVE_TEST_PAYLOAD,pan:'1234567890123456'})).toBe(false);
 });
 it('enforces exact synthetic payload at server ingress, authenticated before decoding',async()=>{
  const p=await createNativePairing(),fk=await crypto.subtle.generateKey({name:'HMAC',hash:'SHA-256'},false,['sign']);
  const binding={device_id:p.deviceId,owner_id:owner,credential_hash:await digest(p.writeToken),alias_fingerprint:await fingerprint(fk,p.deviceId+':'+PROD_NATIVE_TEST_ALIAS),public_key:await crypto.subtle.exportKey('jwk',p.publicKey),revoked_at:null};
  const events:any[]=[];
  const handler=makePersistentIngest({repository:{lookup:async()=>binding,enqueue:async(x)=>{events.push(x);return 'queued'}},fingerprintKey:fk,enabled:true,productionTestOnly:true});
  const request=(body:unknown,token=p.writeToken)=>new Request('https://example.invalid/ingest',{method:'POST',headers:{'content-type':'application/json','x-neko-device':p.deviceId,authorization:'Bearer '+token},body:JSON.stringify(body)});
  for(const body of [{...PROD_NATIVE_TEST_PAYLOAD,amount:'16.00'},{...PROD_NATIVE_TEST_PAYLOAD,merchant:'Real merchant'},{...PROD_NATIVE_TEST_PAYLOAD,accountAlias:'Real debit'},{...PROD_NATIVE_TEST_PAYLOAD,timestamp:'2027-01-02T11:30:00+08:00'}])expect((await handler(request(body))).status).toBe(400);
  expect((await handler(request(PROD_NATIVE_TEST_PAYLOAD,'0'.repeat(64)))).status).toBe(401);
  expect(events).toHaveLength(0);
  expect((await handler(request(PROD_NATIVE_TEST_PAYLOAD))).status).toBe(202);
  expect(events).toHaveLength(1);
  expect(await openNativeEnvelope(p.privateKey,events[0].envelope)).toMatchObject({merchant:PROD_NATIVE_TEST_MERCHANT,accountAlias:PROD_NATIVE_TEST_ALIAS,amountMinor:1500,currency:'MYR'});
 });
 it('only permits reserved alias and exact production origin for test pairing',async()=>{
  const p=await createNativePairing(),fk=await crypto.subtle.generateKey({name:'HMAC',hash:'SHA-256'},false,['sign']);
  const rows:any[]=[];
  const handler=makeOwnerCaptureHandler({repo:{register:async x=>{rows.push(x)},pull:async()=>[],ack:async()=>0,revoke:async()=>false},verifyOwner:async()=>owner,fingerprintKey:fk,enabled:true,origin,productionTestOnly:true});
  const body={deviceId:p.deviceId,writeToken:p.writeToken,publicKey:await crypto.subtle.exportKey('jwk',p.publicKey),accountAlias:PROD_NATIVE_TEST_ALIAS,consent:'transient-https-v1'};
  const request=(b:unknown,site=origin)=>new Request('https://example.invalid/pair',{method:'POST',headers:{origin:site,authorization:'Bearer test','content-type':'application/json'},body:JSON.stringify(b)});
  expect((await handler(request({...body,accountAlias:'Maybank'}))).status).toBe(400);
  expect((await handler(request(body,'https://nekopocket-staging.pages.dev'))).status).toBe(403);
  expect((await handler(request(body))).status).toBe(201);
  expect(rows).toHaveLength(1);
 });
 it('requires actual admin membership, rejects non-admin and wrong-owner response',async()=>{
  let rows:unknown=[{user_id:owner}];let calls=0;
  const verify=supabaseProductionTestOwnerVerifier('https://example.invalid','synthetic-service-key',async a=>a==='Bearer admin'?owner:null,async()=>{calls++;return new Response(JSON.stringify(rows))});
  expect(await verify('Bearer wrong')).toBeNull();expect(calls).toBe(0);
  expect(await verify('Bearer admin')).toBe(owner);
  rows=[];expect(await verify('Bearer admin')).toBeNull();
  rows=[{user_id:'eead6ffa-92e9-44fe-8f73-99686d9917b1'}];expect(await verify('Bearer admin')).toBeNull();
 });
 it('never links production synthetic receipt to any real statement row',()=>{
  const event={source:'apple-pay' as const,sourceEventId:'e66f78e5-f3f9-41ec-9e29-e55e5a11a201',accountAlias:PROD_NATIVE_TEST_ALIAS,merchant:PROD_NATIVE_TEST_MERCHANT,amountMinor:1500,currency:'MYR',capturedAt:'2027-01-01T03:30:00.000Z'};
  const row:ReviewedStatementRow={rowIndex:0,matchEligible:true,expense:{originalAmount:15,originalCurrency:'MYR',fxRate:1,category:'Food & Dining',aiTier:'dictionary',paymentMethod:'bank',source:'import',merchant:event.merchant,timestamp:Date.parse(event.capturedAt),note:''}};
  expect(uniqueStatementMatches([{event,state:'pending'}],[row],event.accountAlias).size).toBe(0);
 });
});
