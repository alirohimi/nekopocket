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
}
const indonesia=text=>/\b(apa|siapa|kamu|anda|ini|pakai|guna|yang|dibuat|tolong|saya|aku|gimana|berapa|bagaimana|paling|dikit|sedikit)\b/i.test(text)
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
    try { list=await adapters[c.provider].models(c.key) }
    catch { fail('provider_unavailable') }
    await checked(subject,ref)
    return list.map(m=>({id:m.id}))
  }
  return Object.freeze({
    metadata:async subject=>safe(await current(subject)),
    async connect(subject,value) {
      if(!exact(value,['provider','key']) || typeof value.provider!=='string' || !Object.hasOwn(adapters,value.provider)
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
      const list=await providerModels(subject,ref,c)
      return {modelCount:c.source==='default'?Number(c.model?list.some(m=>m.id===c.model):list.length>0):list.length}
    },
    async chat(subject,body){
      if(!body || !Object.keys(body).every(f=>['ref','model','text','allowSend','policy','toolPolicy'].includes(f))
          || typeof body.text!=='string'||!body.text.trim()||body.text.length>4000
          || typeof body.model!=='string')fail('invalid_message')
      if(Object.hasOwn(body,'toolPolicy')&&!['local-vault-v1','local-vault-v2'].includes(body.toolPolicy))fail('invalid_message')
      if(body.allowSend!==true||body.policy!=='text-only-v1')fail('consent_required')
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
        const adapter=adapters[c.provider]
        const allowTools=['local-vault-v1','local-vault-v2'].includes(body.toolPolicy)
        const expanded=body.toolPolicy==='local-vault-v2'
        const reply=await adapter.chat(c.key,model,body.text,{shared,financeOnly:true,...(allowTools?{vaultTools:true,expandedVaultTools:expanded}:{})})
        if(typeof reply!=='string'){
          const lookup=allowTools?validVaultTool(reply,body.text,expanded):null
          if(!lookup)fail('provider_unavailable')
          return lookup
        }
        if(reply==='NEKO_CLARIFY')return indonesia(body.text)
          ? 'Maksudmu pengeluaran harian, satu transaksi, atau angka lain? Kalau ada periode tertentu, sebutkan juga.'
          : 'Do you mean daily spending, one transaction, or another figure? Include the period if it matters.'
        // Never show off-topic, malformed, or unclassified model output.
        const accepted=/^NEKO_FINANCE[ \t]*\r?\n([\s\S]+)$/.exec(reply)?.[1].trim()
        if(!accepted)return financeOnlyReply(body.text)
        return shared?safeSharedReply(accepted,c,model,body.text):accepted
      }
      catch { fail('provider_unavailable') }
    }
  })
}
