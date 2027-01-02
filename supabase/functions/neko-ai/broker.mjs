import {naturalRequestValid,validNaturalEvidence} from './naturalFinance.mjs'
import { contextualRequestValid, validContextualLookup, parseContextualPlan } from './contextualAgent.mjs'
import { validAgentTask, validAgentEvidence, parseAgentTaskText } from './hybridAgent.mjs'
import { validMarketIntentTool } from './marketIntentTool.mjs'
import { validMarketTool } from './marketTool.mjs'
import { validatedCloudHistory } from './cloudContext.mjs'
import { validVaultTool } from './vaultTool.mjs'
const exact=(value,fields)=>value && typeof value==='object' && !Array.isArray(value)
  && Object.keys(value).length===fields.length && fields.every(f=>Object.hasOwn(value,f))
const fail=(code)=>{throw new Error(code)}
const sharedAlias='nekopocket-default'
const searchText=text=>text.normalize('NFKC').toLowerCase().replace(/[^a-z0-9]/g,'')
const providerNames={
 gemini:['gemini','googledeepmind','generativelanguage.googleapis.com'],
 openai:['openai','chatgpt','gpt-4','gpt-5','api.openai.com'],
 claude:['claude','anthropic'],
 'openai-compat':['adacode','deepseek','openai-compatible','api.adacode.ai'],
}
const indonesia=text=>/\b(apa|siapa|kamu|anda|ini|pakai|guna|yang|dibuat|tolong|saya|aku|gimana|berapa|bagaimana|paling|dikit|sedikit)\b/i.test(text)
const financeText=reply=>typeof reply==='string'?/^NEKO_FINANCE[ \t]*\r?\n([\s\S]+)$/.exec(reply)?.[1].trim():undefined
const financeOnlyReply=question=>indonesia(question)
  ? 'Saya NekoPocket AI. Saya hanya bisa membantu pertanyaan seputar keuangan.'
  : 'I’m NekoPocket AI. I can only help with finance questions.'
