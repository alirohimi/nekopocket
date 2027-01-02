// @vitest-environment happy-dom
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {describe,it,expect,vi} from 'vitest';
const state=vi.hoisted(()=>({store:{isAdminUser:true,cloudSynced:true,vault:{nativeCapturePairings:[] as any[]},pairNativeCapture:vi.fn(),revokeNativeCapture:vi.fn()},visible:true}));
vi.mock('../src/store/store',()=>({useVaultStore:()=>state.store}));
vi.mock('../src/services/nativeCaptureClient',()=>({nativeLiveCaptureVisible:()=>state.visible,nativeCaptureEnabled:()=>true,nativeCaptureShortcutUrl:()=>'/nekopocket-apple-pay-live.shortcut'}));
import {NativeApplePaySetup} from '../src/components/NativeApplePaySetup';
import {nativeCaptureSetupSteps} from '../src/domain/nativeCaptureMode';
describe('Apple Pay customer setup',()=>{
 it('has three short steps and keeps connection credentials isolated',async()=>{
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  const host=document.body.appendChild(document.createElement('div')),root=createRoot(host);
  try{
   await act(async()=>root.render(createElement(NativeApplePaySetup)));
   expect(host.querySelector('input[type=checkbox]')).toBeTruthy();
   expect(host.querySelector<HTMLButtonElement>('button')?.disabled).toBe(true);
   expect(host.textContent).not.toMatch(/Developer test|Connect test device|Production test/);
   state.store.vault.nativeCapturePairings=[{deviceId:'one',alias:'Maybank',registered:true,purpose:'live',writeToken:'private-one'},{deviceId:'two',alias:'Other card',registered:true,purpose:'live',writeToken:'private-two'},{deviceId:'test',alias:'NekoPocket Test',registered:true,purpose:'test',writeToken:'private-test'},{deviceId:'revoked',alias:'Old card',registered:true,revoked:true,purpose:'live'}];
   await act(async()=>root.render(createElement(NativeApplePaySetup)));
   expect(host.querySelectorAll('[data-live-device]')).toHaveLength(2);
   expect(host.textContent).not.toMatch(/private-one|private-two|private-test|NekoPocket Test|Old card/);
   expect(host.querySelectorAll('a[download]')).toHaveLength(1);
   expect(nativeCaptureSetupSteps()).toHaveLength(3);
   state.visible=false;state.store.isAdminUser=false;await act(async()=>root.render(createElement(NativeApplePaySetup)));expect(host.textContent).toContain('Automatic capture is being tested');expect(host.querySelector('button')).toBeNull();expect(host.querySelector('a[download]')).toBeNull();expect(host.textContent).not.toMatch(/private-one|private-two/);
  }finally{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();}
 });
});
