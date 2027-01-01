import {describe,it,expect} from 'vitest';
import {nativeLiveRollout,nativeLiveVisible} from '../src/domain/nativeLiveRollout';
const prod='https://tewaulkfcrakeyedxunj.supabase.co',stage='https://xhrggxsbugsjglsyqngx.supabase.co';
describe('production live rollout guard',()=>{
 it('requires explicit pilot or general enablement and leaves staging unchanged',()=>{
  expect(nativeLiveRollout(prod,true,false,false)).toBe('disabled');expect(nativeLiveRollout(prod,true,true,false)).toBe('admin-pilot');expect(nativeLiveRollout(prod,true,false,true)).toBe('general');expect(nativeLiveRollout(prod,false,true,true)).toBe('disabled');expect(nativeLiveRollout(prod,true,true,true)).toBe('disabled');expect(nativeLiveRollout(stage,true,false,false)).toBe('general');expect(nativeLiveRollout('https://unknown.invalid',true,true,false)).toBe('disabled');
 });
 it('hides pilot from non-admin users without upgrading their test tokens',()=>{expect(nativeLiveVisible('admin-pilot',false)).toBe(false);expect(nativeLiveVisible('admin-pilot',true)).toBe(true);expect(nativeLiveVisible('general',false)).toBe(true);expect(nativeLiveVisible('disabled',true)).toBe(false)});
});
