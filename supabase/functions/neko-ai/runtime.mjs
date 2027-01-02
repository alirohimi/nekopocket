import {naturalRequestValid} from './naturalFinance.mjs'
import { contextualRequestValid } from './contextualAgent.mjs'
import { validAgentEvidence } from './hybridAgent.mjs'
import { validatedCloudHistory } from './cloudContext.mjs'
import { verifySubject, makeConnectionStore } from './boundary.mjs'
import { makeBroker, verifyChatConnection } from './broker.mjs'
import { normalizePlatformRoute, sameCredentialRoute, compatibleModel } from './compat.mjs'
import { makeProviderAdapters } from './providers.mjs'

const supported=new Set(['openai','claude','gemini'])
const rpcAliases=new Set(['get','put','remove','charge'])
const paths=new Map([
  ['connection',new Set(['GET','PUT','DELETE'])],
  ['models',new Set(['GET'])],
  ['test',new Set(['POST'])],
  ['chat',new Set(['POST'])],
  ['admin-test',new Set(['POST'])],
])
const sensitiveHeaders={
 'Cache-Control':'private, no-store, max-age=0','Content-Type':'application/json',
 'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
 'Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'",
}
class RequestError extends Error {
 constructor(status,code){super(code);this.status=status}
}
const err=(status,code)=>{throw new RequestError(status,code)}
const json=(payload,status=200)=>new Response(JSON.stringify(payload),{status,headers:sensitiveHeaders})
const exact=(x,fields)=>x && typeof x==='object' && !Array.isArray(x) && Object.keys(x).length===fields.length && fields.every(f=>Object.hasOwn(x,f))
const brokerErrors=new Map([
  ['invalid_connection',400],['invalid_message',400],['unsupported_model',400],
  ['consent_required',428],['connection_changed',409],['provider_unavailable',502],
  ['provider_rate_limited',429],['provider_auth_failed',502],['provider_bad_request',400],
  ['provider_response_invalid',502],['provider_unconfirmed',502],
])
async function body(request){
 const type=request.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
 if(type!=='application/json'||!request.body)err(415,'json_required')
 const reader=request.body.getReader()
 const decoder=new TextDecoder('utf-8',{fatal:true})
 let length=0,text=''
 try {
   while(true){
     const part=await reader.read()
     if(part.done)break
     length+=part.value.length
     if(length>8192){await reader.cancel();err(413,'body_too_large')}
     text+=decoder.decode(part.value,{stream:true})
   }
   return JSON.parse(text+decoder.decode())
 }catch(e){
   if(e instanceof RequestError)throw e
   err(400,'invalid_json')
 }finally{reader.releaseLock()}
}

function config(env) {
 if(env.NEKO_AI_ENABLED!=='true')err(404,'not_found')
 const origin=new URL(env.NEKO_AI_ORIGIN)
 const db=new URL(env.NEKO_AI_SUPABASE_URL)
 if(origin.href!==origin.origin+'/'||origin.protocol!=='https:'||db.protocol!=='https:'
    ||db.href!==db.origin+'/'||!db.hostname.endsWith('.supabase.co')
    ||!env.NEKO_AI_SUPABASE_PUBLIC_KEY||!env.NEKO_AI_SUPABASE_SERVICE_KEY
    ||env.NEKO_AI_SUPABASE_PUBLIC_KEY===env.NEKO_AI_SUPABASE_SERVICE_KEY)err(503,'unavailable')
 const provider=env.NEKO_AI_DEFAULT_PROVIDER
 const value=env.NEKO_AI_DEFAULT_KEY
 const ref=env.NEKO_AI_DEFAULT_REVISION
 const legacyGemini=env.NEKO_AI_USE_EXISTING_GEMINI==='true'
 if(legacyGemini&&(provider||value||ref))err(503,'unavailable')
 // Default is optional; partial default configuration is an operator error.
 if((provider||value||ref)&&(!supported.has(provider)||!value||!ref||!/^[A-Za-z0-9_-]{1,96}$/.test(ref)))err(503,'unavailable')
 return {origin:origin.origin,url:db.origin,publishableKey:env.NEKO_AI_SUPABASE_PUBLIC_KEY,
   serviceKey:env.NEKO_AI_SUPABASE_SERVICE_KEY,legacyGemini,defaultConnection:provider?{provider,key:value,ref}:null}
}

