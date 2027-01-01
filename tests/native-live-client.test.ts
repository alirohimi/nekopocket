import {describe,it,expect} from 'vitest';
import {resolveNativeCaptureMode, pairingMode, nativeCaptureSetupSteps} from '../src/domain/nativeCaptureMode';
const prod='https://nekopocket.pages.dev', stage='https://nekopocket-staging.pages.dev', db='https://tewaulkfcrakeyedxunj.supabase.co', stageDb='https://xhrggxsbugsjglsyqngx.supabase.co';
const flags={productionTest:true,stagingTest:true,live:true,liveShortcutReady:true};
describe('native capture client modes and guided setup',()=>{
 it('keeps existing pairings as test, never silently upgrades old credential',()=>{expect(pairingMode({})).toBe('test');expect(pairingMode({purpose:'test'})).toBe('test');expect(pairingMode({purpose:'live'})).toBe('live')});
 it('only activates live mode when correct origin, project and signed artifact are configured',()=>{
  expect(resolveNativeCaptureMode(prod,db,flags,'live')).toEqual({project:db,route:'apple-pay-live',shortcut:'/nekopocket-apple-pay-live.shortcut'});
  expect(resolveNativeCaptureMode(stage,stageDb,flags,'live')).toEqual({project:stageDb,route:'apple-pay-live',shortcut:'/nekopocket-apple-pay-live.shortcut'});
  expect(resolveNativeCaptureMode(prod,stageDb,flags,'live')).toBeNull();expect(resolveNativeCaptureMode('https://example.org',db,flags,'live')).toBeNull();
  expect(resolveNativeCaptureMode(prod,db,{...flags,liveShortcutReady:false},'live')).toBeNull();expect(resolveNativeCaptureMode(prod,db,{...flags,live:false},'live')).toBeNull();
  expect(resolveNativeCaptureMode(prod,db,flags,'test')).toEqual({project:db,route:'apple-pay-native',shortcut:'/nekopocket-apple-pay-prod-test.shortcut'});
 });
 it('explains single native setup and automatic tracking without claiming silent installation',()=>{
  const steps=nativeCaptureSetupSteps();expect(steps.join(' ')).toMatch(/Copy setup/);expect(steps.join(' ')).toMatch(/Wallet Transaction automation/);expect(steps.join(' ')).toMatch(/Run Immediately/);expect(steps.join(' ')).toMatch(/pending/i);expect(steps.join(' ')).not.toMatch(/automatically install/i);
 });
});
