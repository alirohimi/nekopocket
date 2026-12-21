const exact=(value,fields)=>value && typeof value==='object' && !Array.isArray(value)
  && Object.keys(value).length===fields.length && fields.every(f=>Object.hasOwn(value,f))
const fail=(code)=>{throw new Error(code)}
export function makeBroker({store,defaultConnection,adapters}) {
  const current=async subject=>{
    const personal=await store.get(subject)
    if(personal)return {...personal,source:'personal'}
    const fallback=typeof defaultConnection==='function'?await defaultConnection():defaultConnection
    return fallback?{...fallback,source:'default'}:null
  }
  const safe=c=>c?{source:c.source,provider:c.provider,ref:c.ref,...(c.source==='default'&&c.model?{model:c.model}:{})}:{source:'off',provider:null,ref:null}
  const checked=async(subject,ref)=>{
    const c=await current(subject)
    if(!c||c.ref!==ref)fail('connection_changed')
    if(!Object.hasOwn(adapters,c.provider))fail('provider_unavailable')
    return c
  }
  const models=async(subject,ref)=>{
    const c=await checked(subject,ref)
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
    models,
    async test(subject,ref){ return {modelCount:(await models(subject,ref)).length} },
    async chat(subject,body){
      if(!body || !Object.keys(body).every(f=>['ref','model','text','allowSend','policy'].includes(f))
          || typeof body.text!=='string'||!body.text.trim()||body.text.length>4000
          || typeof body.model!=='string')fail('invalid_message')
      if(body.allowSend!==true||body.policy!=='text-only-v1')fail('consent_required')
      let c=await checked(subject,body.ref)
      if(c.source==='default'&&c.model){
        if(body.model!==c.model)fail('unsupported_model')
      }else{
        const list=await models(subject,body.ref)
        if(!list.some(m=>m.id===body.model))fail('unsupported_model')
        c=await checked(subject,body.ref)
      }
      try { return await adapters[c.provider].chat(c.key,body.model,body.text) }
      catch { fail('provider_unavailable') }
    }
  })
}
