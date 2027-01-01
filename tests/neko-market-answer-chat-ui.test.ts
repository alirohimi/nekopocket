// @vitest-environment happy-dom
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {expect,it,vi} from 'vitest';
import App from '../src/App';

it('answers the actual two-turn user conversation in the Neko bubble, with three limit rows and safe source',async()=>{
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 const now=Date.now(),urls:string[]=[];
 vi.stubGlobal('fetch',async(input:string|URL)=>{
   const url=String(input);urls.push(url);
   if(url.includes('api.coingecko.com/api/v3/simple/price?ids=bitcoin'))return Response.json({bitcoin:{myr:206757,myr_24h_change:-2.63,last_updated_at:Math.floor(now/1000)}});
   if(url.includes('api.coingecko.com/api/v3/coins/bitcoin/market_chart'))return Response.json({prices:[[now-7*86400000,198954.49],[now-3*86400000,214448.35],[now-60000,206757]]});
   return new Response('',{status:503});
 });
 window.history.replaceState({},'','/');
 const host=document.body.appendChild(document.createElement('div')),root=createRoot(host);
 try {
  await act(async()=>root.render(createElement(App)));
  const start=[...host.querySelectorAll('button')].find(b=>b.textContent?.trim()==='Start session')!;
  expect(start).toBeDefined();
  await act(async()=>start.click());
  const open=host.querySelector<HTMLButtonElement>('[aria-label="Ask Neko: open NekoPocket Agent"]')!;
  expect(open).not.toBeNull();
  await act(async()=>open.click());
  const send=async(text:string)=>{
   const input=host.querySelector<HTMLTextAreaElement>('textarea[placeholder="Message Neko…"]')!;
   expect(input).not.toBeNull();
   await act(async()=>{Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(input,text);input.dispatchEvent(new Event('input',{bubbles:true}));});
   await act(async()=>host.querySelector<HTMLButtonElement>('button[aria-label="Send message"]')!.click());
   await act(async()=>{await new Promise(resolve=>setTimeout(resolve,25));});
   const replies=host.querySelectorAll('.gem-ai-prose');const latest=replies[replies.length-1];
   expect(latest).toBeDefined();expect(latest.querySelectorAll('tbody tr')).toHaveLength(3);
   expect(latest.textContent).toContain('800.00');expect(latest.textContent).toContain('1,600.00');
   expect(latest.querySelector('a')?.getAttribute('href')).toBe('https://www.coingecko.com/en/coins/bitcoin');
   expect(latest.textContent).not.toContain('Market data');
  };
  await send('I want to buy btc for 1600 myr but i need price to set limit buy for this month contribution');
  await send('So whats price then?');
  expect(urls.filter(u=>u.includes('api.coingecko.com')).every(u=>!u.includes('1600')&&!u.includes('contribution'))).toBe(true);
 }finally{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();}
});
