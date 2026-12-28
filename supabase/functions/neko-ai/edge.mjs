import { handleNekoAi } from './runtime.mjs'

export function edgeDeploymentConfig(url,stageEnabled,stageOrigin){
 const prod='https://tewaulkfcrakeyedxunj.supabase.co',stage='https://xhrggxsbugsjglsyqngx.supabase.co'
 const productionOrigin='https://nekopocket.pages.dev'
 if(url===prod||url===prod+'/')return {enabled:true,origin:productionOrigin,reuseGemini:true}
 // Staging is opt-in with an exact Pages preview origin and its own project.
 // It cannot accept production's browser origin or another Supabase account.
 if((url===stage||url===stage+'/')&&stageEnabled===true&&typeof stageOrigin==='string'
     && /^https:\/\/(?:[a-z0-9-]+\.)+pages\.dev$/.test(stageOrigin)&&stageOrigin!==productionOrigin)
   return {enabled:true,origin:stageOrigin,reuseGemini:true}
 return {enabled:false,origin:productionOrigin,reuseGemini:false}
}

// Supabase injects its privileged API key into the Edge runtime; it never
// needs to be transmitted to Cloudflare or delivered in a client response.
export function makeEdgeHandler({ origin, url, publishableKey, serviceKey, enabled, reuseGemini }, fetcher=fetch) {
  const fail=(status,error)=>new Response(JSON.stringify({error}),{status,headers:{'content-type':'application/json','cache-control':'private, no-store'}})
  const cors={
    'access-control-allow-origin':origin,
    'access-control-allow-methods':'GET, PUT, DELETE, POST, OPTIONS',
    'access-control-allow-headers':'authorization, apikey, content-type',
    'vary':'Origin',
  }
  const withCors=response=>{
    const headers=new Headers(response.headers)
    for(const [name,value] of Object.entries(cors))headers.set(name,value)
    return new Response(response.body,{status:response.status,headers})
  }
  let envelope
  const readEnvelope=async()=>{
    if(envelope)return envelope
    const r=await fetcher(new URL('/rest/v1/rpc/neko_ai_edge_envelope',url).href,{
      method:'POST',redirect:'error',signal:AbortSignal.timeout(5000),
      headers:{apikey:serviceKey,Authorization:'Bearer '+serviceKey,'content-type':'application/json'},body:'{}',
    })
    if(!r.ok||r.redirected)throw Error('unavailable')
    const value=await r.json()
    if(typeof value!=='string'||!/^[A-Za-z0-9+/]{43}=$/.test(value)||atob(value).length!==32)throw Error('unavailable')
    envelope=value
    return value
  }
  return async request=>{
    if(!enabled)return fail(404,'not_found')
    const incoming=new URL(request.url)
    const route=/^\/(?:functions\/v1\/)?neko-ai\/(connection|models|test|chat|admin-test)$/.exec(incoming.pathname)
    if(!route||incoming.search)return fail(404,'not_found')
    if(request.headers.get('origin')!==origin)return fail(403,'forbidden')
    if(request.method==='OPTIONS')return new Response(null,{status:204,headers:cors})
    if(!/^Bearer [A-Za-z0-9_.-]{1,8192}$/.test(request.headers.get('authorization')??''))return withCors(fail(401,'unauthorized'))
    try {
      const mapped=new Request(new URL('/api/neko-ai/'+route[1],origin),request.clone())
      // Edge already checked the exact browser Origin above. The shared
      // handler sees a request remapped to the app's same-origin API path.
      mapped.headers.delete('sec-fetch-site')
      return withCors(await handleNekoAi(mapped,{
        NEKO_AI_ENABLED:'true',NEKO_AI_ORIGIN:origin,NEKO_AI_SUPABASE_URL:url,
        NEKO_AI_SUPABASE_PUBLIC_KEY:publishableKey,NEKO_AI_SUPABASE_SERVICE_KEY:serviceKey,
        NEKO_AI_USE_EXISTING_GEMINI:reuseGemini?'true':'false',
      },fetcher,readEnvelope))
    }catch{return withCors(fail(503,'unavailable'))}
  }
}
