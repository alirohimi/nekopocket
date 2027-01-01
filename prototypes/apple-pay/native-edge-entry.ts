/** Bundle this file to the isolated Supabase Edge Function entry. Production only accepts the reserved test fixture. */
import {makePersistentIngest,supabasePersistentRepository} from './native-persistent-handler';
import {makeOwnerCaptureHandler,supabaseOwnerRepository,supabaseOwnerVerifier,supabaseProductionTestOwnerVerifier} from './native-owner-handler';
import {reply} from './native-capture';
const stagingProject='https://xhrggxsbugsjglsyqngx.supabase.co';
const stagingOrigin='https://nekopocket-staging.pages.dev';
const prodProject='https://tewaulkfcrakeyedxunj.supabase.co';
const prodOrigin='https://nekopocket.pages.dev';
const url=Deno.env.get('SUPABASE_URL')??'';
const service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')??'';
const publishable=Deno.env.get('SUPABASE_ANON_KEY')??'';
const fingerprintSecret=Deno.env.get('NEKO_NATIVE_CAPTURE_FINGERPRINT_KEY')??'';
const project=url.replace(/\/$/,'');
const productionTestOnly=project===prodProject&&Deno.env.get('NEKO_NATIVE_CAPTURE_PROD_TEST_ENABLED')==='true';
const stagingEnabled=project===stagingProject&&Deno.env.get('NEKO_NATIVE_CAPTURE_STAGE_ENABLED')==='true';
const enabled=(stagingEnabled||productionTestOnly)&&!!service&&!!publishable&&/^[a-f0-9]{64}$/.test(fingerprintSecret);
if(!enabled){Deno.serve(()=>reply(503,{error:'capture_unavailable'}));}else{
 const bytes=Uint8Array.from(fingerprintSecret.match(/../g)!,h=>parseInt(h,16));
 const fingerprintKey=await crypto.subtle.importKey('raw',bytes,{name:'HMAC',hash:'SHA-256'},false,['sign']);bytes.fill(0);
 const ingest=makePersistentIngest({repository:supabasePersistentRepository(url,service),fingerprintKey,enabled:true,productionTestOnly});
 const verify=supabaseOwnerVerifier(url,publishable);
 const verifyOwner=productionTestOnly?supabaseProductionTestOwnerVerifier(url,service,verify):verify;
 const owner=makeOwnerCaptureHandler({repo:supabaseOwnerRepository(url,service),verifyOwner,fingerprintKey,enabled:true,origin:productionTestOnly?prodOrigin:stagingOrigin,productionTestOnly});
 Deno.serve((request:Request)=>{const route=new URL(request.url).pathname.split('/').pop();if(route==='ingest')return ingest(request);if(['pair','pull','ack','revoke'].includes(route??''))return owner(request);return reply(404,{error:'not_found'});});
}
