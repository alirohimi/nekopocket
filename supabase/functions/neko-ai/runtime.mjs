import { verifySubject, makeConnectionStore } from './boundary.mjs'
import { makeBroker } from './broker.mjs'
import { makeProviderAdapters } from './providers.mjs'

const supported=new Set(['openai','claude','gemini'])
const rpcAliases=new Set(['get','put','remove','charge'])
const paths=new Map([
  ['connection',new Set(['GET','PUT','DELETE'])],
  ['models',new Set(['GET'])],
  ['test',new Set(['POST'])],
  ['chat',new Set(['POST'])],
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
 const existingGemini=()=>legacyLookup??=(async()=>{
   const url=new URL('/rest/v1/omniflow_llm_default',settings.url)
   url.searchParams.set('select','provider,api_key,model,updated_at')
   url.searchParams.set('row_id','eq.default')
   const r=await fetcher(url.href,{method:'GET',redirect:'error',signal:AbortSignal.timeout(5000),headers:serverHeaders})
   if(!r.ok||r.redirected)err(503,'unavailable')
   const rows=await r.json()
   if(!Array.isArray(rows)||rows.length>1)err(503,'unavailable')
   const row=rows[0]
   if(!row||!supported.has(row.provider)||!row.api_key)return null
   const revision=Date.parse(row.updated_at)
   if(typeof row.api_key!=='string'||!/^[!-~]{8,512}$/.test(row.api_key)||!Number.isFinite(revision))err(503,'unavailable')
   const model=typeof row.model==='string'?row.model.trim().replace(/^models\//,''):''
   return {provider:row.provider,key:row.api_key,ref:'admin-existing-'+revision,
      ...(/^[A-Za-z0-9_.:-]{1,150}$/.test(model)?{model}:{})}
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
   existingGemini,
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
   const key=Uint8Array.from(atob(await readEnvelope()),c=>c.charCodeAt(0))
   if(key.byteLength!==32)err(503,'unavailable')
   const db=database(settings,fetcher)
   const broker=makeBroker({store:makeConnectionStore(key,db.rows),defaultConnection:settings.legacyGemini?db.existingGemini:settings.defaultConnection,adapters:makeProviderAdapters(fetcher)})
   if(path==='connection'){
     if(method==='GET')return json(await broker.metadata(subject))
     if(method==='DELETE')return json(await broker.disconnect(subject))
     return json(await broker.connect(subject,await body(request)))
   }
   if(path==='chat'){
     const value=await body(request)
     const fields=['ref','model','text','allowSend','policy']
     const toolRequest=exact(value,[...fields,'toolPolicy'])&&['local-vault-v1','local-vault-v2'].includes(value.toolPolicy)
     if((!exact(value,fields)&&!toolRequest)||typeof value.ref!=='string'||typeof value.model!=='string'||typeof value.text!=='string'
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
