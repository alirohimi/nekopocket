/** Independent native live endpoint. Existing synthetic device credentials are never promoted. */
import {makePersistentIngest,supabasePersistentRepository} from './native-persistent-handler';
import {makeOwnerCaptureHandler,supabaseOwnerRepository,supabaseOwnerVerifier,supabaseProductionTestOwnerVerifier} from './native-owner-handler';
import {nativeLiveRollout} from '../../src/domain/nativeLiveRollout';
import {reply} from './native-capture';
const targets:Record<string,string>={'https://xhrggxsbugsjglsyqngx.supabase.co':'https://nekopocket-staging.pages.dev','https://tewaulkfcrakeyedxunj.supabase.co':'https://nekopocket.pages.dev'};
const url=Deno.env.get('SUPABASE_URL')??'', project=url.replace(/\/$/,'');
const service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')??'', publishable=Deno.env.get('SUPABASE_ANON_KEY')??'';
const secret=Deno.env.get('NEKO_NATIVE_CAPTURE_LIVE_FINGERPRINT_KEY')??'';
const origin=targets[project];
const rollout=nativeLiveRollout(project,Deno.env.get('NEKO_NATIVE_CAPTURE_LIVE_ENABLED')==='true',Deno.env.get('NEKO_NATIVE_CAPTURE_LIVE_ADMIN_PILOT')==='true',Deno.env.get('NEKO_NATIVE_CAPTURE_LIVE_GENERAL')==='true');
const enabled=!!origin&&rollout!=='disabled'&&!!service&&!!publishable&&/^[a-f0-9]{64}$/.test(secret);
if(!enabled){Deno.serve(()=>reply(503,{error:'capture_unavailable'}));}else{
 const bytes=Uint8Array.from(secret.match(/../g)!,h=>parseInt(h,16));
 const fingerprintKey=await crypto.subtle.importKey('raw',bytes,{name:'HMAC',hash:'SHA-256'},false,['sign']);bytes.fill(0);
 const ingest=makePersistentIngest({repository:supabasePersistentRepository(url,service,fetch,'live'),fingerprintKey,enabled:true,live:true});
 const verify=supabaseOwnerVerifier(url,publishable);
 const verifyOwner=rollout==='admin-pilot'?supabaseProductionTestOwnerVerifier(url,service,verify):verify;
 const owner=makeOwnerCaptureHandler({repo:supabaseOwnerRepository(url,service,fetch,'live'),verifyOwner,fingerprintKey,enabled:true,origin,live:true});
 Deno.serve((request:Request)=>{const route=new URL(request.url).pathname.split('/').pop();if(route==='ingest')return ingest(request);if(['pair','pull','ack','revoke'].includes(route??''))return owner(request);return reply(404,{error:'not_found'});});
}