function database(settings,fetcher){
 const serverHeaders={apikey:settings.serviceKey,Authorization:'Bearer '+settings.serviceKey}
 let legacyLookup
 const existingDefault=()=>legacyLookup??=(async()=>{
   const url=new URL('/rest/v1/omniflow_llm_default',settings.url)
   url.searchParams.set('select','provider,api_key,model,base_url,updated_at')
   url.searchParams.set('row_id','eq.default')
   const r=await fetcher(url.href,{method:'GET',redirect:'error',signal:AbortSignal.timeout(5000),headers:serverHeaders})
   if(!r.ok||r.redirected)err(503,'unavailable')
   const rows=await r.json()
   if(!Array.isArray(rows)||rows.length>1)err(503,'unavailable')
   const row=rows[0]
   const route=row?normalizePlatformRoute(row.provider,row.base_url):null
    if(!route||!row.api_key)return null
   const revision=Date.parse(row.updated_at)
   if(typeof row.api_key!=='string'||!/^[!-~]{8,512}$/.test(row.api_key)||!Number.isFinite(revision))err(503,'unavailable')
   const model=typeof row.model==='string'?row.model.trim().replace(/^models\//,''):''
   if(route.provider==='openai-compat'&&!compatibleModel(model))return null
    return {...route,key:row.api_key,ref:'admin-existing-'+revision,
      ...(compatibleModel(model)?{model}:{})}
 })()
 const rpc=async(action,record)=>{
   if(!rpcAliases.has(action))err(503,'unavailable')
   const r=await fetcher(settings.url+'/rest/v1/rpc/neko_ai_'+action,{
     method:'POST',redirect:'error',signal:AbortSignal.timeout(5000),
     headers:{...serverHeaders,'Content-Type':'application/json'},
     body:JSON.stringify(record),
   })
   if(!r.ok||r.redirected)err(503,'unavailable')
   return r.status===204?null:r.json()
 }
 return {
   existingDefault,
   async isAdmin(subject){
     const url=new URL('/rest/v1/omniflow_admins',settings.url)
     url.searchParams.set('select','user_id')
     url.searchParams.set('user_id','eq.'+subject)
     const r=await fetcher(url.href,{method:'GET',redirect:'error',signal:AbortSignal.timeout(5000),headers:serverHeaders})
     if(!r.ok||r.redirected)err(503,'unavailable')
     const rows=await r.json()
     return Array.isArray(rows)&&rows.length===1&&rows[0]?.user_id===subject
   },
   rows:{
     get:id=>rpc('get',{p_user:id}),
     put:(id,row)=>rpc('put',{p_user:id,p_version:row.version,p_nonce:row.nonce,p_ciphertext:row.ciphertext}),
     remove:id=>rpc('remove',{p_user:id}),
   },
   async charge(subject,units,shared) {
     if(await rpc('charge',{p_user:subject,p_units:units,p_shared:shared})!==true)err(429,'quota_reached')
   }
 }
}

export async function handleNekoAi(request,env,fetcher=fetch,readEnvelope=()=>env.NEKO_AI_ENVELOPE_KEY){
 try {
   const settings=config(env)
   const url=new URL(request.url), method=request.method
   const path=url.pathname.slice('/api/neko-ai/'.length)
   if(url.origin!==settings.origin||request.headers.get('sec-fetch-site')==='cross-site'
       ||(request.headers.has('origin')&&request.headers.get('origin')!==settings.origin)
       ||(method!=='GET'&&request.headers.get('origin')!==settings.origin))err(403,'forbidden')
   if(url.search||!url.pathname.startsWith('/api/neko-ai/')||!paths.has(path))err(404,'not_found')
   if(!paths.get(path).has(method))err(405,'method_not_allowed')
   const auth=/^Bearer ([A-Za-z0-9_.-]{1,8192})$/.exec(request.headers.get('authorization')??'')
   const subject=auth?await verifySubject(auth[1],settings,fetcher):null
   if(!subject)err(401,'unauthorized')
   const db=database(settings,fetcher)
   const adapters=makeProviderAdapters(fetcher)
   if(path==='admin-test'){
     if(!await db.isAdmin(subject))err(403,'forbidden')
     const value=await body(request)
     if(!exact(value,['provider','baseUrl','model','key','expectedRef'])
         ||!['openai','claude','anthropic','gemini','openai-compat'].includes(value.provider)
         ||!compatibleModel(value.model)
         ||(value.baseUrl!==null&&typeof value.baseUrl!=='string')
         ||(value.key!==null&&(typeof value.key!=='string'||!/^[!-~]{8,512}$/.test(value.key)))
         ||(value.expectedRef!==null&&typeof value.expectedRef!=='string'))err(400,'invalid_connection')
     const route=normalizePlatformRoute(value.provider,value.baseUrl)
     if(!route)err(400,'provider_bad_request')
     let key=value.key
     if(key===null){
       const current=await db.existingDefault()
       if(!current||current.ref!==value.expectedRef||!sameCredentialRoute(current,route))err(409,'connection_changed')
       key=current.key
     }
     await db.charge(subject,2,true)
     return json(await verifyChatConnection({...route,key,model:value.model},adapters))
   }
   const key=Uint8Array.from(atob(await readEnvelope()),c=>c.charCodeAt(0))
   if(key.byteLength!==32)err(503,'unavailable')
   const broker=makeBroker({store:makeConnectionStore(key,db.rows),defaultConnection:settings.legacyGemini?db.existingDefault:settings.defaultConnection,adapters})
   if(path==='connection'){
     if(method==='GET')return json(await broker.metadata(subject))
     if(method==='DELETE')return json(await broker.disconnect(subject))
     return json(await broker.connect(subject,await body(request)))
   }
   if(path==='chat'){
     const value=await body(request)
     const fields=['ref','model','text','allowSend','policy']
     const history=value&&validatedCloudHistory(value)
     const knownFields=[...fields,...(Object.hasOwn(value??{},'toolPolicy')?['toolPolicy']:[]),...(history?.length?['history','historyPolicy']:[]),...(Object.hasOwn(value??{},'agentEvidence')?['agentEvidence']:[]),...(Object.hasOwn(value??{},'taskFrame')?['taskFrame']:[]),...(Object.hasOwn(value??{},'naturalEvidence')?['naturalEvidence']:[]),...(Object.hasOwn(value??{},'financeContextPolicy')?['financeContextPolicy']:[]),...(Object.hasOwn(value??{},'financeContextRetry')?['financeContextRetry']:[])]
     const toolRequest=!Object.hasOwn(value??{},'toolPolicy')||['local-vault-v1','local-vault-v2','local-vault-v3','local-vault-v4','hybrid-agent-v1','contextual-agent-v1'].includes(value.toolPolicy)
     const validEvidence=!Object.hasOwn(value??{},'agentEvidence')||(!!validAgentEvidence(value.agentEvidence)&&!Object.hasOwn(value,'toolPolicy')&&!history?.length)
     if((!exact(value,knownFields)||!validEvidence||!toolRequest||!contextualRequestValid(value)||!naturalRequestValid(value)||history===null||(['local-vault-v4','hybrid-agent-v1','contextual-agent-v1'].includes(value.toolPolicy)&&history?.length))||typeof value.ref!=='string'||typeof value.model!=='string'||typeof value.text!=='string'
        ||!value.text.trim()||value.text.length>4000)err(400,'invalid_message')
     if(value.allowSend!==true||value.policy!=='text-only-v1')err(428,'consent_required')
     const connection=await broker.metadata(subject)
     if(connection.ref!==value.ref)err(409,'connection_changed')
     await db.charge(subject,2,connection.source==='default')
     const response=await broker.chat(subject,value)
     return json(typeof response==='string'?{reply:response}:{lookup:response})
   }
   const connection=await broker.metadata(subject)
   if(!connection.ref)err(409,'connection_changed')
   if(path==='test'){
     const value=await body(request)
     if(!exact(value,['ref'])||value.ref!==connection.ref)err(409,'connection_changed')
   }
   await db.charge(subject,1,connection.source==='default')
   if(path==='test')return json(await broker.test(subject,connection.ref))
   return json({ref:connection.ref,models:await broker.models(subject,connection.ref)})
 } catch(e) {
   if(e instanceof RequestError)return json({error:e.message},e.status)
   const status=brokerErrors.get(e?.message)
   return status?json({error:e.message},status):json({error:'unavailable'},503)
 }
}
