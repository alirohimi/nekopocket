import { handleNekoAi } from './runtime.mjs'

// Supabase injects its privileged API key into the Edge runtime; it never
// needs to be transmitted to Cloudflare or delivered in a client response.
export function makeEdgeHandler({ origin, url, publishableKey, serviceKey, enabled, reuseGemini }, fetcher=fetch) {
  const fail=(status,error)=>new Response(JSON.stringify({error}),{status,headers:{'content-type':'application/json','cache-control':'private, no-store'}})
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
    const route=/^\/(?:functions\/v1\/)?neko-ai\/(connection|models|test|chat)$/.exec(incoming.pathname)
    if(!route||incoming.search)return fail(404,'not_found')
    if(request.headers.get('origin')!==origin||request.headers.get('sec-fetch-site')==='cross-site')return fail(403,'forbidden')
    if(!/^Bearer [A-Za-z0-9_.-]{1,8192}$/.test(request.headers.get('authorization')??''))return fail(401,'unauthorized')
    try {
      const mapped=new Request(new URL('/api/neko-ai/'+route[1],origin),request.clone())
      return await handleNekoAi(mapped,{
        NEKO_AI_ENABLED:'true',NEKO_AI_ORIGIN:origin,NEKO_AI_SUPABASE_URL:url,
        NEKO_AI_SUPABASE_PUBLIC_KEY:publishableKey,NEKO_AI_SUPABASE_SERVICE_KEY:serviceKey,
        NEKO_AI_USE_EXISTING_GEMINI:reuseGemini?'true':'false',
      },fetcher,readEnvelope)
    }catch{return fail(503,'unavailable')}
  }
}
