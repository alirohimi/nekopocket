import test from 'node:test'
import assert from 'node:assert/strict'
import { verifySubject, makeConnectionStore } from './boundary.mjs'
const a='11111111-1111-4111-8111-111111111111', b='22222222-2222-4222-8222-222222222222'
const env={ url:'https://fixture.supabase.co', publishableKey:'fixture-public' }
test('Auth trusts the verified Supabase response, not caller claims', async()=>{
 let req
 const id=await verifySubject('fixture-token',env,async (...args)=>{req=args;return Response.json({id:a,email_confirmed_at:'2026-12-21',is_anonymous:false})})
 assert.equal(id,a);assert.equal(req[0],env.url+'/auth/v1/user');assert.equal(req[1].redirect,'error')
 assert.equal(await verifySubject('fixture-token',env,async()=>Response.json({id:a,is_anonymous:true})),null)
 assert.equal(await verifySubject('fixture-token',env,async()=>new Response('',{status:401})),null)
})
test('credential persistence is opaque; copying ciphertext to another tenant fails shut', async()=>{
 const rows=new Map()
 const store=makeConnectionStore(new Uint8Array(32).fill(31),{get:async(id)=>rows.get(id),put:async(id,row)=>rows.set(id,row),remove:async(id)=>rows.delete(id)})
 await store.put(a,{provider:'openai',key:'fixture-secret'})
 assert.equal((await store.get(a)).key,'fixture-secret')
 assert.equal(JSON.stringify(rows.get(a)).includes('fixture-secret'),false)
 assert.equal(await store.get(b),null)
 rows.set(b,rows.get(a))
 await assert.rejects(()=>store.get(b))
 await store.remove(a);assert.equal(await store.get(a),null)
})
