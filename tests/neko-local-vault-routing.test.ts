// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import App from '../src/App';
import { nekoAiClient } from '../src/services/nekoAiClient';

vi.mock('../src/services/nekoAiClient', async (original) => ({
  ...await original<typeof import('../src/services/nekoAiClient')>(),
  privateNekoAi: true,
  nekoAiClient: { chat: vi.fn(async () => { throw Error('Unexpected external request'); }) },
}));

it('answers the reported personal spending question in private cloud mode without calling AI', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', async () => new Response(null,{status:503}));
  window.history.replaceState({}, '', '/');
  const host=document.body.appendChild(document.createElement('div'));
  const root=createRoot(host);
  const button=(label:string)=>[...host.querySelectorAll('button')].find(b=>(b.getAttribute('aria-label')||b.textContent?.trim())===label);
  try {
    await act(async()=>root.render(createElement(App)));
    expect(button('Ask Neko: open NekoPocket Agent')).toBeUndefined();
    await act(async()=>button('Start session')!.click());
    for(let i=0;i<100&&!button('Ask Neko: open NekoPocket Agent');i++) await act(async()=>new Promise(r=>setTimeout(r,10)));
    await act(async()=>button('Ask Neko: open NekoPocket Agent')!.click());
    const q='Berapa expenses saya terbesar dalam sehari?';
    const tab=host.querySelector('dialog textarea') as HTMLTextAreaElement;
    await act(async()=>{
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(tab,q);
      tab.dispatchEvent(new Event('input',{bubbles:true}));
    });
    await act(async()=>button('Send message')!.click());
    expect(host.querySelector('dialog .gem-ai-bubble')?.textContent).toContain('Belum ada pengeluaran yang bisa dihitung');
    await act(async()=>{
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(tab,'Paling dikit?');
      tab.dispatchEvent(new Event('input',{bubbles:true}));
    });
    await act(async()=>button('Send message')!.click());
    const replies=host.querySelectorAll('dialog .gem-ai-bubble');
    expect(replies.length).toBe(2);
    expect(replies[1].textContent).toContain('Belum ada pengeluaran yang bisa dihitung');
    expect(replies[1].textContent).not.toContain('Maksudnya');
    await act(async()=>{
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(tab,'Is my overall portofolio and expenses is healthy?');
      tab.dispatchEvent(new Event('input',{bubbles:true}));
    });
    await act(async()=>button('Send message')!.click());
    expect(host.querySelectorAll('dialog .gem-ai-bubble')[2]?.textContent).toContain('No income is recorded');
    await act(async()=>{
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(tab,'i want to deposit 4000 ringgit how to distribute?');
      tab.dispatchEvent(new Event('input',{bubbles:true}));
    });
    await act(async()=>button('Send message')!.click());
    expect(host.querySelectorAll('dialog .gem-ai-bubble')[3]?.textContent).toMatch(/target|valuation|holdings/i);
    await act(async()=>button('New chat')!.click());
    const next=host.querySelector('dialog textarea') as HTMLTextAreaElement;
    await act(async()=>{
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(next,'Do you remember my previous deposit discussion?');
      next.dispatchEvent(new Event('input',{bubbles:true}));
    });
    await act(async()=>button('Send message')!.click());
    expect(host.querySelector('dialog .gem-ai-bubble')?.textContent).toContain('4000 ringgit');
    expect(nekoAiClient.chat).not.toHaveBeenCalled();
  } finally {
    await act(async()=>root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});
