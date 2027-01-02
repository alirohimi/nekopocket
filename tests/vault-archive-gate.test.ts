// @vitest-environment happy-dom
import { act,createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect,it,vi } from 'vitest';
import { VaultGate } from '../src/views/VaultGate';
const mock=vi.hoisted(()=>({archive:vi.fn(),authPassword:'new-login',opening:false}));
vi.mock('../src/store/store',()=>({useVaultStore:()=>({status:'locked',error:'Wrong password',openingAccount:mock.opening,archiveLockedVault:mock.archive,unlock:vi.fn(),recoverVault:vi.fn(),createVault:vi.fn()})}));
vi.mock('../src/auth/AuthProvider',()=>({useAuthStore:()=>({cloudAvailable:true,accountPassword:mock.authPassword,signOut:vi.fn()})}));
vi.mock('../src/components/InstallApp',()=>({InstallApp:()=>null}));
vi.mock('../src/components/ReportDemoLink',()=>({ReportDemoLink:()=>null}));
it('post-reset login offers non-destructive continuation without entering any password again',async()=>{
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);mock.archive.mockResolvedValue('unlocked');
 const div=document.createElement('div');document.body.appendChild(div);const root=createRoot(div),ready=vi.fn();
 try{
  await act(async()=>root.render(createElement(VaultGate,{onReady:ready})));
  const btn=(label:string)=>[...div.querySelectorAll('button')].find(x=>x.textContent===label)!;
  await act(async()=>btn('I forgot my previous password').click());
  expect(btn('Archive old data and continue').disabled).toBe(true);
  await act(async()=>div.querySelector<HTMLInputElement>('input[type=checkbox]')!.click());
  await act(async()=>btn('Archive old data and continue').click());
  expect(mock.archive).toHaveBeenCalledWith('new-login');expect(ready).toHaveBeenCalledOnce();
 }finally{await act(async()=>root.unmount());div.remove();vi.unstubAllGlobals();}
});
