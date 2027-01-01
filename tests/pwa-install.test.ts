// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getInstallPlatform } from '../src/lib/pwaInstall';
import { InstallApp, InstallAppProvider } from '../src/components/InstallApp';

const base = { userAgent: 'Desktop', platform: 'Linux', maxTouchPoints: 0,
  standalone: false, displayModeStandalone: false, hasNativePrompt: false, hasInstallMethod: false };
describe('Install platform', () => {
  it('detects iPhone and desktop-mode iPad', () => {
    expect(getInstallPlatform({...base, userAgent:'iPhone'})).toBe('ios');
    expect(getInstallPlatform({...base, platform:'MacIntel', maxTouchPoints:5})).toBe('ios');
  });
  it('hides the install option inside a home screen or desktop-installed app', () => {
    expect(getInstallPlatform({...base, standalone:true, userAgent:'iPhone'})).toBe('hidden');
    expect(getInstallPlatform({...base, displayModeStandalone:true, hasNativePrompt:true})).toBe('hidden');
  });
  it('uses a browser-provided prompt only when supported', () => {
    expect(getInstallPlatform({...base, hasNativePrompt:true})).toBe('native');
    expect(getInstallPlatform({...base, hasInstallMethod:true})).toBe('native');
    expect(getInstallPlatform(base)).toBe('guide');
  });
});
afterEach(() => vi.unstubAllGlobals());
async function withComponent(opts: {ios?: boolean; installed?: boolean}, callback: (host: HTMLElement) => Promise<void>) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  Object.defineProperty(navigator,'userAgent',{get:()=>opts.ios?'iPhone':'Chrome Desktop',configurable:true});
  Object.defineProperty(navigator,'standalone',{value:opts.installed??false,configurable:true});
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  try {
    await act(async()=>root.render(createElement(InstallAppProvider, null, createElement(InstallApp))));
    await callback(host);
  } finally {
    await act(async()=>root.unmount()); host.remove();
    Reflect.deleteProperty(navigator,'userAgent'); Reflect.deleteProperty(navigator,'standalone');
  }
}
const button = (host: HTMLElement, label: string) => [...host.querySelectorAll('button')].find(b=>b.textContent?.trim()===label);
it('gives iPhone users install instructions and lets them close the guide', async () => {
  await withComponent({ios:true}, async host => {
    expect(button(host,'Install NekoPocket')).toBeDefined();
    await act(async()=>button(host,'Install NekoPocket')!.click());
    expect(host.textContent).toContain('Add to Home Screen');
    expect(host.textContent).toContain('Open as Web App');
    expect(host.textContent).toContain('Share');
    await act(async()=>button(host,'Got it')!.click());
    expect(host.textContent).not.toContain('Open as Web App');
  });
});
it('does not show any install button when launched from Home Screen', async () => {
  await withComponent({ios:true,installed:true},async host=>{
    expect(button(host,'Install NekoPocket')).toBeUndefined();
  });
});
it('prompts only on user click, handles dismissal and hides after actual installation', async () => {
  await withComponent({},async host=>{
    const prompt=vi.fn(async()=>({outcome:'dismissed',platform:''}));
    const event=Object.assign(new Event('beforeinstallprompt',{cancelable:true}),{prompt});
    await act(async()=>window.dispatchEvent(event));
    expect(prompt).not.toHaveBeenCalled();
    await act(async()=>button(host,'Install NekoPocket')!.click());
    expect(prompt).toHaveBeenCalledTimes(1);
    expect(button(host,'Install NekoPocket')).toBeDefined();
    await act(async()=>window.dispatchEvent(new Event('appinstalled')));
    expect(button(host,'Install NekoPocket')).toBeUndefined();
  });
});
