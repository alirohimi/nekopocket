import { expect,it,vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { displayPlatformConfig, canReusePlatformKey, makeAdminProbe } from '../src/lib/platformAiConfig'
import { makeNekoAiClient } from '../src/services/nekoAiClient'
import type { DefaultLlmRow } from '../src/services/admin'
const row:DefaultLlmRow={provider:'adacode',api_key:'fixture-old-key',model:'deepseek-v4.1-flash',base_url:'https://api.mistral.ai/v1',key_finger:'fixture',updated_at:'2026-12-28T12:38:15.921Z'}
const canonical='https://api.adacode.ai/v1'
it('displays legacy config as OpenAI-compatible with its correct, not stale, gateway',()=>{
 expect(displayPlatformConfig(row)).toEqual({provider:'openai-compat',baseUrl:canonical,model:row.model})
 expect(canReusePlatformKey(row,'openai-compat',canonical+'/')).toBe(true)
 expect(canReusePlatformKey(row,'openai-compat','https://api.mistral.ai/v1')).toBe(false)
 expect(canReusePlatformKey(row,'gemini','')).toBe(false)
 expect(canReusePlatformKey(row,'openai-compat','https://127.0.0.1/v1')).toBe(false)
})
it('tests the saved platform configuration via the same authenticated gateway without exposing its stored key',async()=>{
 const probe=makeAdminProbe(row,'openai-compat',canonical,row.model,'')
 expect(probe).toEqual({provider:'openai-compat',baseUrl:canonical,model:row.model,key:null,expectedRef:'admin-existing-'+Date.parse(row.updated_at)})
 const fetcher=vi.fn(async(_u:RequestInfo|URL,_opt?:RequestInit)=>Response.json({ok:true}))
 await expect(makeNekoAiClient(async()=> 'fixture-session',fetcher).adminTest(probe!)).resolves.toEqual({ok:true})
 const [url,init]=fetcher.mock.calls[0]
 expect(url).toBe('/api/neko-ai/admin-test')
 expect(init?.headers).toMatchObject({Authorization:'Bearer fixture-session'})
 expect(JSON.stringify(init?.body)).not.toContain(row.api_key)
 expect(makeAdminProbe(row,'openai-compat','https://api.mistral.ai/v1',row.model,'')).toBeNull()
 expect(makeAdminProbe(row,'openai-compat','https://api.mistral.ai/v1','mistral-test','fixture-new-key')?.key).toBe('fixture-new-key')
})
it('only displays safe provider messages and distinguishes provider rate limits from Neko quota',async()=>{
 const fetcher=vi.fn(async()=>Response.json({error:'provider_rate_limited',privateDetail:'fixture-secret'}, {status:429}))
 const api=makeNekoAiClient(async()=> 'fixture-session',fetcher)
 await expect(api.chat('r','m','test')).rejects.toMatchObject({code:'provider_rate_limited',message:expect.stringContaining('rate limit')})
 expect(fetcher).toHaveBeenCalledTimes(1)
})
it('admin UI has no AdaCode selection and migration preserves the stored key',()=>{
 const settings=readFileSync('src/views/SettingsView.tsx','utf8')
 expect(settings).not.toMatch(/value:\s*'adacode'\s*,\s*label:/)
 expect(settings).toContain('nekoAiClient.adminTest')
 const migration=readFileSync('supabase/migrations/20261228202700_neko_platform_compat.sql','utf8')
 expect(migration).toContain("provider = 'openai-compat'")
 expect(migration).toContain("base_url = 'https://api.adacode.ai/v1'")
 expect(migration).toContain("provider = 'adacode'")
 expect(migration).not.toMatch(/api_key\s*=/)
})
