// @vitest-environment happy-dom
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {it,expect,vi} from 'vitest';
import {ManagedRecoverySettings} from '../src/components/ManagedRecoverySettings';
it('requires a deliberate opt-in, explains platform access, and offers revocation',async()=>{
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 const onChange=vi.fn().mockResolvedValue(undefined);
 try{
  await act(async()=>root.render(createElement(ManagedRecoverySettings,{enabled:false,hasFreshPassword:true,onChange})));
  const button=(name:string)=>[...host.querySelectorAll('button')].find(b=>b.textContent===name)!;
  expect(host.textContent).toMatch(/platform can recover/i);expect(onChange).not.toHaveBeenCalled();
  await act(async()=>button('Enable automatic recovery').click());
  expect(onChange).not.toHaveBeenCalled();
  expect(button('Confirm enable').disabled).toBe(true);
  await act(async()=>host.querySelector<HTMLInputElement>('input[type=checkbox]')!.click());
  await act(async()=>button('Confirm enable').click());
  expect(onChange).toHaveBeenCalledWith(true);
  await act(async()=>root.render(createElement(ManagedRecoverySettings,{enabled:true,hasFreshPassword:true,onChange})));
  await act(async()=>button('Disable automatic recovery').click());
  expect(onChange).toHaveBeenCalledTimes(1);
  await act(async()=>button('Confirm disable').click());
  expect(onChange).toHaveBeenLastCalledWith(false);
 }finally{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();}
});
