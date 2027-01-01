// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect,it,vi } from 'vitest';
import App from '../src/App';
vi.mock('../src/services',async(original)=>({
  ...await original<typeof import('../src/services')>(),
  extractPdfText:async()=> '01/01/27 SYNTHETIC COFFEE 15.00- 985.00',
}));
it('matches the reviewed bank statement against one pending Apple Pay capture and never adds the same statement twice',async()=>{
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  vi.stubGlobal('fetch',async()=>new Response(null,{status:503}));
  window.history.replaceState({},'','/');
  const host=document.body.appendChild(document.createElement('div'));
  const root=createRoot(host);
  const click=async(label:string)=>{
    const btn=[...host.querySelectorAll('button')].find(el=>el.textContent?.trim()===label);
    expect(btn).toBeDefined();await act(async()=>btn!.click());
  };
  const pick=async(input:HTMLInputElement,file:File)=>{
    Object.defineProperty(input,'files',{value:[file],configurable:true});
    await act(async()=>input.dispatchEvent(new Event('change',{bubbles:true})));
  };
  try{
    await act(async()=>root.render(createElement(App)));await click('Start session');await click('Activity');await click('Expense inbox');
    await pick(host.querySelector('[data-capture-file]')!,new File([JSON.stringify({version:1,events:[{source:'apple-pay',sourceEventId:'e66f78e5-f3f9-41ec-9e29-e55e5a11a201',accountAlias:'Test debit',amountMinor:1500,currency:'MYR',capturedAt:'2027-01-01T03:30:00.000Z',merchant:'SYNTHETIC COFFEE'}]})],'capture.json'));
    expect(host.textContent).toContain('1 pending');
    await click('Import statement');
    const pdf=()=>pick(host.querySelector('input[accept="application/pdf"]')!,new File(['synthetic'],'same.pdf',{type:'application/pdf'}));
    await pdf();
    const selector=host.querySelector<HTMLButtonElement>('[aria-label="Statement account for matching"]');
    expect(selector).not.toBeNull();
    await act(async()=>selector!.click());
    const option=[...document.querySelectorAll<HTMLElement>('[role="option"]')].find(e=>e.textContent?.trim()==='Test debit')!;
    expect(option).toBeDefined();await act(async()=>option.click());
    expect(host.textContent).toContain('Matches pending Apple Pay');
    await click('Import 1 expense');
    await click('Expense inbox');expect(host.textContent).toContain('0 pending');
    await click('Import statement');await pdf();await click('Import 1 expense');
    await click('Type it in');
    expect(host.textContent).toContain('1 total');
  }finally{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();}
});
