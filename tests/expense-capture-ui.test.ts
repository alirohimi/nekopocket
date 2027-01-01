// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import App from '../src/App';

it('imports a synthetic Apple Pay file into the pending inbox, not spending, and ignores repeat imports', async ()=>{
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  vi.stubGlobal('fetch', async()=>new Response(null,{status:503}));
  window.history.replaceState({},'','/');
  const host=document.body.appendChild(document.createElement('div'));
  const root=createRoot(host);
  const event={source:'apple-pay',sourceEventId:'e66f78e5-f3f9-41ec-9e29-e55e5a11a201',accountAlias:'Test debit',
    amountMinor:1500,currency:'MYR',capturedAt:'2027-01-01T03:30:00.000Z',merchant:'SYNTHETIC COFFEE'};
  const click=async(label:string)=>{
    const btn=[...host.querySelectorAll('button')].find(el=>el.textContent?.trim()===label);
    expect(btn).toBeDefined();await act(async()=>btn!.click());
  };
  try{
    await act(async()=>root.render(createElement(App)));
    await click('Start session'); await click('Activity'); await click('Expense inbox');
    const load=async (events:unknown[])=>{
      const file=new File([JSON.stringify({version:1,events})],'synthetic.json',{type:'application/json'});
      const input=host.querySelector<HTMLInputElement>('input[data-capture-file]')!;
      expect(input).not.toBeNull();
      Object.defineProperty(input,'files',{value:[file],configurable:true});
      await act(async()=>input.dispatchEvent(new Event('change',{bubbles:true})));
    };
    await load([event]);
    expect(host.querySelector('[data-capture-count]')?.textContent).toBe('1 pending');
    expect(host.querySelector('[data-capture-entry]')?.textContent).toContain('SYNTHETIC COFFEE');
    expect(host.querySelectorAll('[data-capture-entry]')).toHaveLength(1);
    await load([event]);
    expect(host.querySelectorAll('[data-capture-entry]')).toHaveLength(1);
    await load([{...event,amountMinor:0}]);
    expect(host.querySelector('[data-capture-error]')?.textContent).toContain('No events were imported');
    expect(host.querySelectorAll('[data-capture-entry]')).toHaveLength(1);
    // Batch files from a local Shortcut folder: all-or-nothing and no duplication.
    const chooser=host.querySelector<HTMLInputElement>('input[data-capture-file]')!;
    expect(chooser.multiple).toBe(true);
    const another={...event,sourceEventId:'e66f78e5-f3f9-41ec-9e29-e55e5a11a202',merchant:'SECOND SYNTHETIC COFFEE'};
    const batch=[
      new File([JSON.stringify({version:1,events:[event]})],'replay.json'),
      new File([JSON.stringify({version:1,events:[another]})],'second.json'),
    ];
    Object.defineProperty(chooser,'files',{value:[...batch,new File(['broken'],'invalid.json')],configurable:true});
    await act(async()=>chooser.dispatchEvent(new Event('change',{bubbles:true})));
    expect(host.querySelectorAll('[data-capture-entry]')).toHaveLength(1);
    Object.defineProperty(chooser,'files',{value:batch,configurable:true});
    await act(async()=>chooser.dispatchEvent(new Event('change',{bubbles:true})));
    expect(host.querySelectorAll('[data-capture-entry]')).toHaveLength(2);
    await click('Type it in');
    expect(host.querySelector('.install-app-guide')).toBeNull();
    expect(host.querySelector('[data-capture-entry]')).toBeNull();
    expect(host.textContent).not.toContain('SYNTHETIC COFFEE');
  }finally{
    await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();
  }
});