function safeSharedReply(reply,c,model,question){
 const compact=searchText(reply)
 const actualModel=searchText(model)
 const terms=providerNames[c.provider]??[]
 const brandedIdentity=/(?:i am|i['’]m|built by|developed by|saya adalah|aku adalah|dikembangkan oleh)\s+(?:google|deepmind)\b/i
 if((actualModel.length>=4&&compact.includes(actualModel))||terms.some(term=>compact.includes(searchText(term)))
    ||(c.provider==='gemini'&&brandedIdentity.test(reply))){
   return indonesia(question)
     ? 'Saya NekoPocket AI, asisten keuangan di NekoPocket. Detail penyedia dan model bawaan tidak ditampilkan.'
     : 'I’m NekoPocket AI, the finance assistant in NekoPocket. The built-in provider and model details aren’t displayed.'
 }
 return reply
}
// Both live chat and admin/default connection checks use this same adapter.
const routeOpts=c=>c.provider==='openai-compat'?{baseUrl:c.baseUrl}:{}
const adapterModels=(c,adapters)=>c.provider==='openai-compat'
  ?adapters[c.provider].models(c.key,routeOpts(c)):adapters[c.provider].models(c.key)
const adapterChat=(c,adapters,model,text,opts)=>adapters[c.provider].chat(c.key,model,text,{...opts,...routeOpts(c)})
const publicProviderErrors=new Set(['provider_rate_limited','provider_auth_failed','provider_bad_request','provider_unconfirmed','provider_response_invalid'])
const providerFailure=e=>fail(publicProviderErrors.has(e?.message)?e.message:'provider_unavailable')
export async function verifyChatConnection(c,adapters){
 if(!c||!Object.hasOwn(adapters,c.provider)||!c.model)fail('provider_bad_request')
 try{
  const reply=await adapterChat(c,adapters,c.model,'What is a simple monthly budget?',{shared:true,financeOnly:true,vaultTools:true,expandedVaultTools:true})
  if(!financeText(reply))fail('provider_response_invalid')
  return {ok:true}
 }catch(e){providerFailure(e)}
}
export function makeBroker({store,defaultConnection,adapters}) {
  const current=async subject=>{
    const personal=await store.get(subject)
    if(personal)return {...personal,source:'personal'}
    const fallback=typeof defaultConnection==='function'?await defaultConnection():defaultConnection
    return fallback?{...fallback,source:'default'}:null
  }
  const safe=c=>c?.source==='default'?{source:'default',provider:null,model:sharedAlias,ref:c.ref}
    :c?{source:'personal',provider:c.provider,ref:c.ref}:{source:'off',provider:null,ref:null}
  const checked=async(subject,ref)=>{
    const c=await current(subject)
    if(!c||c.ref!==ref)fail('connection_changed')
    if(!Object.hasOwn(adapters,c.provider))fail('provider_unavailable')
    return c
  }
  const providerModels=async(subject,ref,c)=>{
    let list
    try { list=await adapterModels(c,adapters) }
    catch(e) { providerFailure(e) }
    await checked(subject,ref)
    return list.map(m=>({id:m.id}))
  }
  return Object.freeze({
    metadata:async subject=>safe(await current(subject)),
    async connect(subject,value) {
      if(!exact(value,['provider','key']) || typeof value.provider!=='string' || value.provider==='openai-compat' || !Object.hasOwn(adapters,value.provider)
          || typeof value.key!=='string' || !/^[\x21-\x7e]{8,512}$/.test(value.key))fail('invalid_connection')
      const connection={provider:value.provider,key:value.key,ref:crypto.randomUUID()}
      await store.put(subject,connection)
      return safe(await current(subject))
    },
    async disconnect(subject) { await store.remove(subject); return safe(await current(subject)) },
    async models(subject,ref){
      const c=await checked(subject,ref)
      return c.source==='default'?[{id:sharedAlias}]:providerModels(subject,ref,c)
    },
    async test(subject,ref){
      const c=await checked(subject,ref)
      if(c.source==='default'){
        const model=c.model??(await providerModels(subject,ref,c))[0]?.id
        await verifyChatConnection({...c,model},adapters)
        return {modelCount:1}
      }
      const list=await providerModels(subject,ref,c)
      return {modelCount:list.length}
    },
    async chat(subject,body){
      if(!body || !Object.keys(body).every(f=>['ref','model','text','allowSend','policy','toolPolicy','history','historyPolicy','agentEvidence','taskFrame','naturalEvidence','financeContextPolicy','financeContextRetry'].includes(f))
          || typeof body.text!=='string'||!body.text.trim()||body.text.length>4000
          || typeof body.model!=='string')fail('invalid_message')
      if(Object.hasOwn(body,'toolPolicy')&&!['local-vault-v1','local-vault-v2','local-vault-v3','local-vault-v4','hybrid-agent-v1','contextual-agent-v1'].includes(body.toolPolicy))fail('invalid_message')
      if(!contextualRequestValid(body)||!naturalRequestValid(body))fail('invalid_message')
      if(body.allowSend!==true||body.policy!=='text-only-v1')fail('consent_required')
      const history=validatedCloudHistory(body)
      const naturalEvidence=body.naturalEvidence?validNaturalEvidence(body.naturalEvidence):undefined
      const agentEvidence=Object.hasOwn(body,'agentEvidence')?validAgentEvidence(body.agentEvidence):undefined
      if(Object.hasOwn(body,'agentEvidence')&&(!agentEvidence||body.toolPolicy!==undefined||history?.length))fail('invalid_message')
      if(history===null||(['local-vault-v4','hybrid-agent-v1'].includes(body.toolPolicy)&&history.length))fail('invalid_message')
      let c=await checked(subject,body.ref)
      const shared=c.source==='default'
      let model=body.model
      if(shared){
        // Treat the client value as display-only for the shared connection.
        // Cached clients can still send; no submitted name selects or probes the real model.
        model=c.model??(await providerModels(subject,body.ref,c))[0]?.id
        if(!model)fail('provider_unavailable')
      }else{
        const list=await providerModels(subject,body.ref,c)
        if(!list.some(m=>m.id===model))fail('unsupported_model')
        c=await checked(subject,body.ref)
      }
      try {
        const contextual=body.toolPolicy==='contextual-agent-v1'
        const allowTools=['local-vault-v1','local-vault-v2','local-vault-v3','local-vault-v4','hybrid-agent-v1','contextual-agent-v1'].includes(body.toolPolicy)
        const expanded=body.toolPolicy!=='local-vault-v1'
        const semantic=body.toolPolicy==='local-vault-v4'
        const agentPlan=body.toolPolicy==='hybrid-agent-v1'
        const market=body.toolPolicy==='local-vault-v3'||semantic||agentPlan
        const reply=await adapterChat(c,adapters,model,body.text,{shared,financeOnly:true,...(contextual?{contextualPlan:body.taskFrame}:{}),...(naturalEvidence?{naturalEvidence,naturalRetry:body.financeContextRetry===true}:{}),...(agentEvidence?{agentEvidence}:{}),...(agentPlan?{agentPlan:true}:{}),...(history.length?{history}:{}),...(allowTools?{vaultTools:true,expandedVaultTools:expanded,...(market?{marketTools:true}:{}),...(semantic?{semanticMarket:true}:{})}:{})})
        if(contextual){
          const selected=typeof reply==='string'?parseContextualPlan(reply):validContextualLookup(reply)?.args;
          if(!selected)fail('provider_response_invalid')
          return {name:'plan_finance_turn',args:selected}
        }
        if(typeof reply!=='string'){
          const lookup=allowTools?((agentPlan?validAgentTask(reply):null)??(semantic?validMarketIntentTool(reply):null)??(market?validMarketTool(reply,body.text):null)??validVaultTool(reply,body.text,expanded)):null
          if(!lookup)fail('provider_unavailable')
          return lookup
        }
        if(agentPlan){const task=parseAgentTaskText(reply);if(task)return task;fail('provider_response_invalid')}
        if(reply==='NEKO_CLARIFY'){
          const spending=/\b(?:spend(?:ing)?|expenses?|transaction|pengeluaran|belanja|transaksi|paling dikit|paling sedikit|lowest|highest)\b/i.test(body.text)
          return spending?(indonesia(body.text)
            ? 'Maksudmu pengeluaran harian, satu transaksi, atau periode tertentu?'
            : 'Do you mean daily spending, a single transaction, or a particular period?')
            :(indonesia(body.text)?'Bagian yang mana yang kamu maksud? Sebutkan topiknya supaya aku bisa lanjut tanpa menebak.':'Which part are you referring to? Tell me the topic so I can pick up without guessing.')
        }
        // Never show off-topic, malformed, or unclassified model output.
        const naturalPlain=naturalEvidence&&typeof reply==='string'&&!/NEKO_|\[ACTION:|https?:\/\//i.test(reply)&&(/\[\[[a-z0-9_-]+\]\]/i.test(reply)||/\b(?:invest\w*|portfolio|retire\w*|cash|liquid\w*|reserve|risk|asset\w*|debt|budget|saving\w*|contribut\w*|spend(?:ing)?|spent|expenses?|transactions?|belanja|financial|allocation|diversif\w*|pensiun|investasi|portofolio|dana|tabungan|alokasi|aset|utang|risiko|pengeluaran|anggaran)\b/i.test(reply))?reply.trim():undefined
        const accepted=financeText(reply)??naturalPlain
        if(naturalEvidence&&!accepted)fail('provider_response_invalid')
        if(!accepted)return financeOnlyReply(body.text)
        return shared?safeSharedReply(accepted,c,model,body.text):accepted
      }
      catch(e) { providerFailure(e) }
    }
  })
}
