// @vitest-environment happy-dom
import {act,createElement} from 'react'
import {createRoot} from 'react-dom/client'
import {expect,it,vi} from 'vitest'
import {NekoAiConnection} from '../src/components/NekoAiConnection'

vi.mock('../src/services/nekoAiClient',()=>({
  providerLabel:{openai:'OpenAI',claude:'Claude',gemini:'Gemini'},
  nekoAiClient:{connection:async()=>({source:'personal',provider:'gemini',ref:'fixture'})},
}))

it('keeps the inputs and all connection actions in separate spacing groups inside one form',async()=>{
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true)
  const host=document.body.appendChild(document.createElement('div'))
  const root=createRoot(host)
  try{
    await act(async()=>root.render(createElement(NekoAiConnection)))
    const layout=host.querySelector('section.neko-ai-card')
    expect(layout).not.toBeNull()
    expect(layout!.querySelectorAll('form .neko-ai-fields label')).toHaveLength(2)
    const actions=layout!.querySelector('form .neko-ai-actions')!
    expect([...actions.querySelectorAll('button')].map(b=>[b.type,b.textContent])).toEqual([
      ['submit','Connect'],['button','Test connection'],['button','Disconnect and use default'],
    ])
    expect(layout!.querySelector('[role=status]')).not.toBeNull()
  }finally{
    await act(async()=>root.unmount())
    host.remove()
    vi.unstubAllGlobals()
  }
})
