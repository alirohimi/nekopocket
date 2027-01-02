import {validNaturalEvidence,type NaturalEvidence} from '../../supabase/functions/neko-ai/naturalFinance.mjs'
import { validateTaskFrame,type FinanceTaskFrame } from '../../supabase/functions/neko-ai/contextualAgent.mjs'
import { validAgentEvidence, type AgentEvidence } from '../../supabase/functions/neko-ai/hybridAgent.mjs'
import type { CloudTurn } from '../ai/coachCloudContext'
import type { AdminAiProbe } from '../lib/platformAiConfig'
import { cloudEndpoints, getSupabase } from './supabase'

export type NekoProvider = 'openai' | 'claude' | 'gemini'
export const providerLabel = {openai:'OpenAI',claude:'Claude',gemini:'Gemini'}
export type NekoConnection = { source:'off' | 'default' | 'personal', provider:NekoProvider | null, ref:string | null, model?:string }
export const privateNekoAi = import.meta.env.VITE_PRIVATE_NEKO_AI === 'true'
export const hybridNekoAgent = import.meta.env.VITE_NEKO_HYBRID_AGENT === 'true'
// Versioned backend is deployed before enabling production. Explicit false is rollback.
export const contextualNekoAgent=privateNekoAi&&hybridNekoAgent&&(import.meta.env.VITE_NEKO_CONTEXTUAL_AGENT==='true'||(import.meta.env.PROD&&import.meta.env.VITE_NEKO_CONTEXTUAL_AGENT!=='false'))
export const naturalNekoAi=contextualNekoAgent&&(import.meta.env.VITE_NEKO_NATURAL_AI==='true'||(import.meta.env.PROD&&import.meta.env.VITE_NEKO_NATURAL_AI!=='false'));
const route='/api/neko-ai'
export class NekoAiQuotaError extends Error {
  readonly code = 'quota'
  constructor() { super('Cloud AI usage limit reached. On-device vault answers still work.'); this.name='NekoAiQuotaError' }
}
// Only locally defined messages, never arbitrary provider content.
const providerErrors={
  provider_rate_limited:'The AI provider rate limit was reached. Try again later.',
  provider_auth_failed:'The AI provider rejected the API key. Check AI Configuration.',
  provider_bad_request:'The AI model or endpoint configuration is unsupported. Check AI Configuration.',
  provider_unconfirmed:'The AI request could not be confirmed. It was not sent again.',
  provider_response_invalid:'The AI returned an unsupported response. Try again or check the model.',
  provider_unavailable:'The AI provider is temporarily unavailable. Try again later.',
  connection_changed:'The AI configuration changed. Refresh your connection and try again.',
} as const
export class NekoAiProviderError extends Error {
  constructor(readonly code:keyof typeof providerErrors){super(providerErrors[code]);this.name='NekoAiProviderError'}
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
    if (!response.ok) {
      let code:unknown
      try{code=(await response.json() as {error?:unknown})?.error}catch{/* no raw body displayed */}
      if(typeof code==='string'&&Object.prototype.hasOwnProperty.call(providerErrors,code))
        throw new NekoAiProviderError(code as keyof typeof providerErrors)
      if(response.status===429&&method==='POST')throw new NekoAiQuotaError()
      throw new Error(method==='POST'&&path==='/chat'
        ? 'The selected AI did not return an answer. Your message was not sent again.'
        : 'The AI connection is unavailable. Try again or check Settings.')
    }
    return await response.json() as T
  }
  return {
    connection:()=>request<NekoConnection>('/connection'),
    connect:(provider:NekoProvider,key:string)=>request<NekoConnection>('/connection','PUT',{provider,key}),
    disconnect:()=>request<NekoConnection>('/connection','DELETE'),
    models:()=>request<{ref:string,models:{id:string}[]}>('/models'),
    test:(ref:string)=>request<{modelCount:number}>('/test','POST',{ref}),
    adminTest:(input:AdminAiProbe)=>request<{ok:boolean}>('/admin-test','POST',input),
    contextualPlan:async(ref:string,model:string,text:string,frame:FinanceTaskFrame|null)=>{
      const safe=frame===null?null:validateTaskFrame(frame);
      if(frame!==null&&!safe)throw new Error('Invalid finance task context. Nothing was sent.');
      return request<{lookup?:unknown}>('/chat','POST',{ref,model,text,allowSend:true,policy:'text-only-v1',toolPolicy:'contextual-agent-v1',taskFrame:safe});
    },
    naturalAnswer:async(ref:string,model:string,text:string,evidence:NaturalEvidence,confirmed:boolean,repair=false)=>{
      const safe=validNaturalEvidence(evidence);
      if(!confirmed||!safe)throw Error('Financial summary consent is required. Nothing was sent.');
      const body={ref,model,text,allowSend:true,policy:'text-only-v1',financeContextPolicy:'explicit-finance-summary-v1',naturalEvidence:safe,...(repair?{financeContextRetry:true}:{})};
      if(new TextEncoder().encode(JSON.stringify(body)).length>8192)throw Error('Financial summary is too large. Nothing was sent.');
      return request<{reply?:string}>('/chat','POST',body);
    },
    agentPlan:(ref:string,model:string,text:string)=>request<{reply?:string;lookup?:unknown}>('/chat','POST',{ref,model,text,allowSend:true,policy:'text-only-v1',toolPolicy:'hybrid-agent-v1'}),
    agentExplain:async(ref:string,model:string,text:string,agentEvidence:AgentEvidence)=>{
      const safe=validAgentEvidence(agentEvidence);
      if(!safe)throw new Error('Invalid public agent evidence. Nothing was sent.');
      return request<{reply?:string;lookup?:unknown}>('/chat','POST',{ref,model,text,allowSend:true,policy:'text-only-v1',agentEvidence:safe});
    },
    chat:(ref:string,model:string,text:string,vaultTools=false,context?:{history:CloudTurn[];confirmed:true},marketTools=false,semanticMarket=false)=>request<{reply?:string;lookup?:unknown}>('/chat','POST',{ref,model,text,allowSend:true,policy:'text-only-v1',...(vaultTools?{toolPolicy:semanticMarket&&!context?.history.length?'local-vault-v4':marketTools?'local-vault-v3':'local-vault-v2'}:{}),...(context?.confirmed===true&&context.history.length?{history:context.history,historyPolicy:'explicit-cloud-history-v1'}:{})}),
  }
}
const supabaseConfig=cloudEndpoints()
export function officialNekoGateway(config?:{url:string;anonKey:string}|null){
 const endpoint=config?.url.replace(/\/$/,'')
 if(!config||!endpoint||!['https://tewaulkfcrakeyedxunj.supabase.co','https://xhrggxsbugsjglsyqngx.supabase.co'].includes(endpoint))return undefined
 return {url:endpoint+'/functions/v1/neko-ai',publishableKey:config.anonKey}
}
const officialGateway=officialNekoGateway(supabaseConfig)

export const nekoAiClient=makeNekoAiClient(async()=>{
  const supabase=getSupabase()
  if(!supabase)return undefined
  const result=await supabase.auth.getSession()
  return result.data.session?.access_token
},fetch,officialGateway)
