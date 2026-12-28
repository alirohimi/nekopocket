import type { DefaultLlmRow } from '../services/admin'
import type { LLMProvider } from '../domain/types'
import { canonicalCompatBase, compatibleModel, normalizePlatformRoute, sameCredentialRoute } from '../../supabase/functions/neko-ai/compat.mjs'

export type PlatformAiProvider=Exclude<LLMProvider,'adacode'>
export type AdminAiProbe={
  provider:Exclude<PlatformAiProvider,'none'>; baseUrl:string|null; model:string; key:string|null; expectedRef:string|null
}
export function displayPlatformConfig(row:DefaultLlmRow|undefined):{provider:PlatformAiProvider;baseUrl:string;model:string} {
  const route=normalizePlatformRoute(row?.provider,row?.base_url)
  const provider=route?.provider==='claude'?'anthropic':route?.provider??(row?.provider==='openai-compat'?'openai-compat':'none')
  return {provider,baseUrl:route?.baseUrl??(provider==='openai-compat'?row?.base_url??'':''),model:row?.model??''}
}
export function canReusePlatformKey(row:DefaultLlmRow|undefined,provider:PlatformAiProvider,baseUrl:string) {
  return !!row?.api_key&&sameCredentialRoute(normalizePlatformRoute(row.provider,row.base_url),normalizePlatformRoute(provider,baseUrl))
}
export function validPlatformConfig(provider:PlatformAiProvider,baseUrl:string,model:string) {
  return provider==='none'||(!!normalizePlatformRoute(provider,baseUrl)&&compatibleModel(model.trim()))
}
export function platformBaseForSave(provider:PlatformAiProvider,baseUrl:string) {
  return provider==='openai-compat'?canonicalCompatBase(baseUrl)??'':''
}
export function makeAdminProbe(row:DefaultLlmRow|undefined,provider:PlatformAiProvider,baseUrl:string,model:string,key:string):AdminAiProbe|null {
  if(provider==='none'||!validPlatformConfig(provider,baseUrl,model))return null
  const typed=key.trim()
  if(!typed&&!canReusePlatformKey(row,provider,baseUrl))return null
  const revision=Date.parse(row?.updated_at??'')
  if(!typed&&!Number.isFinite(revision))return null
  return {provider,baseUrl:provider==='openai-compat'?platformBaseForSave(provider,baseUrl):null,
    model:model.trim(),key:typed||null,expectedRef:Number.isFinite(revision)?'admin-existing-'+revision:null}
}
