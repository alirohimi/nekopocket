// The Pages function is same-origin for the browser. It forwards only the
// four supported app routes to the exact Supabase project's Edge runtime.
export async function proxyNekoAi(request,env,fetcher=fetch){
  const error=(status,code)=>new Response(JSON.stringify({error:code}),{status,headers:{'Content-Type':'application/json','Cache-Control':'private, no-store'}})
  if(env.NEKO_AI_ENABLED!=='true')return error(404,'not_found')
  const incoming=new URL(request.url)
  const origin=env.NEKO_AI_ORIGIN
  if(incoming.origin!==origin||request.headers.get('sec-fetch-site')==='cross-site'||(request.headers.has('origin')&&request.headers.get('origin')!==origin)||(request.method!=='GET'&&request.headers.get('origin')!==origin))return error(403,'forbidden')
  const route=/^\/api\/neko-ai\/(connection|models|test|chat|admin-test)$/.exec(incoming.pathname)
  if(!route||incoming.search)return error(404,'not_found')
  const allowed={connection:['GET','PUT','DELETE'],models:['GET'],test:['POST'],chat:['POST'],'admin-test':['POST']}
  if(!allowed[route[1]].includes(request.method))return error(405,'method_not_allowed')
  const authorization=request.headers.get('authorization')??''
  if(!/^Bearer [A-Za-z0-9_.-]{1,8192}$/.test(authorization))return error(401,'unauthorized')
  try{
    const endpoint=new URL(env.NEKO_AI_SUPABASE_URL)
    if(endpoint.protocol!=='https:'||endpoint.hostname!=='tewaulkfcrakeyedxunj.supabase.co'||endpoint.href!==endpoint.origin+'/')return error(503,'unavailable')
    const headers={authorization,origin,apikey:env.NEKO_AI_SUPABASE_PUBLIC_KEY}
    const mime=request.headers.get('content-type')
    if(mime)headers['content-type']=mime
    const init={method:request.method,headers,signal:AbortSignal.timeout(25000),redirect:'error'}
    if(request.body){init.body=request.body;init.duplex='half'}
    const response=await fetcher(new URL('/functions/v1/neko-ai/'+route[1],endpoint).href,init)
    if(response.redirected||!response.headers.get('content-type')?.includes('application/json'))return error(503,'unavailable')
    return new Response(response.body,{status:response.status,headers:{'Content-Type':'application/json','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}})
  }catch{return error(503,'unavailable')}
}
