// @vitest-environment happy-dom
import {act,createElement} from 'react'
import {createRoot} from 'react-dom/client'
import {expect,it,vi} from 'vitest'
import {emptyVault} from '../src/domain/seed'
import {SettingsView} from '../src/views/SettingsView'
import {nekoAiClient} from '../src/services/nekoAiClient'
const mocks=vi.hoisted(()=>({
 row:{provider:'adacode' as const,api_key:'fixture-secret-never-render',model:'deepseek-v4.1-flash',base_url:'https://api.mistral.ai/v1',key_finger:'fixture-hash',updated_at:'2026-12-28T12:38:15.921Z'},
 save:vi.fn(async()=>true),members:vi.fn(async()=>[]),sync:vi.fn(async()=>[]),ids:vi.fn(async()=>[])
}))
vi.mock('../src/auth/AuthProvider',()=>({useAuthStore:()=>({cloudAvailable:true,user:{id:'fixture',email:'fixture@example.invalid'}})}))
vi.mock('../src/hooks/useLiveData',()=>({useLiveData:()=>({})}))
vi.mock('../src/store/store',()=>({useVaultStore:()=>({
  vault:emptyVault(),entitlements:{has:()=>false},isAdminUser:true,tier:'free',defaultLlm:mocks.row,
  adminMembers:mocks.members,adminVaultSync:mocks.sync,adminIds:mocks.ids,adminSetLlmDefault:mocks.save,
})}))
vi.mock('../src/services/nekoAiClient',()=>({privateNekoAi:true,nekoAiClient:{adminTest:vi.fn(async()=>({ok:true}))}}))
vi.mock('../src/components/NekoAiConnection',()=>({NekoAiConnection:()=>createElement('section',{'aria-label':'AI connection'})}))
const change=(input:HTMLInputElement,text:string)=>{
 const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!
 set.call(input,text)
 input.dispatchEvent(new Event('input',{bubbles:true}))
 input.dispatchEvent(new Event('change',{bubbles:true}))
}
it('normalizes the stored configuration; test uses the adapter and a changed endpoint cannot reuse the key',async()=>{
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true)
 const host=document.body.appendChild(document.createElement('div')),root=createRoot(host)
 try{
  await act(async()=>root.render(createElement(SettingsView)))
  const panel=host.querySelector('[aria-label="Admin AI model control"]')!
  const trigger=panel.querySelector<HTMLButtonElement>('[aria-label="LLM provider"]')!
  expect(trigger.textContent).toMatch(/OpenAI Compatible/)
  const base=panel.querySelector<HTMLInputElement>('input[placeholder="https://openrouter.ai/api/v1"]')!
  expect(base.value).toBe('https://api.adacode.ai/v1')
  expect(panel.innerHTML).not.toContain(mocks.row.api_key)
  const find=(s:string)=>[...panel.querySelectorAll('button')].find(b=>b.textContent===s)!
  expect(find('Test Connection').disabled).toBe(false)
  await act(async()=>find('Test Connection').click())
  expect(nekoAiClient.adminTest).toHaveBeenCalledWith({provider:'openai-compat',baseUrl:'https://api.adacode.ai/v1',model:'deepseek-v4.1-flash',key:null,expectedRef:'admin-existing-'+Date.parse(mocks.row.updated_at)})
  expect(panel.textContent).toContain('live chat adapter responded')
  await act(async()=>find('Save AI Model').click())
  expect(mocks.save).toHaveBeenCalledWith('openai-compat',mocks.row.api_key,'deepseek-v4.1-flash',mocks.row.key_finger,'https://api.adacode.ai/v1','medium')
  await act(async()=>change(base,'https://api.mistral.ai/v1'))
  expect(find('Test Connection').disabled).toBe(true)
  expect(find('Save AI Model').disabled).toBe(true)
  expect(panel.textContent).not.toContain('live chat adapter responded')
  expect(panel.innerHTML).not.toContain(mocks.row.api_key)
  const typed=panel.querySelector<HTMLInputElement>('input[placeholder="sk-…"]')!
  await act(async()=>change(typed,'fixture-new-key'))
  expect(find('Test Connection').disabled).toBe(false)
  await act(async()=>change(base,'https://api.groq.com/openai/v1'))
  expect(typed.value).toBe('')
  expect(find('Test Connection').disabled).toBe(true)
 }finally{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals()}
})
