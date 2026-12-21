import { expect, it } from 'vitest'
import { makeNekoAiClient } from '../src/services/nekoAiClient'
// @ts-expect-error JS server module intentionally has no frontend declarations
import { makeBroker } from '../supabase/functions/neko-ai/broker.mjs'

it('uses the same Settings and chat contracts to switch accounts and send only typed text', async()=>{
  type Credential = {provider:string;key:string;ref:string}
  const records=new Map<string,Credential>()
  const outbound: unknown[]=[]
  const broker=makeBroker({
    store:{get:async(id:string)=>records.get(id),put:async(id:string,r:Credential)=>records.set(id,r),remove:async(id:string)=>records.delete(id)},
    defaultConnection:{provider:'openai',key:'fixture-default',ref:'default-rev'},
    adapters:{
      openai:{models:async()=>[{id:'gpt-fixture'}],chat:async(...args: unknown[])=>{outbound.push(args);return 'NEKO_FINANCE\nfixture reply'}},
      claude:{models:async()=>[{id:'claude-fixture-A'},{id:'claude-fixture-B'}],chat:async(...args: unknown[])=>{outbound.push(args);return 'NEKO_FINANCE\nfixture reply'}}
    }
  })
  const fetcher:typeof fetch=async(input,init)=>{
    const subject=new Headers(init?.headers).get('Authorization')==='Bearer fixture-a'?'A':'B'
    const body=init?.body?JSON.parse(String(init.body)):{}
    const path=String(input)
    if(path.endsWith('/connection')){
      if(init?.method==='PUT')return Response.json(await broker.connect(subject,body))
      if(init?.method==='DELETE')return Response.json(await broker.disconnect(subject))
      return Response.json(await broker.metadata(subject))
    }
    if(path.endsWith('/models')){
      const {ref}=await broker.metadata(subject)
      return Response.json({ref,models:await broker.models(subject,ref)})
    }
    if(path.endsWith('/test'))return Response.json(await broker.test(subject,body.ref))
    if(path.endsWith('/chat'))return Response.json({reply:await broker.chat(subject,body)})
    return new Response('',{status:404})
  }
  const a=makeNekoAiClient(async()=> 'fixture-a',fetcher)
  const b=makeNekoAiClient(async()=> 'fixture-b',fetcher)
  expect(await a.connection()).toEqual({source:'default',provider:null,model:'nekopocket-default',ref:'default-rev'})
  const c=await a.connect('claude','fixture-private')
  expect(c).toEqual({source:'personal',provider:'claude',ref:expect.any(String)})
  expect((await b.connection()).source).toBe('default')
  expect(await a.test(c.ref!)).toEqual({modelCount:2})
  expect(await a.models()).toEqual({ref:c.ref,models:[{id:'claude-fixture-A'},{id:'claude-fixture-B'}]})
  expect(outbound).toHaveLength(0)
  expect(await a.chat(c.ref!,'claude-fixture-B','hello')).toEqual({reply:'fixture reply'})
  expect(outbound).toEqual([['fixture-private','claude-fixture-B','hello',{shared:false,financeOnly:true}]])
  expect((await a.disconnect()).source).toBe('default')
})
