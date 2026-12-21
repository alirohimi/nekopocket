// @vitest-environment happy-dom
import {act,createElement} from 'react'
import {createRoot} from 'react-dom/client'
import {expect,it,vi} from 'vitest'
import {emptyVault} from '../src/domain/seed'
import {SettingsView} from '../src/views/SettingsView'

vi.mock('../src/auth/AuthProvider',()=>({useAuthStore:()=>({cloudAvailable:true,user:{id:'fixture',email:'fixture@example.invalid'}})}))
vi.mock('../src/hooks/useLiveData',()=>({useLiveData:()=>({})}))
vi.mock('../src/store/store',()=>({useVaultStore:()=>({
  vault:emptyVault(),entitlements:{has:()=>false},isAdminUser:false,tier:'free',
})}))
vi.mock('../src/services/nekoAiClient',()=>({privateNekoAi:true}))
vi.mock('../src/components/NekoAiConnection',()=>({
  NekoAiConnection:()=>createElement('section',{className:'card', 'aria-label':'AI connection'}),
}))

it('keeps a shared spacing container between the password grid and full-width AI card',async()=>{
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true)
  const mount=document.body.appendChild(document.createElement('div'))
  const root=createRoot(mount)
  try{
    await act(async()=>root.render(createElement(SettingsView)))
    const ai=mount.querySelector('[aria-label="AI connection"]')!
    const password=[...mount.querySelectorAll('h2')].find(h=>h.textContent==='Change Password')
    expect(password).toBeDefined()
    expect(ai.parentElement!.classList.contains('stack-col')).toBe(true)
    expect(ai.previousElementSibling?.contains(password!)).toBe(true)
    expect(ai.parentElement!.nextElementSibling?.matches('.settings-advanced')).toBe(true)
  }finally{
    await act(async()=>root.unmount())
    mount.remove()
    vi.unstubAllGlobals()
  }
})
