import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { transpileModule } from 'typescript';
import { describe, expect, it, vi } from 'vitest';

const code = transpileModule(readFileSync('supabase/functions/yahoo-quote/index.ts','utf-8'), {}).outputText;
function setup() {
  let handler!: (r:Request)=>Promise<Response>;
  const upstream = vi.fn(async () => new Response('{"chart":{}}'));
  runInNewContext(code, {Deno:{serve:(h:typeof handler)=>{handler=h;}}, Response, URL, AbortSignal, fetch:upstream});
  return { request: (query:string)=>handler(new Request('https://example.invalid/?'+query)), upstream };
}
describe('existing quote relay',()=>{
  it('allows cached five-day data only for a small public basket',async()=>{
    const {request,upstream}=setup();
    const res=await request('symbol=CSPX.L&range=5d');
    expect(upstream).toHaveBeenCalledWith(expect.stringContaining('interval=1d&range=5d'),expect.anything());
    expect(res.headers.get('cache-control')).toBe('public, max-age=300');
    expect((await request('symbol=ABC&range=5d')).status).toBe(400);
    expect(upstream).toHaveBeenCalledTimes(1);
  });
  it('preserves the default quote route and rejects invalid symbols',async()=>{
    const {request,upstream}=setup();
    const res=await request('symbol=%5EGSPC');
    expect(upstream).toHaveBeenCalledWith(expect.stringContaining('interval=1d&range=1d'),expect.anything());
    expect(res.headers.get('cache-control')).toBe('public, max-age=60');
    expect((await request('symbol=https%3A%2F%2Fexample.test')).status).toBe(400);
    expect(upstream).toHaveBeenCalledTimes(1);
  });
});

it('bounds 31-day market history to the supported public basket without changing existing routes',async()=>{
 const {request,upstream}=setup();
 expect((await request('symbol=CSPX.L&range=1mo')).status).toBe(200);
 expect(upstream).toHaveBeenCalledWith(expect.stringContaining('interval=1d&range=1mo'),expect.anything());
 expect((await request('symbol=UNKNOWN&range=1mo')).status).toBe(400);
 expect(upstream).toHaveBeenCalledTimes(1);
});
