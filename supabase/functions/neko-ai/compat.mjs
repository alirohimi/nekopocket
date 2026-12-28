// Pure routing policy. A provider is a protocol, not a gateway brand.
// Restrict server-side requests to reviewed exact HTTPS API bases; arbitrary
// customer URLs can resolve to internal addresses or redirect credentials.
const bases=new Map([
 ['api.adacode.ai','/v1'],
 ['api.openai.com','/v1'],
 ['api.deepseek.com','/v1'],
 ['api.groq.com','/openai/v1'],
 ['openrouter.ai','/api/v1'],
 ['api.mistral.ai','/v1'],
])
export const legacyCompatBase='https://api.adacode.ai/v1'
export function canonicalCompatBase(value) {
 if(typeof value!=='string'||value.length>200)return null
 const m=/^https:\/\/([a-zA-Z0-9.-]+)(\/[a-zA-Z0-9/_-]*)?$/.exec(value.trim())
 if(!m)return null
 const host=m[1].toLowerCase(), expected=bases.get(host)
 if(!expected)return null
 const path=(m[2]??'').replace(/\/+$/,'')
 if(path&&path!==expected)return null
 return 'https://'+host+expected
}
export function normalizePlatformRoute(provider,baseUrl) {
 if(provider==='adacode') return {provider:'openai-compat',baseUrl:legacyCompatBase}
 if(provider==='openai-compat') {
  const base=canonicalCompatBase(baseUrl)
  return base?{provider,baseUrl:base}:null
 }
 if(provider==='anthropic')provider='claude'
 return ['openai','claude','gemini'].includes(provider)?{provider,baseUrl:null}:null
}
export function sameCredentialRoute(left,right) {
 return !!left&&!!right&&left.provider===right.provider&&left.baseUrl===right.baseUrl
}
export const compatibleModel=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:\/-]{0,149}$/.test(value)
