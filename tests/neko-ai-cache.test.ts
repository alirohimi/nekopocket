import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { expect,it,vi } from 'vitest'

it('never intercepts account-specific AI API requests in the service worker',()=>{
  const origin='https://nekopocket.pages.dev'
  let onFetch:(event:unknown)=>void=()=>{}
  runInNewContext(readFileSync(new URL('../public/sw.js',import.meta.url),'utf8'),{
    URL, self:{location:new URL(origin+'/sw.js'),addEventListener:(name:string,handler:typeof onFetch)=>{if(name==='fetch')onFetch=handler}},
    caches:{match:async()=>null},
  })
  const respondWith=vi.fn()
  onFetch({request:{method:'GET',url:origin+'/api/neko-ai/connection',mode:'cors'},respondWith})
  expect(respondWith).not.toHaveBeenCalled()
})
