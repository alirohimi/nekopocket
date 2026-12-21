import { cloudEndpoints, getSupabase } from './supabase'

export type NekoProvider = 'openai' | 'claude' | 'gemini'
export const providerLabel = {openai:'OpenAI',claude:'Claude',gemini:'Gemini'}
export type NekoConnection = { source:'off' | 'default' | 'personal', provider:NekoProvider | null, ref:string | null, model?:string }
export const privateNekoAi = import.meta.env.VITE_PRIVATE_NEKO_AI === 'true'
const route='/api/neko-ai'
export class NekoAiQuotaError extends Error {
  readonly code = 'quota'
  constructor() { super('Cloud AI usage limit reached. On-device vault answers still work.'); this.name='NekoAiQuotaError' }
}
export function makeNekoAiClient(getToken:()=>Promise<string|undefined>, fetcher:typeof fetch=fetch,
  gateway?:{url:string;publishableKey:string}) {
  async function request<T>(path:string,method='GET',body?:unknown):Promise<T> {
    const token=await getToken()
    if(!token) throw new Error('Sign in to use the AI connection.')
    let response: Response
    try{
      response=await fetcher((gateway?.url??route)+path,{
        method,redirect:'error',credentials:'omit',cache:'no-store',
        headers:{Authorization:'Bearer '+token,...(gateway?{apikey:gateway.publishableKey}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},
        ...(body===undefined?{}:{body:JSON.stringify(body)})
      })
    }catch{
      throw new Error('The AI request could not be confirmed. It was not sent again.')
    }
    if (response.status===429 && method==='POST' && path==='/chat') throw new NekoAiQuotaError()
    if (!response.ok) throw new Error(method==='POST'&&path==='/chat'
      ? 'The selected AI did not return an answer. Your message was not sent again.'
      : 'The AI connection is unavailable. Try again or check Settings.')
    return await response.json() as T
  }
  return {
    connection:()=>request<NekoConnection>('/connection'),
    connect:(provider:NekoProvider,key:string)=>request<NekoConnection>('/connection','PUT',{provider,key}),
    disconnect:()=>request<NekoConnection>('/connection','DELETE'),
    models:()=>request<{ref:string,models:{id:string}[]}>('/models'),
    test:(ref:string)=>request<{modelCount:number}>('/test','POST',{ref}),
    chat:(ref:string,model:string,text:string,vaultTools=false)=>request<{reply?:string;lookup?:unknown}>('/chat','POST',{ref,model,text,allowSend:true,policy:'text-only-v1',...(vaultTools?{toolPolicy:'local-vault-v2'}:{})}),
  }
}
const supabaseConfig=cloudEndpoints()
const officialProject='https://tewaulkfcrakeyedxunj.supabase.co'
const officialGateway=supabaseConfig?.url.replace(/\/$/,'')===officialProject
  ? {url:officialProject+'/functions/v1/neko-ai',publishableKey:supabaseConfig.anonKey}
  : undefined

export const nekoAiClient=makeNekoAiClient(async()=>{
  const supabase=getSupabase()
  if(!supabase)return undefined
  const result=await supabase.auth.getSession()
  return result.data.session?.access_token
},fetch,officialGateway)
