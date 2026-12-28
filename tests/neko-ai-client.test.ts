import { describe, expect, it, vi } from 'vitest'
import { makeNekoAiClient } from '../src/services/nekoAiClient'
describe('Neko chat client', () => {
  it('only sends explicit text and consent to a same-origin route', async () => {
    const fetcher = vi.fn(async (_: RequestInfo | URL, __?: RequestInit) => Response.json({reply:'ok'}))
    const api = makeNekoAiClient(async () => 'fixture-token', fetcher)
    await expect(api.chat('rev', 'model', 'hi')).resolves.toEqual({reply:'ok'})
    const [path, init] = fetcher.mock.calls[0]
    expect(path).toBe('/api/neko-ai/chat')
    expect(init?.redirect).toBe('error')
    expect(JSON.parse(String(init?.body))).toEqual({ref:'rev',model:'model',text:'hi',allowSend:true,policy:'text-only-v1'})
  })
  it('does not request as signed-out or retry via another provider', async () => {
    const fetcher = vi.fn(async () => new Response('sensitive upstream', {status:502}))
    await expect(makeNekoAiClient(async () => undefined, fetcher).connection()).rejects.toThrow('Sign in')
    expect(fetcher).not.toHaveBeenCalled()
    await expect(makeNekoAiClient(async () => 'fixture-token', fetcher).chat('rev','model','hi')).rejects.toThrow('not sent again')
    expect(fetcher).toHaveBeenCalledTimes(1)
  })
})

it('returns a safe typed quota error without retrying or exposing the upstream body', async()=>{
  const fetcher=vi.fn(async()=>Response.json({error:'quota_reached',privateDetail:'Never display'},{status:429}));
  const api=makeNekoAiClient(async()=> 'fixture-token',fetcher);
  await expect(api.chat('rev','model','Explain bonds')).rejects.toMatchObject({code:'quota',message:expect.stringContaining('usage limit')});
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it('sends staging edge requests only to explicitly identified NekoPocket Supabase projects',async()=>{
  const {officialNekoGateway}=await import('../src/services/nekoAiClient')
  expect(officialNekoGateway({url:'https://xhrggxsbugsjglsyqngx.supabase.co',anonKey:'fixture-public'})).toEqual({url:'https://xhrggxsbugsjglsyqngx.supabase.co/functions/v1/neko-ai',publishableKey:'fixture-public'})
  expect(officialNekoGateway({url:'https://tewaulkfcrakeyedxunj.supabase.co/',anonKey:'fixture-public'})?.url).toBe('https://tewaulkfcrakeyedxunj.supabase.co/functions/v1/neko-ai')
  expect(officialNekoGateway({url:'https://other.supabase.co',anonKey:'fixture-public'})).toBeUndefined()
})
